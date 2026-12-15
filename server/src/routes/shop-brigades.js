const {app} = require('../app');
const {notesPool,pool,mesPool} = require('../db');
const {getCache,setCache,clearCache} = require('../lib/report-cache');
const {getISOWeek} = require('../lib/shared');
const {getPostsForCheckpoints} = require('../lib/brigade-posts');

const shops = ['AS','BS','PS','LS'];
const pip = new Set(getPostsForCheckpoints('PIP'));
const tables = ['at_biw_qm_defect_info','at_paint_qm_defect_info','at_qm_defect_info'];
const key = (...fields) => JSON.stringify(fields);
const norm = value => String(value || '').trim().toLowerCase();
const cache = new Map();
let generation = 0;
function check(condition,message) {
  if (!condition) throw Object.assign(new Error(message), {status:400});
}
const route = fn => async (req,res) => {
  try { res.json(await fn(req)); }
  catch (err) {
    console.error('Цеховой DRR:', err.message);
    res.status(err.status || 500).json({error:err.status ? err.message : 'Ошибка цехового отчёта. Проверьте подключения и таблицу brigade_shop_mapping в NOTES.'});
  }
};
const mappings = 'SELECT brigade_name,shop FROM brigade_shop_mapping';
app.get('/api/brigade-shop-mapping',route(async () => (await notesPool.query(mappings+' ORDER BY brigade_name'))[0]));
app.get('/api/brigades-with-mapping',route(async () => {
  const [brigades] = await notesPool.query(`SELECT b.id,b.name,m.shop FROM brigades b LEFT JOIN brigade_shop_mapping m
    ON CONVERT(TRIM(b.name) USING utf8mb4) COLLATE utf8mb4_unicode_ci = m.brigade_name WHERE b.name <> 'Бригада не найдена' ORDER BY b.name`);
  const mapped = brigades.filter(b => b.shop).length;
  return {brigades,total:brigades.length,mapped,unmapped:brigades.length-mapped};
}));
async function saveMappings(entries) {
  check(Array.isArray(entries) && entries.length>0,'Выберите бригаду.');
  for(const entry of entries) check(typeof entry?.brigade_name==='string' && entry.brigade_name.trim() && [...shops,'0'].includes(entry.shop),'Недопустимая бригада или цех.');
  const db=await notesPool.getConnection();
  try {
    await db.beginTransaction();
    for(const {brigade_name,shop} of entries) {
      if(shop==='0') await db.query('DELETE FROM brigade_shop_mapping WHERE brigade_name=?',[brigade_name.trim()]);
      else {
        const [rows]=await db.query("SELECT name FROM brigades WHERE name=? AND name <> 'Бригада не найдена'",[brigade_name.trim()]);
        check(rows.length===1,'Бригада не найдена.');
        await db.query('INSERT INTO brigade_shop_mapping(brigade_name,shop) VALUES (?,?) ON DUPLICATE KEY UPDATE shop=?',[rows[0].name,shop,shop]);
      }
    }
    await db.commit();
    generation++; clearCache(cache);
    return {success:true,count:entries.length};
  } catch(err) { await db.rollback(); throw err; }
  finally { db.release(); }
}
app.post('/api/brigade-shop-mapping',route(req => saveMappings(req.body?.mappings ?? [req.body])));
app.delete('/api/brigade-shop-mapping/:name',route(req => saveMappings([{brigade_name:req.params.name,shop:'0'}])));

