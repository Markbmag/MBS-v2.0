const fs=require('node:fs'),path=require('node:path');
const zip=require('./zip');
const xmlFile=name=>fs.readFileSync(path.join(__dirname,'xlsx',name+'.xml'),'utf8');
const chartTemplate=xmlFile('chart'), drawing=xmlFile('drawing'),styles=xmlFile('styles');
const root='http://schemas.openxmlformats.org',ss=root+'/spreadsheetml/2006/main',rel=root+'/officeDocument/2006/relationships';
const doc='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const categories=['Полезная работа','Распаковка','Перемещения','Ожидания'];
const markers={J6:['circle','7030A0'],J7:['triangle','00B0F0'],J8:['square','ED7D31'],A8:['diamond','202020'],MX:['star','C000C0']};
const escape=x=>String(x).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
function col(n){let s='';while(n){n--;s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26);}return s;}
function cell(addr,value,style=0,formula){
  if(value==null&&!formula)return '';
  const numeric=typeof value==='number',a=' r="'+addr+'" s="'+style+'"';
  if(formula)return '<c'+a+(numeric?'':' t="str"')+'><f>'+escape(formula)+'</f><v>'+escape(value??'')+'</v></c>';
  return numeric?'<c'+a+'><v>'+value+'</v></c>':'<c'+a+' t="inlineStr"><is><t xml:space="preserve">'+escape(value)+'</t></is></c>';
}
function row(n,cells){return '<row r="'+n+'">'+cells.join('')+'</row>';}
function values(n,list,style=0){return list.map((v,i)=>cell(col(i+1)+n,v,style));}
function sheet(rows,widths,merges=[],chart=false){return doc+'<worksheet xmlns="'+ss+'" xmlns:r="'+rel+'"><cols>'+widths.map(([a,b,w])=>'<col min="'+a+'" max="'+b+'" width="'+w+'" customWidth="1"/>').join('')+'</cols><sheetData>'+rows.join('')+'</sheetData>'+(merges.length?'<mergeCells count="'+merges.length+'">'+merges.map(m=>'<mergeCell ref="'+m+'"/>').join('')+'</mergeCells>':'')+(chart?'<drawing r:id="rId1"/>':'')+'</worksheet>';}
function makeCard(c){
  const n=Math.max(...c.rows.map(r=>r.v.length)),sumCol=Math.max(13,n+5),S=col(sumCol),A=col(sumCol+1);
  const reserve=k=>Array.from({length:Math.max(0,8-n)},(_,i)=>cell(col(n+5+i)+k,"",3));
  const rows=[row(1,[cell('A1',c.title||'Карта анализа элементов рабочей операции',1)]),row(3,values(3,['Рабочее место',null,c.station,null,'Дата',c.date,null,'Модель',c.model,null,'Заполнил',null,c.author])),row(5,[...values(5,['№','Элемент операции','Разбивка, с',null,...Array.from({length:n},(_,i)=>i+1)],1),...reserve(5),cell(S+5,'Сумма',1),cell(A+5,'Среднее',1)])];
  let count=0;const totals=[0,0,0,0],refs=[];
  c.rows.forEach((r,i)=>{const k=i+6,nums=r.v.filter(Number.isFinite),sum=nums.reduce((a,b)=>a+b,0),avg=sum/(r.div||nums.length||1);
    totals[r.cat]+=avg;count+=nums.length;const range='E'+k+':'+col(n+4)+k;
    rows.push(row(k,[...values(k,[r.no,r.name,r.cat===1?null:categories[r.cat],r.cat===1?categories[1]:null,...r.v]),...reserve(k),cell(S+k,sum,0,'SUM('+range+')'),cell(A+k,avg,0,r.div?S+k+'/'+r.div:'IF(COUNT('+range+'),AVERAGE('+range+'),0)')]));
  });
  const last=5+c.rows.length;
  categories.forEach((label,i)=>{const k=last+i+1,source=i===1?'D':'C';refs.push(A+k);rows.push(row(k,[cell('B'+k,label),cell(A+k,totals[i],0,'SUMIF('+source+'6:'+source+last+',B'+k+','+A+'6:'+A+last+')')]));});
  const cycleRow=last+5;
  rows.push(row(cycleRow,[cell('B'+cycleRow,'Общее время цикла',1),cell(A+cycleRow,totals.reduce((a,b)=>a+b,0),0,'SUM('+A+'6:'+A+last+')')]));
  return {xml:sheet(rows,[[1,1,6],[2,2,38],[3,4,23]],['A1:'+A+'1']),count,totals,refs};
}
function relationship(items){return doc+'<Relationships xmlns="'+root+'/package/2006/relationships">'+items.map(([id,type,target])=>'<Relationship Id="rId'+id+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>';}
function cache(slots,field,numeric){
  const type=numeric?'num':'str',r=numeric?field:17;
  const pts=slots.map((s,i)=>s[field]==null?'':'<c:pt idx="'+i+'"><c:v>'+escape(s[field])+'</c:v></c:pt>').join('');
  return '<c:'+(numeric?'val':'cat')+'><c:'+type+'Ref><c:f>\'VA-NVA\'!$B$'+r+':$'+col(slots.length+1)+'$'+r+'</c:f><c:'+type+'Cache>'+(numeric?'<c:formatCode>0.0</c:formatCode>':'')+'<c:ptCount val="'+slots.length+'"/>'+pts+'</c:'+type+'Cache></c:'+type+'Ref></c:'+(numeric?'val':'cat')+'>';
}
function chart(slots){
  const points=slots.map((s,i)=>{if(s[23]==null)return '';const [symbol,color]=markers[s[17]]||['x','808080'];return '<c:dPt><c:idx val="'+i+'"/><c:marker><c:symbol val="'+symbol+'"/><c:size val="7"/><c:spPr><a:solidFill><a:srgbClr val="'+color+'"/></a:solidFill><a:ln><a:solidFill><a:srgbClr val="'+color+'"/></a:solidFill></a:ln></c:spPr></c:marker></c:dPt>';}).join('');
  return chartTemplate.replaceAll('{{CATEGORIES}}',()=>cache(slots,17,false)).replace(/\{\{VALUES(\d+)\}\}/g,(_,n)=>cache(slots,+n,true)).replace('{{MARKERS}}',()=>points);
}
function buildWorkbook(state){
  const parts=new Map(),types=[],tabs=[],groups=new Map(),used=new Set(['history','инструкция','ва-nva','va-nva','реестр','шаблон']);
  const add=(name,xml,mime)=>{parts.set(name,xml);types.push('<Override PartName="/'+name+'" ContentType="application/vnd.openxmlformats-officedocument.'+mime+'+xml"/>');};
  function tab(name,xml){tabs.push(name);add('xl/worksheets/sheet'+tabs.length+'.xml',xml,'spreadsheetml.worksheet');}
  tab('VA-NVA','');tab('Реестр','');
  const registry=[row(1,values(1,['Карта','Рабочее место','Модель','Включена','Такт','Заполнил','Дата','Исходная отметка модели'],1))];
  for(const c of state.cards){
    const base=String(c.generated?c.station+'_'+c.model:c.id).replace(/[\\/:?*\[\]]/g,'_').trim().replace(/^'+|'+$/g,'').slice(0,31)||'Карта';
    let name=base,j=1;while(used.has(name.toLowerCase()))name=base.slice(0,25)+'_'+(++j);used.add(name.toLowerCase());
    const info=makeCard(c);tab(name,info.xml);const k=registry.length+1;
    registry.push(row(k,values(k,[name,c.station,c.model,c.enabled?'Да':'Нет',c.takt,c.author,c.date,c.rawModel||''])));
    if(c.enabled&&(info.count||c.configured)){if(!groups.has(c.station))groups.set(c.station,[]);groups.get(c.station).push({name,c,...info,xml:undefined});}
  }
  parts.set('xl/worksheets/sheet2.xml',sheet(registry,[[1,8,21]]));
  const t=state.template,blank=[];for(let i=0;i<t.operations;i++)t.categories.forEach((cat,j)=>blank.push({no:j?null:i+1,name:j?'':t.titles?.[i]||'',cat,div:0,v:Array(t.samples).fill(null)}));
  tab('ШАБЛОН',makeCard({rows:blank,station:'',model:'',date:'',author:''}).xml);
  tab('Инструкция',sheet(['Работа с отчётом','1. В приложении откройте «Добавить» и выберите рабочее место и модель.','2. Заполните карту замерами в секундах и сохраните изменения.','3. Сверьте итог цикла с листом VA-NVA. Цвета столбца обозначают категории времени.','4. Измените шаблон в приложении перед созданием новых карт.'].map((line,i)=>row(i+1,[cell('A'+(i+1),line,i===0?1:0)])),[[1,1,110]]));
  const labels=['Рабочее место','Модель','Цель (такт-тайм)',...categories,'Итого','Доля VA','Доля NVA','Загрузка'];
  const rows=labels.map((v,i)=>[cell('A'+(16+i),v,1)]),slots=[],merges=[];
  function append(slot,formulas={}){slots.push(slot);const L=col(slots.length+1);for(let n=16;n<=26;n++)rows[n-16].push(cell(L+n,slot[n],n>=24?2:n===16?1:0,formulas[n]));}
  for(const [station,items] of groups){
    items.sort((a,b)=>Object.keys(markers).indexOf(a.c.model)-Object.keys(markers).indexOf(b.c.model));
    if(slots.length)append({18:items[0].c.takt});const first=col(slots.length+2);
    items.forEach(({c,name,count,totals,refs},i)=>{
      const s={16:i?null:station,17:c.model||'Не указана',18:c.takt},f={},L=col(slots.length+2);
      if(count){const total=totals.reduce((a,b)=>a+b);totals.forEach((v,j)=>{s[j+19]=v;f[j+19]="'"+name.replace(/'/g,"''")+"'!"+refs[j];});Object.assign(s,{23:total,24:total?totals[0]/total:'',25:total?(total-totals[0])/total:'',26:total/c.takt});Object.assign(f,{23:'SUM('+L+'19:'+L+'22)',24:'IFERROR('+L+'19/'+L+'23,"")',25:'IFERROR(SUM('+L+'20:'+L+'22)/'+L+'23,"")',26:L+'23/'+L+'18'});}
      append(s,f);
    });if(items.length>1)merges.push(first+'16:'+col(slots.length+1)+'16');
  }
  if(slots.length>16383)throw Error('Свод превышает число колонок Excel');
  parts.set('xl/worksheets/sheet1.xml',sheet(rows.map((r,i)=>row(16+i,r)),[[1,1,26],[2,Math.max(2,slots.length+1),12]],merges,slots.length>0));
  if(slots.length){
    add('xl/charts/chart1.xml',chart(slots),'drawingml.chart');add('xl/drawings/drawing1.xml',drawing.replace('{{END}}',slots.length+1),'drawing');
    parts.set('xl/worksheets/_rels/sheet1.xml.rels',relationship([[1,'drawing','../drawings/drawing1.xml']]));
    parts.set('xl/drawings/_rels/drawing1.xml.rels',relationship([[1,'chart','../charts/chart1.xml']]));
  }
  add('xl/styles.xml',styles,'spreadsheetml.styles');
  add('xl/workbook.xml',doc+'<workbook xmlns="'+ss+'" xmlns:r="'+rel+'"><sheets>'+tabs.map((name,i)=>'<sheet name="'+escape(name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets><calcPr fullCalcOnLoad="1"/></workbook>','spreadsheetml.sheet.main');
  parts.set('xl/_rels/workbook.xml.rels',relationship([...tabs.map((_,i)=>[i+1,'worksheet','worksheets/sheet'+(i+1)+'.xml']),[tabs.length+1,'styles','styles.xml']]));
  parts.set('_rels/.rels',relationship([[1,'officeDocument','xl/workbook.xml']]));
  parts.set('[Content_Types].xml',doc+'<Types xmlns="'+root+'/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+types.join('')+'</Types>');
  return zip(parts);
}
module.exports={buildWorkbook};
