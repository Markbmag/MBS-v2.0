// Write a standard ZIP32 archive with deflate, CRC32 and a central directory.
const {deflateRawSync}=require('node:zlib');
const table=Uint32Array.from({length:256},(_,i)=>{
  let n=i;for(let bit=0;bit<8;bit++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n;
});
function crc32(data){let crc=-1;for(const byte of data)crc=(crc>>>8)^table[(crc^byte)&255];return (crc^-1)>>>0;}
module.exports=function zip(parts){
  const files=[],index=[];let offset=0;
  for(const [path,xml] of parts){
    const name=Buffer.from(path),raw=Buffer.from(xml),data=deflateRawSync(raw);
    const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);
    local.writeUInt16LE(8,8);local.writeUInt16LE(33,12);local.writeUInt32LE(crc32(raw),14);
    local.writeUInt32LE(data.length,18);local.writeUInt32LE(raw.length,22);local.writeUInt16LE(name.length,26);
    const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);
    local.copy(central,6,4,30);central.writeUInt32LE(offset,42);
    files.push(local,name,data);index.push(central,name);offset+=local.length+name.length+data.length;
  }
  const directory=Buffer.concat(index),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(parts.size,8);end.writeUInt16LE(parts.size,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...files,directory,end]);
};