function weekRanges(count) {
  const monday=new Date();
  monday.setHours(0,0,0,0);
  monday.setDate(monday.getDate()-(monday.getDay()+6)%7);
  const day=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  return Array.from({length:count},(_,i)=>{
    const start=new Date(monday);
    start.setDate(start.getDate()-7*(count-1-i));
    const end=new Date(start); end.setDate(end.getDate()+7);
    return {start:day(start),end:day(end),label:'CW'+getISOWeek(start)};
  });
}
// Compare the two databases' local DATETIME values without converting through Node's timezone.
const micros = column => `TIMESTAMPDIFF(MICROSECOND,'2000-01-01',${column})`;
async function cp72Deadlines(rows) {
  const deadlines = new Map();
  const vins = [...new Set(rows.map(r => r.VIN).filter(Boolean))];
  for (let offset=0; offset<vins.length; offset+=1000) {
    const [scans] = await mesPool.query(`SELECT UPPER(vin) AS vin,
      ${micros('MIN(scan_time) + INTERVAL 15 MINUTE')} AS deadline
      FROM ti_mes_movement WHERE uloc_no='CP72' AND is_deleted=0
      AND scan_time IS NOT NULL AND vin IN (?) GROUP BY UPPER(vin)`, [vins.slice(offset,offset+1000)]);
    for (const scan of scans) deadlines.set(scan.vin,Number(scan.deadline));
  }
  return deadlines;
}
async function report({weeks=10,model='ALL',defectType='all'}) {
  weeks=Number(weeks);
  check(Number.isInteger(weeks)&&weeks>=1&&weeks<=52,'Укажите от 1 до 52 недель.');
  check(typeof model==='string' && model.length>0 && model.length<=255 && ['all','online','offline'].includes(defectType),'Проверьте фильтры.');
  const ranges=weekRanges(weeks);
  const cacheKey=key(ranges[0].start,weeks,model,defectType);
  const hit=getCache(cache,cacheKey);
  if(hit)return hit;
  const version=generation;
  const [owners]=await notesPool.query(`SELECT o.model,o.part_name,o.problem_type,b.name FROM defect_owners o
    JOIN brigades b ON b.id=o.brigade_id WHERE b.name <> 'Бригада не найдена'`);
  const byDefect=new Map(owners.map(o=>[key(o.model,o.part_name,o.problem_type),o.name]));
  const [entries]=await notesPool.query(mappings);
  const byBrigade=new Map(entries.map(m=>[norm(m.brigade_name),m.shop]));
  const graph={weeks:ranges.map(w=>w.label),hasMapping:true};
  const tops={};
  for(const shop of shops){graph[shop]=[]; tops[shop]=new Map();}
  const missing=new Map();
  let total=0;
  for(const {start,end,label} of ranges) {
    const modelParams=model==='ALL'?[]:[model];
    const [cars]=await pool.query(`SELECT COUNT(DISTINCT t.VIN) AS n FROM at_om_wiptrackinghistory t
      WHERE t.CREATION_TIME>=? AND t.CREATION_TIME<? ${modelParams.length?'AND EXISTS (SELECT 1 FROM work_order w WHERE w.VIN=t.VIN AND w.MODEL=?)':''}`,[start,end,...modelParams]);
    const defects=tables.map(t=>`SELECT VIN,PART_NAME,PROBLEM_TYPE,POST_NAME,CREATION_TIME FROM ${t} WHERE CREATION_TIME>=? AND CREATION_TIME<?`).join(' UNION ALL ');
    const [rows]=await pool.query(`WITH defects AS (${defects}), vins AS (SELECT DISTINCT VIN FROM defects),
      models AS (SELECT w.VIN,MAX(w.MODEL) AS model FROM work_order w JOIN vins v ON v.VIN=w.VIN GROUP BY w.VIN)
      SELECT d.VIN,m.model,d.PART_NAME,d.PROBLEM_TYPE,d.POST_NAME,COUNT(*) AS n
      ${defectType==='all'?'':', '+micros('d.CREATION_TIME')+' AS created'} FROM defects d
      LEFT JOIN models m ON m.VIN=d.VIN
      WHERE 1=1 ${modelParams.length?'AND m.model=?':''}
      GROUP BY d.VIN,m.model,d.PART_NAME,d.PROBLEM_TYPE,d.POST_NAME${defectType==='all'?'':', d.CREATION_TIME'}`,[...tables.flatMap(()=>[start,end]),...modelParams]);
    const deadlines = defectType==='all' ? null : await cp72Deadlines(rows);
    const vins=Object.fromEntries(shops.map(s=>[s,new Set()]));
    for(const r of rows){
      if (deadlines) {
        const deadline = deadlines.get(String(r.VIN).toUpperCase());
        const online = deadline !== undefined && Number(r.created) <= deadline;
        if (online !== (defectType==='online')) continue;
      }
      const triple=key(r.model,r.PART_NAME,r.PROBLEM_TYPE);
      const brigade=byDefect.get(triple) ?? byDefect.get(key('__ALL_MODELS__',r.PART_NAME,r.PROBLEM_TYPE)) ?? null;
      const shop=pip.has(r.POST_NAME)&&norm(r.PROBLEM_TYPE).includes('отсутствие')?'LS':byBrigade.get(norm(brigade));
      const n=Number(r.n);
      if(!shop){
        const row=missing.get(triple) || {model:r.model,part_name:r.PART_NAME,problem_type:r.PROBLEM_TYPE,brigade_name:brigade,reason:brigade?'brigade_not_in_mapping':'no_brigade',count:0};
        row.count+=n; total+=n; missing.set(triple,row); continue;
      }
      if(r.VIN!=null)vins[shop].add(r.VIN);
      const row=tops[shop].get(triple) || {name:[r.model,r.PART_NAME,r.PROBLEM_TYPE].join(' | ')};
      row[label]=(row[label]||0)+n; tops[shop].set(triple,row);
    }
    for(const shop of shops) graph[shop].push(Number(cars[0].n)?Number(((1-vins[shop].size/cars[0].n)*100).toFixed(2)):0);
  }
  const last=ranges[ranges.length-1].label;
  const result={graph,tops:Object.fromEntries(shops.map(s=>[s,[...tops[s].values()].sort((a,b)=>(b[last]||0)-(a[last]||0))])),missing:{weeks:graph.weeks,total,unlinked:[...missing.values()].sort((a,b)=>b.count-a.count)}};
  if(version===generation)setCache(cache,cacheKey,result);
  return result;
}
app.get('/api/drr-by-shop',route(async req=>(await report(req.query)).graph));
app.get('/api/shop-top-defects',route(async req=>{
  check(shops.includes(req.query.shop),'Выберите цех.');
  const data=await report(req.query);
  return {weeks:data.graph.weeks,data:data.tops[req.query.shop],hasMapping:true};
}));
app.get('/api/shop-unlinked-defects',route(async req=>(await report(req.query)).missing));
