'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const {
  USER, KanbanError, positiveId, cleanNames, nextDue, withTransaction, publishBoardChange,
} = require('./kanban-node.cts');
const base = require('./kanban-node-store.cts');
const { query, one, access, logChange, cardSummaries, T, STEP } = base;

function validIsoDate(value:unknown){
  if(typeof value!=='string')return false;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed=new Date(value+'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}
function ids(values, label) {
  if (!Array.isArray(values)) throw new KanbanError(400, `Invalid ${label}`);
  const result=[...new Set(values.map(v=>positiveId(v,label)))];
  if(result.length>50) throw new KanbanError(400,`Too many ${label}`);
  return result;
}
async function cardRow(conn, cardId: number | string) {
  const row=await one(conn,`SELECT * FROM ${T.cards} WHERE id=?`,[cardId]);
  if(!row) throw new KanbanError(404,'Card not found');
  return row;
}
async function cardAccess(conn, cardId: number | string, need='read') {
  const card=await cardRow(conn,cardId);
  let board;
  try { board=await access(conn,Number(card.board_id),need); }
  catch(e){ if(e.status===404) throw new KanbanError(404,'Card not found'); throw e; }
  return {card,...board};
}
async function userNames(_conn, userIds) {
  const ids=[...new Set(userIds.filter(v=>v!=null).map(Number))];
  return new Map(ids.includes(USER.id)?[[USER.id,USER.username]]:[]);
}
async function attachmentJson(conn, row, names) {
  return {
    id:Number(row.id),card_id:Number(row.card_id),filename:row.filename,content_type:row.content_type,size:Number(row.size),
    is_image:String(row.content_type).startsWith('image/'),
    inline:['image/jpeg','image/png','image/gif','image/webp'].includes(row.content_type),
    url:`/api/kanban/attachments/${row.id}`,
    thumb_url:row.thumb?`/api/kanban/attachments/${row.id}/thumb`:null,
    uploaded_by:row.uploaded_by==null?null:(names.get(Number(row.uploaded_by))||null),
    created_at:Number(row.created_at),
  };
}
async function resolveLinkNames(conn,links) {
  const names=new Map();
  const dashboardIds=[...new Set(links.filter(x=>x.kind==='dashboard').map(x=>Number(x.target_id)))];
  const questionIds=[...new Set(links.filter(x=>x.kind==='question').map(x=>Number(x.target_id)))];
  if(dashboardIds.length){
    try{
      const rows=await query(conn,`SELECT d.id,d.name FROM mbs_dashboards d JOIN mbs_collections c ON c.id=d.collection_id WHERE d.archived=0 AND c.archived=0 AND d.id IN (${dashboardIds.map(()=>'?').join(',')})`,dashboardIds);
      for(const row of rows)names.set(`dashboard:${Number(row.id)}`,row.name);
    }catch(_error){ /* Search tables are optional: their absence must never break Kanban. */ }
  }
  if(questionIds.length){
    try{
      const rows=await query(conn,`SELECT d.id,d.name FROM mbs_questions d JOIN mbs_collections c ON c.id=d.collection_id WHERE d.archived=0 AND c.archived=0 AND d.id IN (${questionIds.map(()=>'?').join(',')})`,questionIds);
      for(const row of rows)names.set(`question:${Number(row.id)}`,row.name);
    }catch(_error){ /* Search tables are optional: their absence must never break Kanban. */ }
  }
  return names;
}
async function cardFull(conn, cardId: number | string) {
  const card=await cardRow(conn,cardId);
  const [summary]=await cardSummaries(conn,[card]);
  const [items,comments,files,history,links]=await Promise.all([
    query(conn,`SELECT * FROM ${T.checklist} WHERE card_id=? ORDER BY position,id`,[cardId]),
    query(conn,`SELECT * FROM ${T.comments} WHERE card_id=? ORDER BY created_at,id`,[cardId]),
    query(conn,`SELECT * FROM ${T.attachments} WHERE card_id=? ORDER BY id`,[cardId]),
    query(conn,`SELECT * FROM ${T.activity} WHERE card_id=? ORDER BY created_at DESC,id DESC LIMIT 200`,[cardId]),
    query(conn,`SELECT * FROM ${T.links} WHERE card_id=? ORDER BY id`,[cardId]),
  ]);
  const names=await userNames(conn,[card.created_by,...comments.map(x=>x.user_id),...files.map(x=>x.uploaded_by),...history.map(x=>x.user_id)]);
  const linkNameMap=await resolveLinkNames(conn,links);
  return {
    ...summary,description:card.description,
    created_by:card.created_by==null?null:(names.get(Number(card.created_by))||null),
    created_at:Number(card.created_at),
    checklist_items:items.map(x=>({id:Number(x.id),text:x.text,done:Boolean(Number(x.done)),done_by:x.done_by,
      done_at:x.done_at==null?null:Number(x.done_at),position:Number(x.position)})),
    comments_list:comments.map(x=>({id:Number(x.id),user:names.get(Number(x.user_id))||null,
      user_id:Number(x.user_id)>=0?Number(x.user_id):null,body:x.body,created_at:Number(x.created_at),
      edited_at:x.edited_at==null?null:Number(x.edited_at)})),
    attachments_list:await Promise.all(files.map(x=>attachmentJson(conn,x,names))),
    history:history.map(x=>({id:Number(x.id),card_id:x.card_id==null?null:Number(x.card_id),
      user:x.user_id==null?null:(names.get(Number(x.user_id))||null),action:x.action,
      details:x.details?(()=>{try{return JSON.parse(x.details)}catch(_){return {}}})():{},created_at:Number(x.created_at)})),
    links:links.map(x=>({id:Number(x.id),kind:x.kind,target_id:Number(x.target_id),name:linkNameMap.get(`${x.kind}:${Number(x.target_id)}`)||null,
      url:`/${x.kind==='dashboard'?'dashboards':'questions'}/${x.target_id}`})),
  };
}
async function checkLabels(conn, boardId: number | string, labelIds) {
  if(!labelIds.length) return new Map();
  const rows=await query(conn,`SELECT id,name FROM ${T.labels} WHERE board_id=? AND id IN (${labelIds.map(()=>'?').join(',')})`,[boardId,...labelIds]);
  if(rows.length!==labelIds.length) throw new KanbanError(400,'Unknown label id');
  return new Map(rows.map(r=>[Number(r.id),r.name]));
}
async function checkPeople(_conn, personIds) {
  if(personIds.some(uid=>uid!==USER.id)) throw new KanbanError(400,'Unknown user id');
}
async function topPosition(conn,columnId: number | string) {
  const row=await one(conn,`SELECT MIN(position) AS p FROM ${T.cards} WHERE column_id=?`,[columnId]);
  return row?.p==null?STEP:Number(row.p)-STEP;
}
async function boardColumn(conn,boardId: number | string,columnId: number | string) {
  const col=await one(conn,`SELECT * FROM ${T.columns} WHERE id=? AND board_id=?`,[columnId,boardId]);
  if(!col) throw new KanbanError(400,'The column is not on this board');
  return col;
}
async function renumberCards(conn,columnId: number | string) {
  const rows=await query(conn,`SELECT id,position FROM ${T.cards} WHERE column_id=? ORDER BY position,id`,[columnId]);
  const positions=rows.map(r=>Number(r.position));
  if(!positions.some((p,i)=>Math.abs(p)>1e12||(i>0&&p-positions[i-1]<1e-3))) return;
  for(let i=0;i<rows.length;i++) await conn.query(`UPDATE ${T.cards} SET position=? WHERE id=?`,[(i+1)*STEP,rows[i].id]);
}

async function getCard(cardId: number | string) {
  const pool=require('../../db').notesPool, cid=positiveId(cardId,'card id');
  await cardAccess(pool,cid,'read');
  return cardFull(pool,cid);
}
async function createCard(boardId: number | string, body) {
  const bid=positiveId(boardId,'board id'), pool=require('../../db').notesPool;
  const title=String(body.title??'').trim();
  if(!title||title.length>300) throw new KanbanError(400,'Invalid title');
  const columnId=positiveId(body.column_id,'column id');
  const description=body.description==null?null:String(body.description);
  if(description!=null&&description.length>20000) throw new KanbanError(400,'Description is too long');
  const priority=body.priority||'normal';
  if(!['low','normal','high','urgent'].includes(priority)) throw new KanbanError(400,'Invalid priority');
  const start=body.start_date==null?null:String(body.start_date),due=body.due_date==null?null:String(body.due_date);
  for(const [v,k] of [[start,'start_date'],[due,'due_date']]) if(v!=null&&!validIsoDate(v)) throw new KanbanError(400,`Invalid ${k}`);
  if(start&&due&&start>due) throw new KanbanError(400,'The start date is after the due date');
  const assignees=ids(body.assignees||[],'assignees'),labels=ids(body.labels||[],'labels');
  const names=cleanNames(body.assignee_names);
  if(body.repeat!=null&&!['daily','weekdays','weekly','monthly'].includes(body.repeat)) throw new KanbanError(400,'Invalid repeat rule');
  let cid;
  await withTransaction(async conn=>{
    await access(conn,bid,'edit');
    const col=await boardColumn(conn,bid,columnId);
    await checkPeople(conn,assignees); await checkLabels(conn,bid,labels);
    const pos=body.position==null?await topPosition(conn,columnId):Number(body.position);
    if(!Number.isFinite(pos)||Math.abs(pos)>1e12) throw new KanbanError(400,'Invalid position');
    const now=Date.now()/1000;
    const [result]=await conn.query(
      `INSERT INTO ${T.cards} (board_id,column_id,title,description,priority,start_date,due_date,position,archived,completed_at,repeat_rule,created_by,created_at,updated_at,updated_by)
       VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?,?,?)`,
      [bid,columnId,title,description,priority,start,due,pos,boolDone(col.is_done)?now:null,body.repeat||null,USER.id,now,now,USER.username],
    );
    cid=Number(result.insertId);
    for(const uid of assignees) await conn.query(`INSERT INTO ${T.assignees} (card_id,user_id) VALUES (?,?)`,[cid,uid]);
    for(let i=0;i<names.length;i++) await conn.query(`INSERT INTO ${T.names} (card_id,name,position) VALUES (?,?,?)`,[cid,names[i],i]);
    for(const lid of labels) await conn.query(`INSERT INTO ${T.cardLabels} (card_id,label_id) VALUES (?,?)`,[cid,lid]);
    if(body.position!=null) await renumberCards(conn,columnId);
    await logChange(conn,bid,'card_created',cid,{title,column:col.name});
  });
  publishBoardChange(bid,'card_created',cid);
  return getCard(cid);
}
function boolDone(value){return Boolean(Number(value));}

async function updateCard(cardId: number | string, changes) {
  const cid=positiveId(cardId,'card id'),pool=require('../../db').notesPool;
  let boardId,action='card_updated';
  await withTransaction(async conn=>{
    const {card}=await cardAccess(conn,cid,'edit'); boardId=Number(card.board_id);
    const values: Record<string, string | number | null>={},diff: Record<string, unknown>={};
    for(const key of ['title','priority','start_date','due_date']){
      if(Object.hasOwn(changes,key)){
        let value=changes[key]==null?null:String(changes[key]);
        if(value==null&&(key==='title'||key==='priority')) continue;
        if(key==='title') value=value.trim();
        if(key==='title'&&(!value||value.length>300)) throw new KanbanError(400,'Invalid title');
        if(key==='priority'&&!['low','normal','high','urgent'].includes(value)) throw new KanbanError(400,'Invalid priority');
        if(key.endsWith('_date')&&value!=null&&!validIsoDate(value)) throw new KanbanError(400,`Invalid ${key}`);
        if(card[key]!==value){diff[key]=[card[key],value];values[key]=value;}
      }
    }
    if(Object.hasOwn(changes,'description')){
      if(changes.description!=null&&String(changes.description).length>20000) throw new KanbanError(400,'Description is too long');
      if((changes.description||null)!==(card.description||null)){values.description=changes.description;diff.description=true;}
    }
    if(Object.hasOwn(changes,'repeat')){
      if(changes.repeat!=null&&!['daily','weekdays','weekly','monthly'].includes(changes.repeat)) throw new KanbanError(400,'Invalid repeat rule');
      const repeat=changes.repeat||null;
      if(repeat!==(card.repeat_rule||null)){values.repeat_rule=repeat;diff.repeat=[card.repeat_rule||null,repeat];}
    }
    const start=Object.hasOwn(values,'start_date')?values.start_date:card.start_date;
    const due=Object.hasOwn(values,'due_date')?values.due_date:card.due_date;
    if(start&&due&&start>due) throw new KanbanError(400,'The start date is after the due date');
    if(Object.keys(values).length) await conn.query(`UPDATE ${T.cards} SET ${Object.keys(values).map(k=>`${k}=?`).join(',')} WHERE id=?`,[...Object.values(values),cid]);
    if(changes.assignees!=null){
      const next=ids(changes.assignees,'assignees'); await checkPeople(conn,next);
      const old=(await query(conn,`SELECT user_id FROM ${T.assignees} WHERE card_id=?`,[cid])).map(x=>Number(x.user_id));
      if(old.sort().join(',')!==next.sort().join(',')){
        await conn.query(`DELETE FROM ${T.assignees} WHERE card_id=?`,[cid]);
        for(const uid of next) await conn.query(`INSERT INTO ${T.assignees} (card_id,user_id) VALUES (?,?)`,[cid,uid]);
        diff.assignees={added:next.filter(x=>!old.includes(x)),removed:old.filter(x=>!next.includes(x))};
      }
    }
    if(changes.assignee_names!=null){
      const next=cleanNames(changes.assignee_names),old=(await query(conn,`SELECT name FROM ${T.names} WHERE card_id=? ORDER BY position,name`,[cid])).map(x=>x.name);
      if(next.join('\0')!==old.join('\0')){
        await conn.query(`DELETE FROM ${T.names} WHERE card_id=?`,[cid]);
        for(let i=0;i<next.length;i++) await conn.query(`INSERT INTO ${T.names} (card_id,name,position) VALUES (?,?,?)`,[cid,next[i],i]);
        diff.assignee_names=true;
      }
    }
    if(changes.labels!=null){
      const next=ids(changes.labels,'labels');await checkLabels(conn,boardId,next);
      const old=(await query(conn,`SELECT label_id FROM ${T.cardLabels} WHERE card_id=?`,[cid])).map(x=>Number(x.label_id));
      if(old.sort().join(',')!==next.sort().join(',')){
        await conn.query(`DELETE FROM ${T.cardLabels} WHERE card_id=?`,[cid]);
        for(const lid of next) await conn.query(`INSERT INTO ${T.cardLabels} (card_id,label_id) VALUES (?,?)`,[cid,lid]);
        diff.labels=true;
      }
    }
    if(Object.keys(diff).length) await logChange(conn,boardId,'card_updated',cid,{changes:diff});
    if(changes.archived!=null&&Boolean(changes.archived)!==Boolean(Number(card.archived))){
      await conn.query(`UPDATE ${T.cards} SET archived=? WHERE id=?`,[changes.archived?1:0,cid]);
      action=changes.archived?'card_archived':'card_restored';
      await logChange(conn,boardId,action,cid);
    }
  });
  publishBoardChange(boardId,action,cid);
  return getCard(cid);
}

async function moveCard(cardId: number | string, body) {
  const cid=positiveId(cardId,'card id'),columnId=positiveId(body.column_id,'column id'),pool=require('../../db').notesPool;
  let boardId,nextInfo=null;
  await withTransaction(async conn=>{
    const {card}=await cardAccess(conn,cid,'edit');boardId=Number(card.board_id);
    const source=await one(conn,`SELECT * FROM ${T.columns} WHERE id=?`,[card.column_id]);
    const target=await boardColumn(conn,boardId,columnId);
    const pos=body.position==null?await topPosition(conn,columnId):Number(body.position);
    if(!Number.isFinite(pos)||Math.abs(pos)>1e12) throw new KanbanError(400,'Invalid position');
    const now=Date.now()/1000;
    const completed=boolDone(target.is_done)?(card.completed_at==null?now:Number(card.completed_at)):null;
    await conn.query(`UPDATE ${T.cards} SET column_id=?,position=?,completed_at=? WHERE id=?`,[columnId,pos,completed,cid]);
    await renumberCards(conn,columnId);
    await logChange(conn,boardId,'card_moved',cid,{from:source.name,to:target.name});
    if(card.repeat_rule&&boolDone(target.is_done)&&!boolDone(source.is_done)){
      const first=await one(conn,`SELECT * FROM ${T.columns} WHERE board_id=? AND is_done=0 ORDER BY position,id LIMIT 1`,[boardId]);
      if(first){
        const today=new Date(),due=nextDue(card.repeat_rule,card.due_date,today);
        let start=null;
        if(card.start_date&&card.due_date){
          const lead=Math.round((Date.parse(card.due_date+'T00:00:00Z')-Date.parse(card.start_date+'T00:00:00Z'))/86400000);
          const d=new Date(due+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-lead);start=d.toISOString().slice(0,10);
        }
        const now2=Date.now()/1000,position=await topPosition(conn,Number(first.id));
        const [created]=await conn.query(
          `INSERT INTO ${T.cards} (board_id,column_id,title,description,priority,start_date,due_date,position,archived,completed_at,repeat_rule,created_by,created_at,updated_at,updated_by)
           VALUES (?,?,?,?,?,?,?,?,0,NULL,?,?,?,?,?)`,
          [boardId,first.id,card.title,card.description,card.priority,start,due,position,card.repeat_rule,USER.id,now2,now2,USER.username],
        );
        const nextId=Number(created.insertId);
        for(const table of [T.assignees,T.cardLabels,T.links]){
          const rows=await query(conn,`SELECT * FROM ${table} WHERE card_id=?`,[cid]);
          for(const row of rows){
            if(table===T.assignees) await conn.query(`INSERT INTO ${table} (card_id,user_id) VALUES (?,?)`,[nextId,row.user_id]);
            else if(table===T.cardLabels) await conn.query(`INSERT INTO ${table} (card_id,label_id) VALUES (?,?)`,[nextId,row.label_id]);
            else await conn.query(`INSERT INTO ${table} (card_id,kind,target_id,added_by,created_at) VALUES (?,?,?,?,?)`,[nextId,row.kind,row.target_id,row.added_by,now2]);
          }
        }
        const assignedNames=await query(conn,`SELECT name,position FROM ${T.names} WHERE card_id=? ORDER BY position,name`,[cid]);
        for(const row of assignedNames) await conn.query(`INSERT INTO ${T.names} (card_id,name,position) VALUES (?,?,?)`,[nextId,row.name,row.position]);
        const steps=await query(conn,`SELECT text,position FROM ${T.checklist} WHERE card_id=? ORDER BY position,id`,[cid]);
        for(const row of steps) await conn.query(`INSERT INTO ${T.checklist} (card_id,text,done,position,created_at) VALUES (?,?,0,?,?)`,[nextId,row.text,row.position,now2]);
        await conn.query(`UPDATE ${T.cards} SET repeat_rule=NULL WHERE id=?`,[cid]);
        await logChange(conn,boardId,'card_repeated',nextId,{title:card.title,due,column:first.name});
        nextInfo={id:nextId,due_date:due,column:first.name};
      }
    }
  });
  publishBoardChange(boardId,'card_moved',cid);
  return {...await getCard(cid),...(nextInfo?{next:nextInfo}:{})};
}

async function deleteCard(cardId: number | string) {
  const cid=positiveId(cardId,'card id'),pool=require('../../db').notesPool;
  let boardId, files=[];
  await withTransaction(async conn=>{
    const {card}=await cardAccess(conn,cid,'edit');boardId=Number(card.board_id);
    if(!boolDone(card.archived)) throw new KanbanError(409,'Archive the card first');
    files=await query(conn,`SELECT file,thumb FROM ${T.attachments} WHERE card_id=?`,[cid]);
    for(const table of [T.attachments,T.comments,T.checklist,T.assignees,T.cardLabels,T.links,T.names,T.activity])
      await conn.query(`DELETE FROM ${table} WHERE card_id=?`,[cid]);
    await conn.query(`DELETE FROM ${T.cards} WHERE id=?`,[cid]);
    await logChange(conn,boardId,'card_deleted',null,{title:card.title});
    await conn.query(`UPDATE ${T.activity} SET card_id=? WHERE board_id=? AND action='card_deleted' AND card_id IS NULL ORDER BY id DESC LIMIT 1`,[cid,boardId]);
    for(const file of files){
      for(const name of [file.file,file.thumb]){
        if(name&&/^[0-9a-f]{32}(\.[a-z0-9]{1,5})?$/.test(name)){
          const target=path.join(require('./kanban-node.cts').FILE_ROOT,String(boardId),name);
          try{await fs.unlink(target);}catch(e){if(e.code!=='ENOENT') console.warn('[Kanban] Could not remove attachment file:',e.message);}
        }
      }
    }
  });
  publishBoardChange(boardId,'card_deleted',cid);
  return {deleted:cid};
}

async function addChecklist(cardId: number | string, text) {
  const cid=positiveId(cardId,'card id'),value=String(text||'').trim();
  if(!value||value.length>500) throw new KanbanError(400,'Invalid checklist text');
  const pool=require('../../db').notesPool;let boardId;
  await withTransaction(async conn=>{
    const {card}=await cardAccess(conn,cid,'edit');boardId=Number(card.board_id);
    const last=await one(conn,`SELECT COALESCE(MAX(position),0) AS p FROM ${T.checklist} WHERE card_id=?`,[cid]);
    await conn.query(`INSERT INTO ${T.checklist} (card_id,text,done,position,created_at) VALUES (?,?,0,?,?)`,[cid,value,Number(last.p)+STEP,Date.now()/1000]);
    await logChange(conn,boardId,'item_added',cid,{text:value});
  });
  publishBoardChange(boardId,'item_added',cid);return getCard(cid);
}
async function updateChecklist(itemId: number | string, changes) {
  const iid=positiveId(itemId,'checklist id');let cardId,boardId,actions=[];
  await withTransaction(async conn=>{
    const item=await one(conn,`SELECT * FROM ${T.checklist} WHERE id=?`,[iid]);
    if(!item) throw new KanbanError(404,'Step not found');
    cardId=Number(item.card_id);const {card}=await cardAccess(conn,cardId,'edit');boardId=Number(card.board_id);
    const values: Record<string, string | number | null>={};
    if(changes.text!=null){
      const text=String(changes.text).trim();
      if(!text||text.length>500)throw new KanbanError(400,'Invalid checklist text');
      if(text!==item.text){values.text=text;actions.push(['item_updated',{text,before:item.text}]);}
    }
    if(changes.done!=null&&Boolean(changes.done)!==boolDone(item.done)){
      const done=Boolean(changes.done);
      values.done=done?1:0;values.done_by=done?USER.username:null;values.done_at=done?Date.now()/1000:null;
      actions.push([done?'item_done':'item_undone',{text:values.text||item.text}]);
    }
    if(changes.position!=null){
      const n=Number(changes.position);
      if(!Number.isFinite(n)||Math.abs(n)>1e12)throw new KanbanError(400,'Invalid position');
      if(n!==Number(item.position)){values.position=n;actions.push(['item_moved',{text:values.text||item.text}]);}
    }
    if(Object.keys(values).length){
      await conn.query(`UPDATE ${T.checklist} SET ${Object.keys(values).map(k=>`${k}=?`).join(',')} WHERE id=?`,[...Object.values(values),iid]);
      if(Object.hasOwn(values,'position')) await renumberChecklist(conn,cardId);
      for(const [action,details] of actions) await logChange(conn,boardId,action,cardId,details);
    }
  });
  for(const [action] of actions) publishBoardChange(boardId,action,cardId);
  return getCard(cardId);
}
async function renumberChecklist(conn,cardId: number | string){
  const rows=await query(conn,`SELECT id,position FROM ${T.checklist} WHERE card_id=? ORDER BY position,id`,[cardId]);
  const positions=rows.map(r=>Number(r.position));
  if(!positions.some((p,i)=>Math.abs(p)>1e12||(i>0&&p-positions[i-1]<1e-3))) return;
  for(let i=0;i<rows.length;i++) await conn.query(`UPDATE ${T.checklist} SET position=? WHERE id=?`,[(i+1)*STEP,rows[i].id]);
}
async function deleteChecklist(itemId: number | string) {
  const iid=positiveId(itemId,'checklist id'),pool=require('../../db').notesPool;let cardId,boardId;
  await withTransaction(async conn=>{
    const item=await one(conn,`SELECT * FROM ${T.checklist} WHERE id=?`,[iid]);
    if(!item) throw new KanbanError(404,'Step not found');
    cardId=Number(item.card_id);const {card}=await cardAccess(conn,cardId,'edit');boardId=Number(card.board_id);
    await conn.query(`DELETE FROM ${T.checklist} WHERE id=?`,[iid]);
    await logChange(conn,boardId,'item_deleted',cardId,{text:item.text});
  });
  publishBoardChange(boardId,'item_deleted',cardId);return getCard(cardId);
}
async function addComment(cardId: number | string, body) {
  const cid=positiveId(cardId,'card id'),text=String(body||'').trim();
  if(!text||text.length>10000) throw new KanbanError(400,'Invalid comment');
  const pool=require('../../db').notesPool;let boardId;
  await withTransaction(async conn=>{
    const {card}=await cardAccess(conn,cid,'edit');boardId=Number(card.board_id);
    const [result]=await conn.query(`INSERT INTO ${T.comments} (card_id,user_id,body,created_at) VALUES (?,?,?,?)`,[cid,USER.id,text,Date.now()/1000]);
    await logChange(conn,boardId,'comment_added',cid,{comment_id:Number(result.insertId),excerpt:text.slice(0,120)});
  });
  publishBoardChange(boardId,'comment_added',cid);return getCard(cid);
}
async function editComment(commentId: number | string, body) {
  const idv=positiveId(commentId,'comment id'),text=String(body||'').trim();
  if(!text||text.length>10000) throw new KanbanError(400,'Invalid comment');
  const pool=require('../../db').notesPool;let cardId,boardId;
  await withTransaction(async conn=>{
    const row=await one(conn,`SELECT * FROM ${T.comments} WHERE id=?`,[idv]);
    if(!row) throw new KanbanError(404,'Comment not found');
    cardId=Number(row.card_id);const {card,board,canManage}=await cardAccess(conn,cardId,'read');boardId=Number(card.board_id);
    if(Number(row.user_id)!==USER.id) throw new KanbanError(403,'Only the author can edit a comment');
    if(boolDone(board.archived)) throw new KanbanError(409,'The board is archived: restore it first');
    if(text!==row.body){
      await conn.query(`UPDATE ${T.comments} SET body=?,edited_at=? WHERE id=?`,[text,Date.now()/1000,idv]);
      await logChange(conn,boardId,'comment_edited',cardId,{comment_id:idv,excerpt:text.slice(0,120)});
    }
  });
  publishBoardChange(boardId,'comment_edited',cardId);return getCard(cardId);
}
async function deleteComment(commentId: number | string) {
  const idv=positiveId(commentId,'comment id'),pool=require('../../db').notesPool;let cardId,boardId;
  await withTransaction(async conn=>{
    const row=await one(conn,`SELECT * FROM ${T.comments} WHERE id=?`,[idv]);
    if(!row) throw new KanbanError(404,'Comment not found');
    cardId=Number(row.card_id);const {card,board,canManage}=await cardAccess(conn,cardId,'read');boardId=Number(card.board_id);
    if(Number(row.user_id)!==USER.id&&!canManage) throw new KanbanError(403,"Only the author or the board's owners can delete a comment");
    if(boolDone(board.archived)) throw new KanbanError(409,'The board is archived: restore it first');
    await conn.query(`DELETE FROM ${T.comments} WHERE id=?`,[idv]);
    await logChange(conn,boardId,'comment_deleted',cardId,{comment_id:idv,excerpt:String(row.body).slice(0,120)});
  });
  publishBoardChange(boardId,'comment_deleted',cardId);return getCard(cardId);
}

module.exports = {
  validIsoDate, getCard, createCard, updateCard, moveCard, deleteCard,
  addChecklist, updateChecklist, deleteChecklist,
  addComment, editComment, deleteComment,
};
