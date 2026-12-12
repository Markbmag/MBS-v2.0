'use strict';

const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {USER,KanbanError,positiveId,withTransaction,publishBoardChange,FILE_ROOT}=require('./kanban-node.cts');
const {query,one,access,logChange,T}=require('./kanban-node-store.cts');
const {getCard}=require('./kanban-node-cards.cts');

const CONFIGURED_UPLOAD_MB=Number(process.env.NCODE_KANBAN_MAX_UPLOAD_MB);
const MAX_UPLOAD=(Number.isFinite(CONFIGURED_UPLOAD_MB)?Math.max(1,CONFIGURED_UPLOAD_MB):15)*1024*1024;
const MAX_THUMB=2*1024*1024;
const TYPES={
  '.jpg':['image/jpeg','jpeg'],'.jpeg':['image/jpeg','jpeg'],'.png':['image/png','png'],
  '.gif':['image/gif','gif'],'.webp':['image/webp','webp'],'.heic':['image/heic','heif'],'.heif':['image/heif','heif'],
  '.pdf':['application/pdf','pdf'],'.doc':['application/msword','ole'],'.xls':['application/vnd.ms-excel','ole'],
  '.ppt':['application/vnd.ms-powerpoint','ole'],
  '.docx':['application/vnd.openxmlformats-officedocument.wordprocessingml.document','zip'],
  '.xlsx':['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','zip'],
  '.pptx':['application/vnd.openxmlformats-officedocument.presentationml.presentation','zip'],
  '.odt':['application/vnd.oasis.opendocument.text','zip'],'.ods':['application/vnd.oasis.opendocument.spreadsheet','zip'],
  '.odp':['application/vnd.oasis.opendocument.presentation','zip'],
  '.txt':['text/plain','text'],'.log':['text/plain','text'],'.md':['text/markdown','text'],'.csv':['text/csv','text'],
};
const INLINE=new Set(['image/jpeg','image/png','image/gif','image/webp']);
const HEIF=new Set(['heic','heix','hevc','hevx','heim','heis','mif1','msf1','avif']);
function extension(name:string){return path.extname(name).toLowerCase();}
function cleanFilename(raw){
  let name=String(raw||'').normalize('NFC').replaceAll('\\','/').split('/').pop();
  name=[...name].filter(ch=>!/\p{C}/u.test(ch)).join('').trim().replace(/^\.+|\.+$/g,'');
  if(!name)return 'file';
  if(name.length>255){const ext=extension(name).slice(0,16);name=name.slice(0,255-ext.length)+ext;}
  return name;
}
function matches(kind:string,head:Buffer,sample:Buffer){
  if(kind==='jpeg')return head.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff]));
  if(kind==='png')return head.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
  if(kind==='gif')return ['GIF87a','GIF89a'].includes(head.subarray(0,6).toString('ascii'));
  if(kind==='webp')return head.subarray(0,4).toString('ascii')==='RIFF'&&head.subarray(8,12).toString('ascii')==='WEBP';
  if(kind==='heif')return head.subarray(4,8).toString('ascii')==='ftyp'&&HEIF.has(head.subarray(8,12).toString('ascii'));
  if(kind==='pdf')return head.subarray(0,5).toString('ascii')==='%PDF-';
  if(kind==='ole')return head.subarray(0,8).equals(Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]));
  if(kind==='zip')return head.subarray(0,4).equals(Buffer.from([0x50,0x4b,0x03,0x04]));
  if(kind==='text')return !sample.includes(0);
  return false;
}
function randomName(ext){return crypto.randomBytes(16).toString('hex')+ext;}
function safeStored(name){return typeof name==='string'&&/^[0-9a-f]{32}(\.[a-z0-9]{1,5})?$/.test(name);}
function boardDir(boardId: number | string){return path.join(FILE_ROOT,String(Number(boardId)));}
async function ensureDir(boardId: number | string){await fs.mkdir(boardDir(boardId),{recursive:true});}
async function saveTemp(boardId: number | string,buffer){
  await ensureDir(boardId);
  const tmp=path.join(boardDir(boardId),`.upload-${crypto.randomBytes(8).toString('hex')}.part`);
  await fs.writeFile(tmp,buffer,{flag:'wx'});
  return tmp;
}
async function removeStored(boardId: number | string,names){
  for(const name of names){
    if(!safeStored(name))continue;
    try{await fs.unlink(path.join(boardDir(boardId),name));}
    catch(e){if(e.code!=='ENOENT')console.warn('[Kanban] Could not remove attachment file:',e.message);}
  }
}
async function checkAttachmentAccess(conn,attachmentId: number | string,need='read'){
  const row=await one(conn,`SELECT * FROM ${T.attachments} WHERE id=?`,[attachmentId]);
  if(!row)throw new KanbanError(404,'Attachment not found');
  const card=await one(conn,`SELECT * FROM ${T.cards} WHERE id=?`,[row.card_id]);
  if(!card)throw new KanbanError(404,'Attachment not found');
  let board;
  try{board=await access(conn,Number(card.board_id),need);}catch(e){if(e.status===404)throw new KanbanError(404,'Attachment not found');throw e;}
  return {row,card,...board};
}
async function checkCardEdit(cardId: number | string){
  const pool=require('../../db').notesPool,cid=positiveId(cardId,'card id');
  const card=await one(pool,`SELECT * FROM ${T.cards} WHERE id=?`,[cid]);
  if(!card)throw new KanbanError(404,'Card not found');
  await access(pool,Number(card.board_id),'edit');
  return Number(card.board_id);
}
async function uploadAttachment(cardId: number | string,rawName:string,buffer:Buffer){
  const cid=positiveId(cardId,'card id');
  if(!rawName||!String(rawName).trim())throw new KanbanError(400,"Give the file's name (filename)");
  const name=cleanFilename(rawName),ext=extension(name),known=TYPES[ext];
  if(!known)throw new KanbanError(400,`Files of this type cannot be attached (${ext||name}). Allowed: images, PDF, office documents and text files`);
  if(!Buffer.isBuffer(buffer)||buffer.length===0)throw new KanbanError(400,'The file is empty');
  if(buffer.length>MAX_UPLOAD)throw new KanbanError(413,'The file is larger than 15 MB');
  const [mime,kind]=known,head=buffer.subarray(0,64),sample=buffer.subarray(0,8192);
  if(!matches(kind,head,sample))throw new KanbanError(400,`The file's content does not match its type (${ext})`);
  const bid=await checkCardEdit(cid),stored=randomName(ext),tmp=await saveTemp(bid,buffer);
  try{await fs.rename(tmp,path.join(boardDir(bid),stored));}finally{try{await fs.unlink(tmp);}catch(_){}}
  const pool=require('../../db').notesPool;let attachmentId;
  try{
    await withTransaction(async conn=>{
      const card=await one(conn,`SELECT * FROM ${T.cards} WHERE id=?`,[cid]);
      if(!card||Number(card.board_id)!==bid)throw new KanbanError(404,'Card not found');
      await access(conn,bid,'edit');
      const [result]=await conn.query(
        `INSERT INTO ${T.attachments} (card_id,filename,content_type,size,file,uploaded_by,created_at) VALUES (?,?,?,?,?,?,?)`,
        [cid,name,mime,buffer.length,stored,USER.id,Date.now()/1000]);
      attachmentId=Number(result.insertId);
      await logChange(conn,bid,'attachment_added',cid,{attachment_id:attachmentId,filename:name});
    });
  }catch(error){await removeStored(bid,[stored]);throw error;}
  publishBoardChange(bid,'attachment_added',cid);
  const row=await one(pool,`SELECT * FROM ${T.attachments} WHERE id=?`,[attachmentId]);
  return {id:attachmentId,card_id:cid,filename:name,content_type:mime,size:buffer.length,
    is_image:mime.startsWith('image/'),inline:INLINE.has(mime),url:`/api/kanban/attachments/${attachmentId}`,
    thumb_url:null,uploaded_by:USER.username,created_at:Number(row.created_at),card:await getCard(cid)};
}
async function uploadThumb(attachmentId: number | string,buffer:Buffer){
  const aid=positiveId(attachmentId,'attachment id');
  if(!Buffer.isBuffer(buffer)||buffer.length===0)throw new KanbanError(400,'The preview must be a JPEG, PNG or WebP image');
  if(buffer.length>MAX_THUMB)throw new KanbanError(413,'The preview is too large');
  const head=buffer.subarray(0,64);
  let ext=null,mime=null;
  if(matches('jpeg',head,Buffer.alloc(0))){ext='.jpg';mime='image/jpeg';}
  else if(matches('png',head,Buffer.alloc(0))){ext='.png';mime='image/png';}
  else if(matches('webp',head,Buffer.alloc(0))){ext='.webp';mime='image/webp';}
  if(!ext)throw new KanbanError(400,'The preview must be a JPEG, PNG or WebP image');
  const pool=require('../../db').notesPool;
  const {row,card}=await checkAttachmentAccess(pool,aid,'edit');
  if(!String(row.content_type).startsWith('image/'))throw new KanbanError(400,'Only images have a preview');
  const bid=Number(card.board_id),stored=randomName(ext),tmp=await saveTemp(bid,buffer);
  try{await fs.rename(tmp,path.join(boardDir(bid),stored));}finally{try{await fs.unlink(tmp);}catch(_){}}
  let oldThumb=null;
  try{
    await withTransaction(async conn=>{
      const current=await checkAttachmentAccess(conn,aid,'edit');
      oldThumb=current.row.thumb;
      await conn.query(`UPDATE ${T.attachments} SET thumb=? WHERE id=?`,[stored,aid]);
    });
  }catch(error){await removeStored(bid,[stored]);throw error;}
  if(oldThumb)await removeStored(bid,[oldThumb]);
  publishBoardChange(bid,'attachment_preview',Number(row.card_id));
  return {id:aid,card_id:Number(row.card_id),filename:row.filename,content_type:row.content_type,size:Number(row.size),
    is_image:true,inline:INLINE.has(row.content_type),url:`/api/kanban/attachments/${aid}`,
    thumb_url:`/api/kanban/attachments/${aid}/thumb`,uploaded_by:USER.username,created_at:Number(row.created_at)};
}
async function attachmentFile(attachmentId: number | string,thumb=false){
  const aid=positiveId(attachmentId,'attachment id'),pool=require('../../db').notesPool;
  const {row,card}=await checkAttachmentAccess(pool,aid,'read');
  const stored=thumb?row.thumb:row.file;
  if(thumb&&!stored)throw new KanbanError(404,'This attachment has no preview');
  if(!safeStored(stored))throw new KanbanError(404,'The file is missing on the server');
  const filePath=path.join(boardDir(card.board_id),stored);
  try{await fs.access(filePath);}catch(_){throw new KanbanError(404,'The file is missing on the server');}
  const ext=thumb?path.extname(stored).toLowerCase():'';
  const media=thumb?({'.png':'image/png','.webp':'image/webp'}[ext]||'image/jpeg'):row.content_type;
  return {filePath,filename:thumb?`${path.parse(row.filename).name||'preview'}-preview${ext}`:row.filename,
    mediaType:media,inline:thumb||INLINE.has(row.content_type)};
}
async function deleteAttachment(attachmentId: number | string){
  const aid=positiveId(attachmentId,'attachment id'),pool=require('../../db').notesPool;
  let boardId,cardId,stored=[];
  await withTransaction(async conn=>{
    const {row,card}=await checkAttachmentAccess(conn,aid,'edit');
    boardId=Number(card.board_id);cardId=Number(card.id);stored=[row.file,row.thumb];
    await conn.query(`DELETE FROM ${T.attachments} WHERE id=?`,[aid]);
    await logChange(conn,boardId,'attachment_deleted',cardId,{filename:row.filename});
  });
  await removeStored(boardId,stored);
  publishBoardChange(boardId,'attachment_deleted',cardId);
  return getCard(cardId);
}
module.exports={MAX_UPLOAD,MAX_THUMB,TYPES,INLINE,cleanFilename,matches,checkCardEdit,uploadAttachment,uploadThumb,attachmentFile,deleteAttachment};
