'use strict';

const { USER, KanbanError, positiveId, withTransaction, publishBoardChange } = require('./kanban-node.cts');
const { query, one, access, logChange, cardSummaries, T } = require('./kanban-node-store.cts');

async function membersFor(conn, boardId: number | string) {
  const rows=await query(conn,
    `SELECT id,user_id,group_id,role FROM ${T.members} WHERE board_id=? ORDER BY id`,[boardId]);
  return rows.map(r=>({id:Number(r.id),user:r.user_id==null?null:Number(r.user_id),
    group:r.group_id==null?null:Number(r.group_id),role:r.role,
    name:Number(r.user_id)===USER.id?USER.username:null}))
    .sort((a,b)=>Number(a.role!=='owner')-Number(b.role!=='owner')||Number(Boolean(a.group))-Number(Boolean(b.group))||
      String(a.name||'').localeCompare(String(b.name||'')));
}
async function setMembers(boardId: number | string, entries) {
  const bid=positiveId(boardId,'board id');
  if(!Array.isArray(entries)||entries.length>500) throw new KanbanError(400,'Invalid members');
  const wanted=new Map();
  for(const entry of entries){
    const uid=entry.user==null?null:positiveId(entry.user,'user id');
    const gid=entry.group==null?null:positiveId(entry.group,'group id');
    if(gid!=null) throw new KanbanError(400,'MBS uses one shared identity; groups are not enabled');
    if(uid!==USER.id) throw new KanbanError(400,'MBS uses one shared identity (user id 1)');
    if((uid==null)===(gid==null)) throw new KanbanError(400,'Each member is either a user or a group');
    const role=entry.role||'editor';
    if(!['editor','owner'].includes(role)) throw new KanbanError(400,'Invalid member role');
    const key=uid!=null?`u:${uid}`:`g:${gid}`;
    if(wanted.get(key)!=='owner') wanted.set(key,role);
  }
  if(![...wanted.values()].includes('owner')) throw new KanbanError(400,'A board needs at least one owner');
  const pool=require('../../db').notesPool;
  await withTransaction(async conn=>{
    await access(conn,bid,'manage');
    for(const key of wanted.keys()){
      const [kind,raw]=key.split(':');const value=Number(raw);
      if(kind!=='u'||value!==USER.id) throw new KanbanError(400,'MBS uses one shared identity (user id 1)');
    }
    await conn.query(`DELETE FROM ${T.members} WHERE board_id=?`,[bid]);
    for(const [key,role] of wanted){
      const [kind,raw]=key.split(':');const value=Number(raw);
      await conn.query(`INSERT INTO ${T.members} (board_id,user_id,group_id,role) VALUES (?,?,?,?)`,
        [bid,kind==='u'?value:null,kind==='g'?value:null,role]);
    }
    const owners=[...wanted].filter(([,role])=>role==='owner').map(([key])=>key).filter(key=>key.startsWith('u:')).map(key=>Number(key.slice(2)));
    const current=await one(conn,`SELECT owner_id FROM ${T.boards} WHERE id=?`,[bid]);
    if(owners.length&&!owners.includes(Number(current.owner_id)))
      await conn.query(`UPDATE ${T.boards} SET owner_id=? WHERE id=?`,[owners[0],bid]);
    await logChange(conn,bid,'members_changed',null,{members:await membersFor(conn,bid)});
  });
  publishBoardChange(bid,'members_changed');
  return {members:await membersFor(pool,bid)};
}

async function boardHistory(boardId: number | string, limit=100) {
  const bid=positiveId(boardId,'board id'),pool=require('../../db').notesPool;
  const n=Math.max(1,Math.min(500,Number(limit)||100));
  await access(pool,bid,'read');
  const rows=await query(pool,`SELECT * FROM ${T.activity} WHERE board_id=? ORDER BY created_at DESC,id DESC LIMIT ?`,[bid,n]);
  const ids=[...new Set(rows.map(r=>r.user_id).filter(v=>v!=null).map(Number))];
  const names=new Map(ids.includes(USER.id)?[[USER.id,USER.username]]:[]);
  return {history:rows.map(r=>({id:Number(r.id),card_id:r.card_id==null?null:Number(r.card_id),
    user:r.user_id==null?null:(names.get(Number(r.user_id))||null),action:r.action,
    details:r.details?(()=>{try{return JSON.parse(r.details)}catch(_){return {}}})():{},
    created_at:Number(r.created_at)}))};
}

