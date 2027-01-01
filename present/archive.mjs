// A handful of fixed, ASCII filenames, compressed using the browser's own deflater.
// No third-party archive code in the authoring path.
export async function archive(files){
  const utf8=new TextEncoder();
  const records=[],directory=[];
  let offset=0,size=0;
  function header(bytes,fields){
    const block=new Uint8Array(bytes),view=new DataView(block.buffer);
    for(const [at,value,width=2] of fields)
      if(width===4)view.setUint32(at,value,true);
      else view.setUint16(at,value,true);
    return block;
  }
  for(const [filename,source] of Object.entries(files)){
    if(!/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,80}$/.test(filename))throw Error('Invalid archive filename');
    const name=utf8.encode(filename),raw=source instanceof Uint8Array?source:utf8.encode(source);
    let payload=raw,method=0,crc=-1;
    for(const byte of raw){
      crc^=byte;
      for(let j=0;j<8;j++)crc=(crc>>>1)^(crc&1?0xedb88320:0);
    }
    try{
      const stream=new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      payload=new Uint8Array(await new Response(stream).arrayBuffer());
      method=8;
    }catch{/* Stored entries also work in older browsers. */}
    const common=[[4,20],[8,method],[12,33],[14,~crc,4],[18,payload.length,4],[22,raw.length,4],[26,name.length]];
    records.push(header(30,[[0,0x04034b50,4],...common]),name,payload);
    directory.push(header(46,[[0,0x02014b50,4],[4,20],...common.map(([i,v,w])=>[i+2,v,w]),[42,offset,4]]),name);
    offset+=30+name.length+payload.length;
    size+=46+name.length;
  }
  const count=directory.length/2;
  const end=header(22,[[0,0x06054b50,4],[8,count],[10,count],[12,size,4],[16,offset,4]]);
  return new Blob([...records,...directory,end],{type:'application/zip'});
}
