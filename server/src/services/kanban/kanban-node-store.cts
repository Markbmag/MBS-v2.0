'use strict';

const {
  USER, KanbanError, positiveId, cleanNames, withTransaction, publishBoardChange,
} = require('./kanban-node.cts');

const T = Object.freeze({
  boards: 'mbs_kanban_boards',
  members: 'mbs_kanban_board_members',
  columns: 'mbs_kanban_columns',
  labels: 'mbs_kanban_labels',
  cards: 'mbs_kanban_cards',
  assignees: 'mbs_kanban_card_assignees',
  names: 'mbs_kanban_card_names',
  cardLabels: 'mbs_kanban_card_labels',
  checklist: 'mbs_kanban_checklist_items',
  comments: 'mbs_kanban_comments',
  attachments: 'mbs_kanban_attachments',
  activity: 'mbs_kanban_activity',
  links: 'mbs_kanban_card_links',
});

const STEP = 1024;
const DONE_KEEP_DEFAULT = 14;
const PRIORITIES = new Set(['low', 'normal', 'high', 'urgent']);
const REPEATS = new Set(['daily', 'weekdays', 'weekly', 'monthly']);

async function query(conn, sql, params = []) {
  const [rows] = await conn.query(sql, params);
  return rows;
}
async function one(conn, sql, params = []) {
  const rows = await query(conn, sql, params);
  return rows[0] || null;
}
function id(value, label) { return positiveId(value, label); }
function bool(value) { return Boolean(Number(value)); }
function isoDate(value, label) {
  if (value == null || value === '') return null;
  const s = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new KanbanError(400, `Invalid ${label}`);
  const d = new Date(`${s}T00:00:00.000Z`);
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== s) throw new KanbanError(400, `Invalid ${label}`);
  return s;
}
function boundedText(value, label, max, required = false) {
  if (value == null && !required) return null;
  const s = String(value).trim();
  if ((required && !s) || s.length > max) throw new KanbanError(400, `Invalid ${label}`);
  return s;
}
function validColor(value, required = false) {
  if (value == null && !required) return null;
  const s = String(value).trim();
  if (!/^(#[0-9a-fA-F]{6}|[a-z]{2,10}(\.[0-9]{2,3})?)$/.test(s)) throw new KanbanError(400, 'Invalid color');
  return s;
}
function validPosition(value) {
  if (value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) > 1e12) throw new KanbanError(400, 'Invalid position');
  return n;
}
function doneKeep(board) {
  return board.done_keep_days == null ? DONE_KEEP_DEFAULT : Number(board.done_keep_days);
}

async function access(conn, boardId: number | string, need = 'read', archivedOk = false) {
  const board = await one(conn, `SELECT * FROM ${T.boards} WHERE id=?`, [boardId]);
  if (!board) throw new KanbanError(404, 'Board not found');
  const member = await one(conn, `SELECT role FROM ${T.members} WHERE board_id=? AND user_id=? ORDER BY (role='owner') DESC LIMIT 1`, [boardId, USER.id]);
  const role = member?.role || null;
  const canEdit = USER.is_admin || role !== null;
  const canManage = USER.is_admin || role === 'owner';
  if ((bool(board.archived) || bool(board.private)) && !canEdit) throw new KanbanError(404, 'Board not found');
  if (need === 'edit' && !canEdit) throw new KanbanError(403, 'Only members of this board can change it');
  if (need === 'manage' && !canManage) throw new KanbanError(403, "Only the board's owners can do this");
  if (need !== 'read' && bool(board.archived) && !archivedOk) throw new KanbanError(409, 'The board is archived: restore it first');
  return { board, role, canEdit, canManage };
}

async function logChange(conn, boardId: number | string, action, cardId = null, details = null) {
  const now = Date.now() / 1000;
  await conn.query(
    `INSERT INTO ${T.activity} (board_id,card_id,user_id,action,details,created_at) VALUES (?,?,?,?,?,?)`,
    [boardId, cardId, USER.id, action, details ? JSON.stringify(details) : null, now],
  );
  await conn.query(`UPDATE ${T.boards} SET updated_at=?,updated_by=? WHERE id=?`, [now, USER.username, boardId]);
  if (cardId != null) await conn.query(`UPDATE ${T.cards} SET updated_at=?,updated_by=? WHERE id=?`, [now, USER.username, cardId]);
  return now;
}

async function boardSummary(conn, board, role = null) {
  const owner = Number(board.owner_id) === USER.id ? { username: USER.username } : null;
  const [memberCount] = await query(conn, `SELECT COUNT(*) AS n FROM ${T.members} WHERE board_id=?`, [board.id]);
  const counts = await query(conn,
    `SELECT col.is_done,COUNT(*) AS n FROM ${T.cards} card JOIN ${T.columns} col ON col.id=card.column_id
     WHERE card.board_id=? AND card.archived=0 GROUP BY col.is_done`, [board.id]);
  const memberRows = await query(conn,
    `SELECT user_id,group_id FROM ${T.members} WHERE board_id=? ORDER BY id`, [board.id]);
  const names = memberRows.filter(r => Number(r.user_id) === USER.id).map(() => USER.username);
  return {
    id: Number(board.id), name: board.name, description: board.description, color: board.color,
    owner: owner?.username || (Number(board.owner_id) === USER.id ? USER.username : null),
    owner_id: board.owner_id == null ? null : (Number(board.owner_id) >= 0 ? Number(board.owner_id) : null),
    role, can_edit: USER.is_admin || role !== null, can_manage: USER.is_admin || role === 'owner',
    members_count: Number(memberCount?.n || 0), member_names: names.sort((a,b) => a.localeCompare(b)).slice(0,6),
    cards_open: Number(counts.find(r => !bool(r.is_done))?.n || 0),
    cards_done: Number(counts.find(r => bool(r.is_done))?.n || 0),
    created_at: Number(board.created_at), updated_at: Number(board.updated_at), updated_by: board.updated_by,
    archived: bool(board.archived), private: bool(board.private), done_keep_days: doneKeep(board),
  };
}

async function cardSummaries(conn, rows) {
  if (!rows.length) return [];
  const ids = rows.map(r => Number(r.id));
  const marks = ids.map(() => '?').join(',');
  const [assignees, names, labels, checks, comments, attachments] = await Promise.all([
    query(conn, `SELECT card_id,user_id FROM ${T.assignees} WHERE card_id IN (${marks}) ORDER BY user_id`, ids),
    query(conn, `SELECT card_id,name FROM ${T.names} WHERE card_id IN (${marks}) ORDER BY position,name`, ids),
    query(conn, `SELECT card_id,label_id FROM ${T.cardLabels} WHERE card_id IN (${marks}) ORDER BY label_id`, ids),
    query(conn, `SELECT card_id,SUM(done=1) AS done,COUNT(*) AS total FROM ${T.checklist} WHERE card_id IN (${marks}) GROUP BY card_id`, ids),
    query(conn, `SELECT card_id,COUNT(*) AS total FROM ${T.comments} WHERE card_id IN (${marks}) GROUP BY card_id`, ids),
    query(conn, `SELECT id,card_id,content_type,thumb FROM ${T.attachments} WHERE card_id IN (${marks}) ORDER BY id`, ids),
  ]);
  const grouped = (list, key, value) => {
    const out = new Map();
    for (const row of list) {
      const k = Number(row[key]);
      if (!out.has(k)) out.set(k, []);
      out.get(k).push(value(row));
    }
    return out;
  };
  const aMap = grouped(assignees,'card_id',r=>Number(r.user_id));
  const nMap = grouped(names,'card_id',r=>r.name);
  const lMap = grouped(labels,'card_id',r=>Number(r.label_id));
  const cMap = new Map(checks.map(r=>[Number(r.card_id),{done:Number(r.done||0),total:Number(r.total||0)}]));
  const cmMap = new Map(comments.map(r=>[Number(r.card_id),Number(r.total)]));
  const fMap = new Map();
  for (const f of attachments) {
    const k=Number(f.card_id);
    const item=fMap.get(k)||{count:0,cover:null};
    item.count++;
    if (!item.cover && f.thumb && String(f.content_type).startsWith('image/')) item.cover=`/api/kanban/attachments/${f.id}/thumb`;
    fMap.set(k,item);
  }
  return rows.map(c=>{
    const f=fMap.get(Number(c.id))||{count:0,cover:null};
    return {
      id:Number(c.id),board_id:Number(c.board_id),column_id:Number(c.column_id),title:c.title,priority:c.priority,
      start_date:c.start_date,due_date:c.due_date,position:Number(c.position),archived:bool(c.archived),
      assignees:aMap.get(Number(c.id))||[],assignee_names:nMap.get(Number(c.id))||[],labels:lMap.get(Number(c.id))||[],
      checklist:cMap.get(Number(c.id))||{done:0,total:0},comments:cmMap.get(Number(c.id))||0,
      attachments:f.count,cover:f.cover,completed_at:c.completed_at==null?null:Number(c.completed_at),
      updated_at:Number(c.updated_at),updated_by:c.updated_by,repeat:c.repeat_rule||null,
    };
  });
}

async function listBoards(archived = false) {
  const pool = require('../../db').notesPool;
  const rows = await query(pool, `SELECT * FROM ${T.boards} WHERE archived=? ORDER BY updated_at DESC,id DESC`, [archived ? 1 : 0]);
  const out=[];
  for(const row of rows){
    const member=await one(pool,`SELECT role FROM ${T.members} WHERE board_id=? AND user_id=? ORDER BY (role='owner') DESC LIMIT 1`,[row.id,USER.id]);
    if ((archived || bool(row.private)) && !USER.is_admin && !member) continue;
    out.push(await boardSummary(pool,row,member?.role||null));
  }
  return {boards:out};
}

async function createBoard(body, lang = 'en') {
  const name=boundedText(body.name,'name',120,true);
  const description=body.description==null?null:boundedText(body.description,'description',5000);
  const color=validColor(body.color);
  if(body.template!=null&&body.template!=='basic') throw new KanbanError(400,'Invalid board template');
  const privateBoard=Boolean(body.private);
  const pool=require('../../db').notesPool;
  let boardId;
  await withTransaction(async conn=>{
    const now=Date.now()/1000;
    const [result]=await conn.query(
      `INSERT INTO ${T.boards} (name,description,color,owner_id,archived,created_at,updated_at,updated_by,private,done_keep_days)
       VALUES (?,?,?,?,0,?,?,?,?,?)`,
      [name,description,color,USER.id,now,now,USER.username,privateBoard?1:0,DONE_KEEP_DEFAULT],
    );
    boardId=Number(result.insertId);
    await conn.query(`INSERT INTO ${T.members} (board_id,user_id,role) VALUES (?,?,'owner')`,[boardId,USER.id]);
    if((body.template||'basic')==='basic'){
      const columns=lang==='ru'?[['К выполнению',0],['В работе',0],['Готово',1]]:[['To do',0],['In progress',0],['Done',1]];
      for(let i=0;i<columns.length;i++) await conn.query(
        `INSERT INTO ${T.columns} (board_id,name,position,is_done) VALUES (?,?,?,?)`,
        [boardId,columns[i][0],(i+1)*STEP,columns[i][1]],
      );
    }
    await logChange(conn,boardId,'board_created',null,{name});
  });
  publishBoardChange(boardId,'board_created');
  const board=await one(pool,`SELECT * FROM ${T.boards} WHERE id=?`,[boardId]);
  return boardSummary(pool,board,'owner');
}

async function getBoard(boardId: number | string, archivedCards = false) {
  const pool=require('../../db').notesPool;
  const {board,role}=await access(pool,id(boardId,'board id'));
  const columns=await query(pool,`SELECT * FROM ${T.columns} WHERE board_id=? ORDER BY position,id`,[boardId]);
  const labels=await query(pool,`SELECT * FROM ${T.labels} WHERE board_id=? ORDER BY name,id`,[boardId]);
  let cards=await query(pool,`SELECT * FROM ${T.cards} WHERE board_id=? AND archived=? ORDER BY column_id,position,id`,[boardId,archivedCards?1:0]);
  let finishedEarlier=0;
  const keep=doneKeep(board);
  if(keep&&!archivedCards){
    const doneIds=columns.filter(c=>bool(c.is_done)).map(c=>Number(c.id));
    if(doneIds.length){
      const cutoff=Date.now()/1000-keep*86400;
      const before=cards.length;
      cards=cards.filter(c=>!(doneIds.includes(Number(c.column_id))&&(c.completed_at==null||Number(c.completed_at)<cutoff)));
      finishedEarlier=before-cards.length;
    }
  }
  const summaries=await cardSummaries(pool,cards);
  const assigned=[...new Set(summaries.flatMap(c=>c.assignees))];
  const people=[{id:USER.id,username:USER.username,is_active:1}];
  const members=await query(pool,
    `SELECT id,user_id,group_id,role FROM ${T.members} WHERE board_id=? ORDER BY id`,[boardId]);
  const groups=[];
  return {
    board:{...(await boardSummary(pool,board,role)),finished_earlier:finishedEarlier},
    columns:columns.map(c=>({id:Number(c.id),name:c.name,color:c.color,position:Number(c.position),is_done:bool(c.is_done)})),
    labels:labels.map(l=>({id:Number(l.id),name:l.name,color:l.color})),
    members:members.map(m=>({id:Number(m.id),user:m.user_id==null?null:Number(m.user_id),group:m.group_id==null?null:Number(m.group_id),role:m.role,name:Number(m.user_id)===USER.id?USER.username:null})),
    cards:summaries,
    people:people.map(p=>({id:Number(p.id),username:p.username,...(bool(p.is_active)?{}:{active:false})})),
    groups:groups.map(g=>({id:Number(g.id),name:g.name})),
  };
}

async function updateBoard(boardId: number | string, changes) {
  const pool=require('../../db').notesPool;
  const bid=id(boardId,'board id');
  let action=null;
  await withTransaction(async conn=>{
    const acc=await access(conn,bid,'manage',Object.hasOwn(changes,'archived'));
    const current=acc.board;
    const values: Record<string, string | number | null>={};
    for(const key of ['name','description','color','private','done_keep_days']){
      if(!Object.hasOwn(changes,key)) continue;
      if(changes[key]===null&&(key==='name'||key==='private'||key==='done_keep_days')) continue;
      let value=changes[key];
      if(key==='name') value=boundedText(value,'name',120,true);
      if(key==='description'&&value!=null&&String(value).length>5000) throw new KanbanError(400,'Description is too long');
      if(key==='color') value=validColor(value);
      if(key==='private') value=value?1:0;
      if(key==='done_keep_days'&&![0,7,14,30].includes(Number(value))) throw new KanbanError(400,'Invalid done_keep_days');
      if(key==='done_keep_days') value=Number(value);
      if(value!==current[key]) values[key]=value;
    }
    if(Object.keys(values).length){
      const sets=Object.keys(values).map(k=>`${k}=?`).join(',');
      await conn.query(`UPDATE ${T.boards} SET ${sets} WHERE id=?`,[...Object.values(values),bid]);
      await logChange(conn,bid,'board_updated',null,{changes:values});
      action='board_updated';
    }
    if(Object.hasOwn(changes,'archived')&&changes.archived!==null&&Boolean(changes.archived)!==bool(current.archived)){
      await conn.query(`UPDATE ${T.boards} SET archived=? WHERE id=?`,[changes.archived?1:0,bid]);
      await logChange(conn,bid,changes.archived?'board_archived':'board_restored');
      action=changes.archived?'board_archived':'board_restored';
    }
  });
  if(action) publishBoardChange(bid,action);
  const row=await one(pool,`SELECT * FROM ${T.boards} WHERE id=?`,[bid]);
  const member=await one(pool,`SELECT role FROM ${T.members} WHERE board_id=? AND user_id=? LIMIT 1`,[bid,USER.id]);
  return boardSummary(pool,row,member?.role||null);
}

async function renumberColumns(conn,boardId: number | string) {
  const rows=await query(conn,`SELECT id,position FROM ${T.columns} WHERE board_id=? ORDER BY position,id`,[boardId]);
  const positions=rows.map(r=>Number(r.position));
  if(!positions.some((p,i)=>Math.abs(p)>1e12||(i>0&&p-positions[i-1]<1e-3))) return;
  for(let i=0;i<rows.length;i++) await conn.query(`UPDATE ${T.columns} SET position=? WHERE id=?`,[(i+1)*STEP,rows[i].id]);
}

async function createColumn(boardId: number | string, body) {
  const bid=id(boardId,'board id'), name=boundedText(body.name,'name',80,true), color=validColor(body.color);
  const pool=require('../../db').notesPool;
  let cid;
  await withTransaction(async conn=>{
    await access(conn,bid,'edit');
    const top=await one(conn,`SELECT COALESCE(MAX(position),0) AS p FROM ${T.columns} WHERE board_id=?`,[bid]);
    const [result]=await conn.query(`INSERT INTO ${T.columns} (board_id,name,color,position,is_done) VALUES (?,?,?,?,?)`,
      [bid,name,color,Number(top.p)+STEP,body.is_done?1:0]);
    cid=Number(result.insertId);
    await logChange(conn,bid,'column_created',null,{name});
  });
  publishBoardChange(bid,'column_created');
  const row=await one(pool,`SELECT * FROM ${T.columns} WHERE id=?`,[cid]);
  return {id:cid,name:row.name,color:row.color,position:Number(row.position),is_done:bool(row.is_done)};
}

async function updateColumn(columnId: number | string, changes) {
  const cid=id(columnId,'column id'), pool=require('../../db').notesPool;
  let boardId, action=null;
  await withTransaction(async conn=>{
    const col=await one(conn,`SELECT * FROM ${T.columns} WHERE id=?`,[cid]);
    if(!col) throw new KanbanError(404,'Column not found');
    boardId=Number(col.board_id);
    await access(conn,boardId,'edit');
    const values: Record<string, string | number | null>={};
    for(const key of ['name','color','is_done','position']){
      if(!Object.hasOwn(changes,key)) continue;
      if(changes[key]===null&&key!=='color') continue;
      const value=key==='position'?validPosition(changes[key]):key==='name'?boundedText(changes[key],'name',80,true):key==='color'?validColor(changes[key]):(changes[key]?1:0);
      if(value!==col[key]) values[key]=value;
    }
    if(Object.keys(values).length){
      await conn.query(`UPDATE ${T.columns} SET ${Object.keys(values).map(k=>`${k}=?`).join(',')} WHERE id=?`,[...Object.values(values),cid]);
      if(Object.hasOwn(values,'is_done')){
        if(values.is_done) await conn.query(`UPDATE ${T.cards} SET completed_at=COALESCE(completed_at,?) WHERE column_id=?`,[Date.now()/1000,cid]);
        else await conn.query(`UPDATE ${T.cards} SET completed_at=NULL WHERE column_id=?`,[cid]);
      }
      if(Object.hasOwn(values,'position')) await renumberColumns(conn,boardId);
      action=Object.hasOwn(values,'position')&&Object.keys(values).length===1?'column_moved':'column_updated';
      await logChange(conn,boardId,action,null,{column:col.name,changes:values});
    }
  });
  if(boardId&&action) publishBoardChange(boardId,action);
  const row=await one(pool,`SELECT * FROM ${T.columns} WHERE id=?`,[cid]);
  return {id:cid,name:row.name,color:row.color,position:Number(row.position),is_done:bool(row.is_done)};
}

async function deleteColumn(columnId: number | string) {
  const cid=id(columnId,'column id'), pool=require('../../db').notesPool;
  let boardId;
  await withTransaction(async conn=>{
    const col=await one(conn,`SELECT * FROM ${T.columns} WHERE id=?`,[cid]);
    if(!col) throw new KanbanError(404,'Column not found');
    boardId=Number(col.board_id);
    await access(conn,boardId,'edit');
    const count=await one(conn,`SELECT COUNT(*) AS n FROM ${T.cards} WHERE column_id=? AND archived=0`,[cid]);
    if(Number(count.n)) throw new KanbanError(409,'Move its cards first');
    const other=await one(conn,`SELECT * FROM ${T.columns} WHERE board_id=? AND id<>? ORDER BY position,id LIMIT 1`,[boardId,cid]);
    if(!other) throw new KanbanError(409,'A board needs at least one column');
    await conn.query(`UPDATE ${T.cards} SET column_id=?,completed_at=? WHERE column_id=?`,
      [other.id,bool(other.is_done)?Date.now()/1000:null,cid]);
    await conn.query(`DELETE FROM ${T.columns} WHERE id=?`,[cid]);
    await logChange(conn,boardId,'column_deleted',null,{name:col.name});
  });
  publishBoardChange(boardId,'column_deleted');
  return {deleted:cid};
}

async function createLabel(boardId: number | string, body) {
  const bid=id(boardId,'board id'),name=boundedText(body.name,'name',60,true),color=validColor(body.color,true);
  const pool=require('../../db').notesPool;
  let lid;
  await withTransaction(async conn=>{
    await access(conn,bid,'edit');
    const [result]=await conn.query(`INSERT INTO ${T.labels} (board_id,name,color) VALUES (?,?,?)`,[bid,name,color]);
    lid=Number(result.insertId);
    await logChange(conn,bid,'label_created',null,{name,color});
  });
  publishBoardChange(bid,'label_created');
  return {id:lid,name,color};
}

async function updateLabel(labelId: number | string, changes) {
  const lid=id(labelId,'label id'),pool=require('../../db').notesPool;
  let boardId;
  await withTransaction(async conn=>{
    const label=await one(conn,`SELECT * FROM ${T.labels} WHERE id=?`,[lid]);
    if(!label) throw new KanbanError(404,'Label not found');
    boardId=Number(label.board_id);
    await access(conn,boardId,'edit');
    const values: Record<string, string | number | null>={};
    if(Object.hasOwn(changes,'name')&&changes.name!==null&&changes.name!==label.name) values.name=boundedText(changes.name,'name',60,true);
    if(Object.hasOwn(changes,'color')&&changes.color!==null&&changes.color!==label.color) values.color=validColor(changes.color,true);
    if(Object.keys(values).length){
      await conn.query(`UPDATE ${T.labels} SET ${Object.keys(values).map(k=>`${k}=?`).join(',')} WHERE id=?`,[...Object.values(values),lid]);
      await logChange(conn,boardId,'label_updated',null,{label:label.name,changes:values});
    }
  });
  if(boardId) publishBoardChange(boardId,'label_updated');
  const row=await one(pool,`SELECT * FROM ${T.labels} WHERE id=?`,[lid]);
  return {id:lid,name:row.name,color:row.color};
}

async function deleteLabel(labelId: number | string) {
  const lid=id(labelId,'label id'),pool=require('../../db').notesPool;
  let boardId;
  await withTransaction(async conn=>{
    const label=await one(conn,`SELECT * FROM ${T.labels} WHERE id=?`,[lid]);
    if(!label) throw new KanbanError(404,'Label not found');
    boardId=Number(label.board_id);
    await access(conn,boardId,'edit');
    await conn.query(`DELETE FROM ${T.cardLabels} WHERE label_id=?`,[lid]);
    await conn.query(`DELETE FROM ${T.labels} WHERE id=?`,[lid]);
    await logChange(conn,boardId,'label_deleted',null,{name:label.name});
  });
  publishBoardChange(boardId,'label_deleted');
  return {deleted:lid};
}

async function deleteBoard(boardId: number | string) {
  const bid=positiveId(boardId,'board id'),pool=require('../../db').notesPool;
  
  await withTransaction(async conn=>{
    const {board}=await access(conn,bid,'manage',true);
    if(!bool(board.archived)) throw new KanbanError(409,'Archive the board first');
    const cards=await query(conn,`SELECT id FROM ${T.cards} WHERE board_id=?`,[bid]);
    const cardIds=cards.map(c=>Number(c.id));
    if(cardIds.length){
      const marks=cardIds.map(()=>'?').join(',');
      for(const table of [T.attachments,T.comments,T.checklist,T.assignees,T.cardLabels,T.links,T.names])
        await conn.query(`DELETE FROM ${table} WHERE card_id IN (${marks})`,cardIds);
      await conn.query(`DELETE FROM ${T.cards} WHERE board_id=?`,[bid]);
    }
    for(const table of [T.labels,T.columns,T.members,T.activity])
      await conn.query(`DELETE FROM ${table} WHERE board_id=?`,[bid]);
    await conn.query(`DELETE FROM ${T.boards} WHERE id=?`,[bid]);
  });
  const root=require('./kanban-node.cts').FILE_ROOT;
  try{await require('node:fs/promises').rm(require('node:path').join(root,String(bid)),{recursive:true,force:true});}
  catch(error){console.warn('[Kanban] Could not remove board attachment directory:',error.message);}
  publishBoardChange(bid,'board_deleted');
  return {deleted:bid};
}

module.exports = {
  listBoards, createBoard, getBoard, updateBoard, deleteBoard,
  createColumn, updateColumn, deleteColumn,
  createLabel, updateLabel, deleteLabel,
  cardSummaries, access, logChange, query, one, T, STEP, PRIORITIES, REPEATS,
};