async function finishedEarlier(boardId: number | string, q='', limit=50, offset=0) {
  const bid=positiveId(boardId,'board id'),pool=require('../../db').notesPool;
  const {board}=await access(pool,bid,'read'),keep=board.done_keep_days==null?14:Number(board.done_keep_days);
  if(!keep) return {cards:[],total:0,keep_days:0};
  const done=await query(pool,`SELECT id FROM ${T.columns} WHERE board_id=? AND is_done=1`,[bid]);
  if(!done.length) return {cards:[],total:0,keep_days:keep};
  const ids=done.map(r=>Number(r.id)),terms=String(q||'').slice(0,200).toLowerCase().split(/\s+/).filter(Boolean);
  const conditions=[`board_id=?`,'archived=0',`column_id IN (${ids.map(()=>'?').join(',')})`,'completed_at<?'];
  const params=[bid,...ids,Date.now()/1000-keep*86400];
  for(const term of terms){conditions.push('LOWER(title) LIKE ?');params.push(`%${term}%`);}
  const where=conditions.join(' AND ');
  const total=await one(pool,`SELECT COUNT(*) AS n FROM ${T.cards} WHERE ${where}`,params);
  const lim=Math.max(1,Math.min(200,Number(limit)||50)),off=Math.max(0,Number(offset)||0);
  const rows=await query(pool,`SELECT * FROM ${T.cards} WHERE ${where} ORDER BY completed_at DESC,id DESC LIMIT ? OFFSET ?`,[...params,lim,off]);
  return {cards:await cardSummaries(pool,rows),total:Number(total.n),keep_days:keep};
}

async function myCards(doneDays=7) {
  const pool=require('../../db').notesPool,days=Math.max(0,Math.min(60,Number(doneDays)||0)),since=Date.now()/1000-days*86400;
  const rows=await query(pool,
    `SELECT c.* FROM ${T.cards} c JOIN ${T.assignees} a ON a.card_id=c.id
     JOIN ${T.boards} b ON b.id=c.board_id
     WHERE a.user_id=? AND c.archived=0 AND b.archived=0 AND (c.completed_at IS NULL OR c.completed_at>=?)
     ORDER BY c.due_date,c.board_id,c.position,c.id`,[USER.id,since]);
  const boardIds=[...new Set(rows.map(r=>Number(r.board_id)))];
  const boards=boardIds.length?await query(pool,`SELECT * FROM ${T.boards} WHERE id IN (${boardIds.map(()=>'?').join(',')})`,boardIds):[];
  const visible=[];
  for(const board of boards){
    const member=await one(pool,`SELECT role FROM ${T.members} WHERE board_id=? AND user_id=? LIMIT 1`,[board.id,USER.id]);
    if(boolPrivate(board.private)&&!member&&!USER.is_admin) continue;
    visible.push({...board,role:member?.role||null});
  }
  const visibleIds=new Set(visible.map(b=>Number(b.id)));
  const selected=rows.filter(r=>visibleIds.has(Number(r.board_id)));
  const summaries=await cardSummaries(pool,selected);
  const doneColumns=visibleIds.size?await query(pool,`SELECT id,board_id FROM ${T.columns} WHERE is_done=1 AND board_id IN (${[...visibleIds].map(()=>'?').join(',')})`,[...visibleIds]):[];
  const doneIds=new Set(doneColumns.map(r=>Number(r.id)));
  const cards=summaries.filter(c=>!(doneIds.has(c.column_id)&&c.completed_at==null));
  const cols=visibleIds.size?await query(pool,`SELECT * FROM ${T.columns} WHERE board_id IN (${[...visibleIds].map(()=>'?').join(',')}) ORDER BY position,id`,[...visibleIds]):[];
  const labels=visibleIds.size?await query(pool,`SELECT * FROM ${T.labels} WHERE board_id IN (${[...visibleIds].map(()=>'?').join(',')}) ORDER BY name,id`,[...visibleIds]):[];
  const assigned=[...new Set(cards.flatMap(c=>c.assignees))];
  const people=assigned.includes(USER.id)?[{id:USER.id,username:USER.username}]:[];
  return {
    cards,
    boards:visible.map(b=>({id:Number(b.id),name:b.name,color:b.color,can_edit:USER.is_admin||Boolean(b.role),
      columns:cols.filter(c=>Number(c.board_id)===Number(b.id)).map(c=>({id:Number(c.id),name:c.name,color:c.color,position:Number(c.position),is_done:boolPrivate(c.is_done)})),
      labels:labels.filter(l=>Number(l.board_id)===Number(b.id)).map(l=>({id:Number(l.id),name:l.name,color:l.color}))})),
    people:people.map(p=>({id:Number(p.id),username:p.username})),
  };
}
function boolPrivate(value){return Boolean(Number(value));}

