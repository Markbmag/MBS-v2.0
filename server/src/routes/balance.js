const {app}=require('../app');
const {notesPool}=require('../db');
const {authorized}=require('../middleware/workspace-access');
const {buildWorkbook}=require('../balance/export');
const z=require('node:zlib');
const seed=require('../balance/seed.json');
const {change}=require('../balance/service');
const pack=x=>z.gzipSync(Buffer.from(JSON.stringify(x)));
const unpack=b=>JSON.parse(z.gunzipSync(b));
async function current(){
  const [rows]=await notesPool.query('SELECT revision,payload FROM mbs_balance WHERE id=1');
  if(rows.length)return {revision:rows[0].revision,...unpack(rows[0].payload)};
  await notesPool.query('INSERT IGNORE INTO mbs_balance(id,revision,payload) VALUES(1,1,?)',[pack(seed)]);
  return current();
}
const base='/api/balance';
app.use(base,(req,res,next)=>{res.set('Cache-Control','no-store');return authorized(req)?next():res.status(401).json({error:'Введите пароль MBS'});});
const route=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){console.error('balance',e.message);res.status(e.status||500).json({error:e.status?e.message:'Ошибка сервера балансировки. Проверьте журнал сервера.'});}};
app.get(base,route(async(req,res)=>res.json(await current())));
app.post(base,route(async(req,res)=>{
  const {revision,...state}=await current();
  const conflict=()=>res.status(409).json({error:'Другой пользователь сохранил изменения. Обновите страницу и повторите правку.'});
  if(revision!==req.body.revision)return conflict();
  const id=change(state,req.body);
  const [result]=await notesPool.query('UPDATE mbs_balance SET payload=?,revision=revision+1 WHERE id=1 AND revision=?',[pack(state),revision]);
  if(!result.affectedRows)return conflict();
  res.json({id,revision:revision+1,...state});
}));
app.get(base+'/export',route(async(req,res)=>{
  const data=await current();
  res.attachment('T26.xlsx').send(await buildWorkbook(data));
}));
