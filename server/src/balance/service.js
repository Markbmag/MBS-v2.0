const {randomUUID}=require('node:crypto');
const models=['J6','J7','J8','A8','MX'];
function insist(ok,message){if(!ok)throw Object.assign(new Error(message),{status:400});}
function validTakt(n){return Number.isFinite(n)&&n>0&&n<=100000;}
function validateTemplate(t){
  insist(t&&Number.isInteger(t.samples)&&t.samples>=1&&t.samples<=12&&Number.isInteger(t.operations)&&t.operations>=1&&t.operations<=100&&validTakt(t.takt),'Проверьте шаблон: 1–12 замеров, 1–100 операций, положительный такт.');
  insist(!t.titles||(Array.isArray(t.titles)&&t.titles.length<=t.operations&&t.titles.every(x=>typeof x==='string'&&x.length<=1000)),'Слишком много названий операций');
  insist(Array.isArray(t.categories)&&t.categories.length>0&&new Set(t.categories).size===t.categories.length&&t.categories.every(c=>[0,1,2,3].includes(c)),'Проверьте категории.');
}
function change(state,action,sourceState=state){
  const {type}=action;
  if(type==='template'){validateTemplate(action.template);state.template=action.template;return;}
  insist(['create','save','delete','copyCard','copyStation','renameStation','rename'].includes(type),'Неизвестное действие');
  const existing=sourceState.cards.find(c=>c.id===action.id);
  insist(type==='create'||existing,'Карта не найдена');
  if(type==='renameStation'){
    const station=String(action.station??'').trim();
    insist(station.length>0&&station.length<=80,'Введите название рабочего места до 80 символов.');
    const original=existing.station.toLowerCase();
    insist(!state.cards.some(c=>c.station.toLowerCase()===station.toLowerCase()&&c.station.toLowerCase()!==original),'Такое рабочее место уже существует.');
    for(const card of state.cards)if(card.station.toLowerCase()===original)card.station=station;
    return existing.id;
  }
  if(type==='rename'){
    const title=String(action.title??'').trim();
    insist(title.length>0&&title.length<=120,'Введите название карты до 120 символов.');
    existing.title=title;
    return existing.id;
  }
  if(type==='copyCard'||type==='copyStation'){
    const station=String(action.station??'').trim();
    insist(station.length>0&&station.length<=80,'Введите рабочее место до 80 символов.');
    const matches=(a,b)=>a.toLowerCase()===b.toLowerCase();
    const target=state.cards.filter(c=>matches(c.station,station));
    const whole=type==='copyStation';
    insist(!whole||!target.length,'Такое рабочее место уже существует.');
    insist(!target.some(c=>c.model===existing.model),'На этом месте уже есть карта этой модели.');
    const active=c=>c.enabled&&(c.configured||c.rows.some(r=>r.v.some(v=>v!==null)));
    insist(whole||!active(existing)||target.filter(active).length<4,'Максимум четыре активные модели.');
    const source=whole?sourceState.cards.filter(c=>matches(c.station,existing.station)):[existing];
    const copies=source.map(c=>({...structuredClone(c),id:randomUUID(),generated:true,station:target[0]?.station||station}));
    state.cards.push(...copies);
    return copies[source.indexOf(existing)].id;
  }
  if(type==='delete'){
    insist(action.confirmation===existing.station,'Введите номер рабочего места для подтверждения');
    state.cards.splice(state.cards.indexOf(existing),1);
    return;
  }
  const c=type==='create'?{id:randomUUID(),generated:true,station:String(action.station||'').trim(),model:action.model,enabled:true,author:'',date:'',takt:state.template.takt,rows:[]}: {...existing,...Object.fromEntries(['model','enabled','author','date','rows','takt'].map(k=>[k,action.card[k]]))};
  insist(c.station.length>0&&c.station.length<=80&&(models.includes(c.model)||(type==='save'&&c.model==='')),'Проверьте рабочее место и модель');
  c.configured=true;
  const siblings=state.cards.filter(x=>x.id!==c.id&&x.station.toLowerCase()===c.station.toLowerCase());
  insist(!siblings.some(x=>x.model===c.model),'Карта модели уже существует. Выберите её в списке.');
  const used=x=>x.configured||x.rows.some(r=>r.v.some(v=>v!==null));
  insist(!c.enabled||siblings.filter(x=>x.enabled&&used(x)).length<4,'Максимум четыре активные модели.');
  if(type==='create'){
    for(let i=1;i<=state.template.operations;i++) for(const cat of state.template.categories)c.rows.push({no:cat===state.template.categories[0]?i:null,name:cat===state.template.categories[0]?(state.template.titles?.[i-1]||''):'',cat,v:Array(state.template.samples).fill(null),div:0});
  }
  insist(validTakt(c.takt)&&typeof c.enabled==='boolean'&&typeof c.author==='string'&&c.author.length<=200&&typeof c.date==='string'&&c.date.length<=20,'Проверьте реквизиты карты');
  insist(Array.isArray(c.rows)&&c.rows.length>0&&c.rows.length<=2000&&c.rows.every(r=>[0,1,2,3].includes(r.cat)&&typeof r.name==='string'&&r.name.length<=1000&&(r.no==null||Number.isInteger(r.no)||typeof r.no==='string')&&Number.isInteger(r.div)&&r.div>=0&&r.div<=12&&Array.isArray(r.v)&&r.v.length>=1&&r.v.length<=12&&r.v.every(v=>v===null||v==='-'||(Number.isFinite(v)&&v>=0&&v<=100000))),'Недопустимое значение в строках замеров');
  if(type==='create')state.cards.push(c);else state.cards[state.cards.indexOf(existing)]=c;
  return c.id;
}
module.exports={change};
