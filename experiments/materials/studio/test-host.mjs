import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

// Mirror the studio's position relative to the optional capture modules.
export async function testHost(withRecording=true){
  const companion=new Set(['/host/capture.mjs','/host/signals.mjs','/recording/trace.mjs']);
  const server=createServer(async (req,res)=>{
    try{
      const path=req.url==='/studio/'?'/studio/index.html':req.url;
      if (!/^\/studio\/[a-z-]+\.(?:html|css|mjs)$/.test(path) && !(withRecording && companion.has(path)))
        throw Error('Unsupported path');
      const data=await readFile(new URL('..'+path,import.meta.url));
      res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'text/javascript'});
      res.end(data);
    } catch {res.writeHead(404);res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {server,origin:'http://127.0.0.1:'+server.address().port+'/studio/'};
}
