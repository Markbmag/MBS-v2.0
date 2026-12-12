const assert=require('node:assert/strict');
const fs=require('node:fs');
const {change}=require('../src/balance/service');
const {buildWorkbook}=require('../src/balance/export');
const data=JSON.parse(JSON.stringify(require('../src/balance/seed.json')));
change(data,{type:'template',template:{samples:3,takt:120,operations:2,categories:[0,1,2,3],titles:['Сборка','Осмотр']}});
let first;
for(const model of ['J6','J7','J8','A8']){
 const id=change(data,{type:'create',station:'Тестовый пост',model});
 if(!first)first=id;
}
assert.throws(()=>change(data,{type:'create',station:'Тестовый пост',model:'MX'}));
let c=data.cards.find(x=>x.id===first);
assert.equal(c.rows.length,8);assert.equal(c.rows[0].name,'Сборка');assert.equal(c.rows[0].v.length,3);
c=JSON.parse(JSON.stringify(c));c.rows[0].v=[10,20,null];
change(data,{type:'save',id:first,card:c});
change(data,{type:'save',id:first,card:{...c,enabled:false}});
change(data,{type:'save',id:first,card:c});
const file=buildWorkbook(data);assert.equal(file.readUInt32LE(0),0x04034b50);
if(process.argv[2])fs.writeFileSync(process.argv[2],file);
console.log('Проверены шаблон, создание четырёх моделей, запрет пятой, сохранение замеров и экспорт.');
