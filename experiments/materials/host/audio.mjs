// Configuration is an explicit site-owner decision. No provider arrives from a
// painting, query string or a visitor's saved drawing.
function resource(input, origins) {
  const url = new URL(input);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||
     !origins.includes(url.origin))throw Error('Station URL is outside the publication policy');
  return url.href;
}
export function station(policy) {
  if(policy==null)return null;
  if(!Array.isArray(policy.origins)||policy.origins.length>8||!policy.origins.every(origin=>{
    const url=new URL(origin);
    return url.protocol==='https:'&&url.origin===origin;
  })||!policy.name||typeof policy.name!=='string'||policy.name.length>100)throw Error('Invalid station');
  return {name:policy.name,home:resource(policy.home,policy.origins),
    stream:policy.stream?resource(policy.stream,policy.origins):null};
}
export function installAudio(nodes,policy) {
  const {provider,visit,connect,sound,file,status}=nodes;
  let remote=null, local=null, sequence=0;
  try { remote=station(policy); }
  catch { status.textContent='Station settings rejected. A local file still works.'; }
  const note=remote?.stream?
    'Listen connects directly to '+remote.name+' ('+new URL(remote.stream).hostname+').':
    remote?'Use the station link for '+remote.name+'.':'This edition has no external station.';
  provider.textContent=note+' A file you choose stays on this device.';
  if(remote){
    visit.href=remote.home;visit.hidden=false;
    connect.disabled=!remote.stream;
  }
  function release() {
    sequence++;sound.pause();sound.removeAttribute('src');sound.load();
    if(local)URL.revokeObjectURL(local);
    local=null;sound.hidden=true;connect.textContent='Listen';connect.disabled=!remote?.stream;
  }
  const failed=()=>{
    if(!sound.hasAttribute('src'))return;
    status.textContent='Audio unavailable. The picture keeps its own time.';
    release();
  };
  sound.addEventListener('error',()=>{if(sound.error)failed();});
  file.addEventListener('change',()=>{
    release();
    const item=file.files[0];
    if(item){
      local=URL.createObjectURL(item);
      status.textContent='Local audio selected. Press Listen.';
      connect.disabled=false;
    }else{
      status.textContent='Silent';connect.disabled=!remote?.stream;
    }
  });
  connect.addEventListener('click',async()=>{
    if(sound.hasAttribute('src')){
      release();file.value='';status.textContent='Disconnected';
      connect.disabled=!remote?.stream;connect.textContent='Listen';return;
    }
    const source=local||remote?.stream;
    if(!source)return;
    const generation=++sequence;
    status.textContent='Connecting…';sound.src=source;sound.hidden=false;
    connect.textContent='Disconnect';
    try {
      await sound.play();
      if(sequence===generation)status.textContent=local?'Playing a local file':remote.name;
    } catch { if(sequence===generation)failed(); }
  });
  sound.addEventListener('emptied',()=>{
    if(sound.hasAttribute('src'))return;
    connect.disabled=!remote?.stream&&!local;connect.textContent='Listen';
  });
  window.addEventListener('pagehide',release);
}
