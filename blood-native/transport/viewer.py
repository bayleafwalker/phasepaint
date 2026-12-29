"""Serve one local painting. No filesystem routes, directory listing or remote assets."""
import argparse
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import secrets
from urllib.parse import urlsplit
import zlib

from pages import compile_pages
from revision import digest, read

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def resources(path,step=12,cache_bytes=32<<20):
    if type(cache_bytes) is not int or not 1<=cache_bytes<=32<<20:
        raise ValueError('Expected 1..33554432 cache bytes')
    info,groups = compile_pages(read(path),step)
    token=secrets.token_urlsafe(24)
    files={}
    for source in [HERE/name for name in ['viewer.css','viewer.mjs','present.mjs','pages.mjs','delivery.mjs','revision.mjs']]+[
            ROOT/'studio/current/current.wasm',ROOT/'experiments/living/lifeblood/program.mjs',
            ROOT/'experiments/living/lifeblood/life.wasm']:
        mime = {'.mjs':'text/javascript','.wasm':'application/wasm','.css':'text/css'}[source.suffix]
        files['/'+str(source.relative_to(ROOT))]=(mime,source.read_bytes())
    html=(HERE/'viewer.html').read_text().replace('__PIN__',digest(info).hex()).replace('__TOKEN__',token).replace('__CACHE__',str(cache_bytes))
    files['/']=('text/html',html.encode())
    files['/'+token+'/pages.json']=('application/json',info)
    for i,chunk in enumerate(groups):
        files[f'/{token}/{i}.gz']=('application/octet-stream',chunk)
    return files


class Viewer(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def write_body(self,body):
        self.wfile.write(body)

    def do_GET(self):
        host=f'127.0.0.1:{self.server.server_port}'
        if (self.headers.get('Host')!=host or
            self.headers.get('Sec-Fetch-Site','none') not in ('none','same-origin') or
            self.headers.get('Origin','http://'+host)!='http://'+host):
            self.send_error(403)
            return
        path=urlsplit(self.path).path
        if path not in self.server.files:
            self.send_error(404)
            return
        mime,body=self.server.files[path]
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; "
                         "style-src 'self'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'")
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options','nosniff')
        self.end_headers()
        try:
            self.write_body(body)
        except (BrokenPipeError,ConnectionResetError):
            pass  # Superseded seeks may cancel in-progress group requests.


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pack',type=Path)
    parser.add_argument('--port',type=int,default=0)
    parser.add_argument('--step',type=int,default=12)
    parser.add_argument('--cache-bytes',type=int,default=32<<20,help='Maximum decoded group bytes retained by the reader')
    args=parser.parse_args()
    if not 0<=args.port<=65535:
        parser.error('Invalid local port')
    try:
        files=resources(args.pack,args.step,args.cache_bytes)
        with ThreadingHTTPServer(('127.0.0.1',args.port),Viewer) as server:
            server.files=files
            print(f'http://127.0.0.1:{server.server_port}/',flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (ValueError,zlib.error,OSError) as exc:
        parser.error(str(exc))
