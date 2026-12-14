const {app}=require('../app');
const {notesPool}=require('../db');
const {authorized}=require('../middleware/workspace-access');
const {buildWorkbook}=require('../balance/export');
const z=require('node:zlib');
const seed=require('../balance/seed.json');
const {change}=require('../balance/service');
const pack=x=>z.gzipSync(Buffer.from(JSON.stringify(x)));
const unpack=b=>JSON.parse(z.gunzipSync(b));
const workshopIds = new Map([['assembly',1],['paint',2],['p100',3],['p30',4]]);
function workshop(req){
  const id = workshopIds.get(req.query.workshop ?? 'assembly');
  if (!id) throw Object.assign(new Error('Неизвестный цех'), {status:400});
  return id;
}
async function current(id){
  const [rows]=await notesPool.query('SELECT revision,payload FROM mbs_balance WHERE id=?',[id]);
  if(rows.length)return {revision:rows[0].revision,...unpack(rows[0].payload)};
  await notesPool.query('INSERT IGNORE INTO mbs_balance(id,revision,payload) VALUES(?,1,?)',[id,pack(id===1 ? seed : {cards:[],template:seed.template})]);
  return current(id);
}
const base='/api/balance';
app.use(base,(req,res,next)=>{res.set('Cache-Control','no-store');return authorized(req)?next():res.status(401).json({error:'Введите пароль MBS'});});
const route=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){console.error('balance',e.message);res.status(e.status||500).json({error:e.status?e.message:'Ошибка сервера балансировки. Проверьте журнал сервера.'});}};
app.get(base,route(async(req,res)=>res.json(await current(workshop(req)))));
app.post(base,route(async(req,res)=>{
  const {revision,...state}=await current(workshop(req));
  const conflict=()=>res.status(409).json({error:'Другой пользователь сохранил изменения. Обновите страницу и повторите правку.'});
  if(revision!==req.body.revision)return conflict();
  if(req.body.type==='copyStation' && req.body.destination!==undefined){
    const target=workshopIds.get(req.body.destination);
    if(!target)return res.status(400).json({error:'Выберите цех назначения.'});
    if(target!==workshop(req)){
      const {revision:targetRevision,...destination}=await current(target);
      change(destination,req.body,state);
      const [result]=await notesPool.query(
        'UPDATE mbs_balance dst JOIN mbs_balance src ON src.id=? SET dst.payload=?,dst.revision=dst.revision+1 WHERE dst.id=? AND dst.revision=? AND src.revision=?',
        [workshop(req),pack(destination),target,targetRevision,revision]
      );
      if(!result.affectedRows)return conflict();
      return res.json({destination:req.body.destination});
    }
  }
  const id=change(state,req.body);
  const [result]=await notesPool.query('UPDATE mbs_balance SET payload=?,revision=revision+1 WHERE id=? AND revision=?',[pack(state),workshop(req),revision]);
  if(!result.affectedRows)return conflict();
  res.json({id,revision:revision+1,...state});
}));
app.get(base+'/export',route(async(req,res)=>{
  const data=await current(workshop(req));
  res.attachment('T26.xlsx').send(await buildWorkbook(data));
}));