async function addLink(cardId: number | string, kind, targetId: number | string) {
  const cid=positiveId(cardId,'card id'),target=positiveId(targetId,'target id');
  if(!['dashboard','question'].includes(kind)) throw new KanbanError(400,'Unknown link');
  const pool=require('../../db').notesPool;let boardId,changed=false;
  await withTransaction(async conn=>{
    const card=await one(conn,`SELECT * FROM ${T.cards} WHERE id=?`,[cid]);
    if(!card) throw new KanbanError(404,'Card not found');
    boardId=Number(card.board_id);await access(conn,boardId,'edit');
    const table=kind==='dashboard'?'mbs_dashboards':'mbs_questions';
    let targetRow;
    try{
      targetRow=await one(conn,`SELECT d.id,d.name FROM ${table} d
        JOIN mbs_collections c ON c.id=d.collection_id
        WHERE d.id=? AND d.archived=0 AND c.archived=0`,[target]);
    }catch(error){
      if(error.code==='ER_NO_SUCH_TABLE') throw new KanbanError(503,'The saved item catalog is unavailable in NOTES');
      throw error;
    }
    if(!targetRow) throw new KanbanError(404,'The linked item does not exist or cannot be opened');
    const exists=await one(conn,`SELECT id FROM ${T.links} WHERE card_id=? AND kind=? AND target_id=?`,[cid,kind,target]);
    if(!exists){
      await conn.query(`INSERT INTO ${T.links} (card_id,kind,target_id,added_by,created_at) VALUES (?,?,?,?,?)`,[cid,kind,target,USER.id,Date.now()/1000]);
      await logChange(conn,boardId,'link_added',cid,{kind,target_id:target,name:targetRow.name});
      changed=true;
    }
  });
  if(changed)publishBoardChange(boardId,'link_added',cid);
  return require('./kanban-node-cards.cts').getCard(cid);
}
async function removeLink(linkId: number | string) {
  const lid=positiveId(linkId,'link id'),pool=require('../../db').notesPool;let cid,boardId;
  await withTransaction(async conn=>{
    const row=await one(conn,`SELECT * FROM ${T.links} WHERE id=?`,[lid]);
    if(!row) throw new KanbanError(404,'Link not found');
    cid=Number(row.card_id);
    const card=await one(conn,`SELECT * FROM ${T.cards} WHERE id=?`,[cid]);
    if(!card) throw new KanbanError(404,'Card not found');
    boardId=Number(card.board_id);await access(conn,boardId,'edit');
    await conn.query(`DELETE FROM ${T.links} WHERE id=?`,[lid]);
    await logChange(conn,boardId,'link_removed',cid,{kind:row.kind});
  });
  publishBoardChange(boardId,'link_removed',cid);
  return require('./kanban-node-cards.cts').getCard(cid);
}

module.exports={setMembers,boardHistory,finishedEarlier,myCards,addLink,removeLink,membersFor};
