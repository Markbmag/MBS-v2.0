'use strict';

const express=require('express');
const boards=require('../services/kanban/kanban-node-store.cts');
const cards=require('../services/kanban/kanban-node-cards.cts');
const extras=require('../services/kanban/kanban-node-extras.cts');
const attachments=require('../services/kanban/kanban-node-attachments.cts');
const {assertSchema,KanbanError}=require('../services/kanban/kanban-node.cts');

const router=express.Router();
const XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const SAFE_HEADERS={
  'X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
  'Cache-Control':'private, max-age=300',
  'Referrer-Policy':'no-referrer',
};
function jsonBody(req){
  if(!req.body||!Buffer.isBuffer(req.body)) return {};
  if(!req.body.length) return {};
  try{return JSON.parse(req.body.toString('utf8'));}
  catch(_){throw new KanbanError(400,'Invalid JSON body');}
}
function numberParam(value,fallback){
  const n=Number(value);
  return Number.isFinite(n)?n:fallback;
}
function filenameHeader(name){
  const safe=String(name||'tasks.xlsx').replace(/[\r\n"]/g,'_');
  return `attachment; filename="${safe.replace(/[^\x20-\x7e]/g,'_')}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}
async function workbook(rows,headers,widths,lang,worksheetName){
  const ExcelJS=require('exceljs');
  const wb=new ExcelJS.Workbook();
  const ws=wb.addWorksheet(worksheetName);
  ws.columns=headers.map((header,i)=>({header,key:`c${i}`,width:widths[i]||18}));
  ws.getRow(1).font={bold:true,color:{argb:'FF202124'}};
  ws.getRow(1).alignment={vertical:'top',wrapText:true};
  for(const row of rows) ws.addRow(row);
  ws.views=[{state:'frozen',ySplit:1}];
  ws.autoFilter={from:{row:1,column:1},to:{row:Math.max(1,rows.length+1),column:headers.length}};
  ws.eachRow((row,index)=>{if(index>1)row.alignment={vertical:'top',wrapText:true};});
  return Buffer.from(await wb.xlsx.writeBuffer());
}
function lang(req){return String(req.headers['accept-language']||'').toLowerCase().startsWith('ru')?'ru':'en';}
function repeatLabel(value,l){
  const map={
    ru:{daily:'Каждый день',weekdays:'Каждый рабочий день',weekly:'Каждую неделю',monthly:'Каждый месяц'},
    en:{daily:'Every day',weekdays:'Every working day',weekly:'Every week',monthly:'Every month'},
  };
  return map[l][value]||'';
}
function priorityLabel(value,l){
  const map={ru:{low:'Низкий',normal:'Обычный',high:'Высокий',urgent:'Срочный'},en:{low:'Low',normal:'Normal',high:'High',urgent:'Urgent'}};
  return map[l][value]||value;
}
function asDate(value){
  if(!value)return null;
  const [year,month,day]=String(value).split('-').map(Number);
  return new Date(year,month-1,day);
}
async function boardExport(req,res,boardId){
  const detail=await boards.getBoard(boardId,false),l=lang(req),ru=l==='ru';
  const columns=[...detail.columns].sort((a,b)=>a.position-b.position||a.id-b.id);
  const done=new Set(columns.filter(c=>c.is_done).map(c=>c.id));
  const labels=new Map(detail.labels.map(x=>[x.id,x.name]));
  const people=new Map(detail.people.map(x=>[x.id,x.username]));
  const headers=ru?['Этап','Задача','Кто','Начало','Срок','Просрочена','Важность','Метки','Шаги выполнены','Повтор','Выполнена']:
    ['Stage','Task','Who','Start','Due','Late','Importance','Labels','Steps done','Repeats','Finished'];
  const today=new Date();today.setHours(0,0,0,0);
  const rows=[];
  for(const col of columns){
    for(const card of detail.cards.filter(c=>c.column_id===col.id).sort((a,b)=>a.position-b.position||a.id-b.id)){
      const due=asDate(card.due_date),late=Boolean(due&&due<today&&!done.has(col.id)&&!card.completed_at);
      rows.push([
        col.name,card.title,[...card.assignees.map(id=>people.get(id)||'?'),...(card.assignee_names||[])].join(', '),
        asDate(card.start_date),due,late?(ru?'да':'yes'):'',
        priorityLabel(card.priority,l),card.labels.map(id=>labels.get(id)||'').filter(Boolean).join(', '),
        card.checklist.total?`${card.checklist.done}/${card.checklist.total}`:'',
        repeatLabel(card.repeat,l),card.completed_at?new Date(Number(card.completed_at)*1000):null,
      ]);
    }
  }
  const buffer=await workbook(rows,headers,[18,44,26,12,12,11,12,20,12,16,12],l,ru?'Задачи':'Tasks');
  const stamp=new Date().toISOString().slice(0,10);
  res.set('Content-Type',XLSX).set('Content-Disposition',filenameHeader(`kanban-${detail.board.name} ${stamp}.xlsx`)).send(buffer);
}
async function myExport(req,res){
  const data=await extras.myCards(req.query.done_days||7),l=lang(req),ru=l==='ru';
  const names=new Map(data.people.map(p=>[p.id,p.username]));
  const boardMap=new Map<number, {name:string, columns:{id:number,name:string,is_done:boolean}[]}>(data.boards.map(b=>[b.id,b]));
  const headers=ru?['Доска','Этап','Задача','Кто','Срок','Просрочена','Важность','Шаги выполнены','Выполнена']:
    ['Board','Stage','Task','Who','Due','Late','Importance','Steps done','Finished'];
  const today=new Date();today.setHours(0,0,0,0);
  const rows=[...data.cards].sort((a,b)=>String(a.due_date||'9999').localeCompare(String(b.due_date||'9999'))||a.id-b.id).map(card=>{
    const board=boardMap.get(card.board_id),column=board?.columns.find(c=>c.id===card.column_id);
    const due=asDate(card.due_date),finished=Boolean(card.completed_at)||Boolean(column?.is_done);
    return [board?.name||'',column?.name||'',card.title,[...card.assignees.map(id=>names.get(id)||'?'),...(card.assignee_names||[])].join(', '),
      due,due&&due<today&&!finished?(ru?'да':'yes'):'',priorityLabel(card.priority,l),
      card.checklist.total?`${card.checklist.done}/${card.checklist.total}`:'',
      card.completed_at?new Date(Number(card.completed_at)*1000):null];
  });
  const buffer=await workbook(rows,headers,[22,16,44,26,12,11,12,12,12],l,ru?'Задачи':'Tasks');
  const stamp=new Date().toISOString().slice(0,10);
  res.set('Content-Type',XLSX).set('Content-Disposition',filenameHeader(`kanban-my-tasks ${stamp}.xlsx`)).send(buffer);
}

router.use('/api/kanban',async(req,res,next)=>{
  const path=req.path.replace(/^\/api\/kanban\/?/,'');
  const p=path.split('/').filter(Boolean);
  const method=req.method.toUpperCase();
  try{
    await assertSchema();
    // Boards and board-level views
    if(p[0]==='boards'&&p.length===1&&method==='GET') return res.json(await boards.listBoards(req.query.archived==='true'));
    if(p[0]==='boards'&&p.length===1&&method==='POST') return res.json(await boards.createBoard(jsonBody(req),lang(req)));
    if(p[0]==='boards'&&p.length===2&&method==='GET') return res.json(await boards.getBoard(p[1],req.query.archived_cards==='true'));
    if(p[0]==='boards'&&p.length===2&&method==='PATCH') return res.json(await boards.updateBoard(p[1],jsonBody(req)));
    if(p[0]==='boards'&&p.length===2&&method==='DELETE') return res.json(await boards.deleteBoard(p[1]));
    if(p[0]==='boards'&&p.length===3&&p[2]==='history'&&method==='GET')
      return res.json(await extras.boardHistory(p[1],req.query.limit));
    if(p[0]==='boards'&&p.length===3&&p[2]==='finished'&&method==='GET')
      return res.json(await extras.finishedEarlier(p[1],req.query.q,req.query.limit,req.query.offset));
    if(p[0]==='boards'&&p.length===3&&p[2]==='export.xlsx'&&method==='GET')
      return await boardExport(req,res,p[1]);
    if(p[0]==='boards'&&p.length===3&&p[2]==='members'&&method==='PUT'){
      const body=jsonBody(req);return res.json(await extras.setMembers(p[1],body.members));
    }
    if(p[0]==='my'&&p.length===1&&method==='GET') return res.json(await extras.myCards(req.query.done_days));
    if(p[0]==='my'&&p.length===2&&p[1]==='export.xlsx'&&method==='GET') return await myExport(req,res);

    // Columns and labels
    if(p[0]==='boards'&&p.length===3&&p[2]==='columns'&&method==='POST')
      return res.json(await boards.createColumn(p[1],jsonBody(req)));
    if(p[0]==='columns'&&p.length===2&&method==='PATCH')
      return res.json(await boards.updateColumn(p[1],jsonBody(req)));
    if(p[0]==='columns'&&p.length===2&&method==='DELETE')
      return res.json(await boards.deleteColumn(p[1]));
    if(p[0]==='boards'&&p.length===3&&p[2]==='labels'&&method==='POST')
      return res.json(await boards.createLabel(p[1],jsonBody(req)));
    if(p[0]==='labels'&&p.length===2&&method==='PATCH')
      return res.json(await boards.updateLabel(p[1],jsonBody(req)));
    if(p[0]==='labels'&&p.length===2&&method==='DELETE')
      return res.json(await boards.deleteLabel(p[1]));

    // Cards
    if(p[0]==='boards'&&p.length===3&&p[2]==='cards'&&method==='POST')
      return res.json(await cards.createCard(p[1],jsonBody(req)));
    if(p[0]==='cards'&&p.length===2&&method==='GET') return res.json(await cards.getCard(p[1]));
    if(p[0]==='cards'&&p.length===2&&method==='PATCH') return res.json(await cards.updateCard(p[1],jsonBody(req)));
    if(p[0]==='cards'&&p.length===2&&method==='DELETE') return res.json(await cards.deleteCard(p[1]));
    if(p[0]==='cards'&&p.length===3&&p[2]==='move'&&method==='POST')
      return res.json(await cards.moveCard(p[1],jsonBody(req)));
    if(p[0]==='cards'&&p.length===3&&p[2]==='links'&&method==='POST'){
      const body=jsonBody(req);return res.json(await extras.addLink(p[1],body.kind,body.target_id));
    }
    if(p[0]==='links'&&p.length===2&&method==='DELETE') return res.json(await extras.removeLink(p[1]));

    // Checklist and comments
    if(p[0]==='cards'&&p.length===3&&p[2]==='checklist'&&method==='POST')
      return res.json(await cards.addChecklist(p[1],jsonBody(req).text));
    if(p[0]==='checklist'&&p.length===2&&method==='PATCH')
      return res.json(await cards.updateChecklist(p[1],jsonBody(req)));
    if(p[0]==='checklist'&&p.length===2&&method==='DELETE') return res.json(await cards.deleteChecklist(p[1]));
    if(p[0]==='cards'&&p.length===3&&p[2]==='comments'&&method==='POST')
      return res.json(await cards.addComment(p[1],jsonBody(req).body));
    if(p[0]==='comments'&&p.length===2&&method==='PATCH')
      return res.json(await cards.editComment(p[1],jsonBody(req).body));
    if(p[0]==='comments'&&p.length===2&&method==='DELETE') return res.json(await cards.deleteComment(p[1]));

    // Attachments (the browser sends the raw file body, never multipart).
    if(p[0]==='cards'&&p.length===3&&p[2]==='attachments'&&method==='POST')
      return res.json(await attachments.uploadAttachment(p[1],req.query.filename||req.headers['x-filename'],req.body));
    if(p[0]==='attachments'&&p.length===3&&p[2]==='thumb'&&method==='POST')
      return res.json(await attachments.uploadThumb(p[1],req.body));
    if(p[0]==='attachments'&&p.length===2&&method==='GET'||p[0]==='attachments'&&p.length===3&&p[2]==='thumb'&&method==='GET'){
      const thumb=p.length===3;
      const file=await attachments.attachmentFile(p[1],thumb);
      res.set(SAFE_HEADERS).set('Content-Type',file.mediaType)
        .set('Content-Disposition',`${file.inline?'inline':'attachment'}; filename*=UTF-8''${encodeURIComponent(file.filename)}`);
      return res.sendFile(file.filePath);
    }
    if(p[0]==='attachments'&&p.length===2&&method==='DELETE')
      return res.json(await attachments.deleteAttachment(p[1]));

    if(p[0]==='') return next();
    return res.status(404).json({detail:'Kanban endpoint not found'});
  }catch(error){
    const status=Number(error.status)||500;
    if(status>=500) console.error('[Kanban Node]',error);
    return res.status(status).json({detail:status>=500?'Kanban request failed':error.message});
  }
});

module.exports=router;
