'use strict';
require('tsx/cjs');

const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const mysql=require('mysql2/promise');

const pool=mysql.createPool({
  host:process.env.NOTES_HOST,
  port:Number(process.env.NOTES_PORT||3306),
  user:process.env.NOTES_USER,
  password:process.env.NOTES_PASSWORD,
  database:process.env.NOTES_NAME,
  waitForConnections:true,
  connectionLimit:3,
  dateStrings:true,
});

// Inject only the existing NOTES pool. This keeps the integration test independent
// from server startup and other MBS database pools.
const dbPath=require.resolve('../src/db');
require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{notesPool:pool}};

const kanban=require('../src/services/kanban/kanban-node.cts');
const store=require('../src/services/kanban/kanban-node-store.cts');
const cards=require('../src/services/kanban/kanban-node-cards.cts');
const files=require('../src/services/kanban/kanban-node-attachments.cts');
const extras=require('../src/services/kanban/kanban-node-extras.cts');

test('Node Kanban persists boards, cards, recurrence, checklist, comments and files in NOTES',async()=>{
  await kanban.assertSchema(true);
  let boardId=null,cardId=null,attachmentId=null,collectionId=null,dashboardId=null;
  try{
    const board=await store.createBoard({name:`Node Kanban integration ${Date.now()}`,template:'basic'},'en');
    boardId=board.id;
    assert.equal(board.owner,'MBS');

    const detail=await store.getBoard(boardId);
    assert.equal(detail.columns.length,3);
    assert.equal(detail.people[0].username,'MBS');
    const todo=detail.columns.find(c=>!c.is_done);
    const done=detail.columns.find(c=>c.is_done);
    const renamed=await store.updateColumn(todo.id,{name:'Node work'});
    assert.equal(renamed.name,'Node work');
    const temporary=await store.createColumn(boardId,{name:'Temporary'});
    assert.equal((await store.deleteColumn(temporary.id)).deleted,temporary.id);
    const label=await store.createLabel(boardId,{name:'Node test',color:'#336699'});
    const changedLabel=await store.updateLabel(label.id,{name:'Node label'});
    assert.equal(changedLabel.name,'Node label');
    const memberResult=await extras.setMembers(boardId,[{user:1,role:'owner'}]);
    assert.equal(memberResult.members[0].name,'MBS');
    assert.ok(todo&&done);

    const card=await cards.createCard(boardId,{
      column_id:todo.id,title:'Persist from Node',description:'NOTES integration',
      priority:'high',repeat:'weekly',assignees:[1],labels:[label.id],
    });
    cardId=card.id;
    assert.equal(card.repeat,'weekly');
    const updatedCard=await cards.updateCard(cardId,{title:'Persist from Node updated',priority:'urgent',description:'Updated NOTES integration'});
    assert.equal(updatedCard.priority,'urgent');
    assert.equal(updatedCard.title,'Persist from Node updated');
    assert.deepEqual(card.assignees,[1]);
    assert.deepEqual(card.labels,[label.id]);
    const now=Date.now()/1000;
    const [collection]=await pool.query(
      'INSERT INTO mbs_collections (name,description,parent_id,owner_id,personal_owner_id,archived,created_at,updated_at) VALUES (?,?,?,?,?,0,?,?)',
      ['Node Kanban links',null,null,1,null,now,now]);
    collectionId=Number(collection.insertId);
    const [dashboard]=await pool.query(
      'INSERT INTO mbs_dashboards (name,description,collection_id,owner_id,archived,filters,tabs,settings,created_at,updated_at,updated_by) VALUES (?,?,?,?,0,?,?,?,?,?,?)',
      ['Node dashboard',null,collectionId,1,'[]','[]','{}',now,now,'MBS']);
    dashboardId=Number(dashboard.insertId);
    const linked=await extras.addLink(cardId,'dashboard',dashboardId);
    assert.equal(linked.links[0].name,'Node dashboard');
    const linkId=linked.links[0].id;
    const unlinked=await extras.removeLink(linkId);
    assert.equal(unlinked.links.length,0);
    const mine=await extras.myCards(7);
    assert.ok(mine.cards.some(item=>item.id===cardId));
    const history=await extras.boardHistory(boardId,50);
    assert.ok(history.history.some(item=>item.action==='card_created'));

    const withStep=await cards.addChecklist(cardId,'Check persisted checklist');
    assert.equal(withStep.checklist_items.length,1);
    const stepUpdate=await cards.updateChecklist(withStep.checklist_items[0].id,{text:'Updated checklist',done:true,position:2048});
    assert.equal(stepUpdate.checklist_items[0].done,true);
    const withComment=await cards.addComment(cardId,'Node comment');
    assert.equal(withComment.comments_list.length,1);
    const commentUpdate=await cards.editComment(withComment.comments_list[0].id,'Node comment edited');
    assert.equal(commentUpdate.comments_list[0].body,'Node comment edited');

    const attachment=await files.uploadAttachment(cardId,'proof.jpg',Buffer.from([0xff,0xd8,0xff,0x00]));
    attachmentId=attachment.id;
    assert.equal(attachment.filename,'proof.jpg');
    await files.uploadThumb(attachmentId,Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
    const savedFile=await files.attachmentFile(attachmentId,true);
    assert.equal(path.basename(savedFile.filePath).endsWith('.png'),true);

    const moved=await cards.moveCard(cardId,{column_id:done.id});
    assert.ok(moved.next&&moved.next.id);
    await pool.query('UPDATE mbs_kanban_cards SET completed_at=? WHERE id=?',[Date.now()/1000-30*86400,cardId]);
    const finished=await extras.finishedEarlier(boardId,'Persist',50,0);
    assert.ok(finished.cards.some(item=>item.id===cardId));
    const boardAfterRetention=await store.getBoard(boardId);
    assert.equal(boardAfterRetention.board.finished_earlier,1);
    assert.equal(moved.repeat,null);
    assert.equal(moved.comments_list.length,1);
    assert.equal(moved.attachments_list.length,1);

    await cards.updateCard(cardId,{archived:true});
    await cards.deleteCard(cardId);
    cardId=null;
    assert.equal((await store.deleteLabel(label.id)).deleted,label.id);

    await store.updateBoard(boardId,{done_keep_days:7,archived:true});
    await store.deleteBoard(boardId);
    boardId=null;
  }finally{
    if(boardId!=null){
      try{
        const exists=await pool.query('SELECT id FROM mbs_kanban_boards WHERE id=?',[boardId]);
        if(exists[0].length){
          await store.updateBoard(boardId,{archived:true});
          await store.deleteBoard(boardId);
        }
      }catch(error){console.error('Node Kanban integration cleanup failed:',error);}
    }
    if(dashboardId!=null){try{await pool.query('DELETE FROM mbs_dashboards WHERE id=?',[dashboardId]);}catch(error){console.error('Dashboard cleanup failed:',error);}}
    if(collectionId!=null){try{await pool.query('DELETE FROM mbs_collections WHERE id=?',[collectionId]);}catch(error){console.error('Collection cleanup failed:',error);}}
    await pool.end();
  }
});
