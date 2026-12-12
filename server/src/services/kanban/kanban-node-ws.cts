'use strict';

const {WebSocket}=require('ws');
const {events,positiveId}=require('./kanban-node.cts');
const {access}=require('./kanban-node-store.cts');

function handleKanbanWebSocket(_req,ws){
  let boardId=null,listener=null,ping=null,closed=false;
  const cleanup=()=>{
    if(closed)return;closed=true;
    if(ping)clearInterval(ping);
    if(boardId!=null&&listener)events.off(`board:${boardId}`,listener);
  };
  ws.once('close',cleanup);
  ws.once('error',cleanup);
  const timeout=setTimeout(async()=>{
    if(closed||ws.readyState!==WebSocket.OPEN)return;
    try{
      const pool=require('../../db').notesPool;
      await access(pool,boardId,'read');
      if(closed||ws.readyState!==WebSocket.OPEN)return;
      listener=event=>{
        if(ws.readyState===WebSocket.OPEN&&ws.bufferedAmount<1024*1024){
          try{ws.send(JSON.stringify(event));}catch(_){}
        }
      };
      events.on(`board:${boardId}`,listener);
      ws.send(JSON.stringify({type:'subscribed',board_id:boardId}));
      ping=setInterval(()=>{
        if(ws.readyState===WebSocket.OPEN){try{ws.send(JSON.stringify({type:'ping'}));}catch(_){}}
      },30000);
      ping.unref?.();
    }catch(error){
      if(ws.readyState===WebSocket.OPEN){
        ws.send(JSON.stringify({type:'error',status:error.status===404?'unknown':'unavailable'}));
        ws.close(1008,'Board is not available');
      }
      cleanup();
    }
  },0);
  timeout.unref?.();
  ws.on('message',data=>{
    if(boardId!=null)return;
    try{
      const first=JSON.parse(Buffer.from(data).toString('utf8'));
      if(first&&typeof first==='object'&&first.type==='close')ws.close(1000);
    }catch(_){}
  });
  // The caller supplies the board id in the URL and the shared MBS service key is checked
  // by the HTTP server's upgrade handler before this function is reached.
  try{
    const pathname=new URL(_req.url,'http://localhost').pathname;
    const match=/^\/ncode-api\/ws\/kanban\/(\d+)$/.exec(pathname);
    if(!match)throw new Error('Invalid Kanban WebSocket path');
    boardId=positiveId(match[1],'board id');
  }catch(_){
    clearTimeout(timeout);
    ws.close(1008,'Invalid Kanban WebSocket path');
    cleanup();
  }
}

module.exports={handleKanbanWebSocket};
