"""Offline compilation and guarded wasm tests. Run from this directory."""
from pathlib import Path
import shutil
import subprocess
import sys
import time
from task import scaffold

root=Path.cwd()
work=root/'.build'
work.mkdir(exist_ok=True)
(work/'src').mkdir(exist_ok=True)
shutil.copyfile('../../engine/package.blood',work/'package.blood')
commands={
    'blood':'blood build grain --target wasm32 --release --emit cdylib --opt z -o blood.wasm',
    'rust':'rustc --target wasm32-unknown-unknown -C linker=wasm-ld -C opt-level=z -C panic=abort -C strip=symbols --crate-type cdylib grain.rs -o rust.wasm'
}

def unpack(lang,body):
    first,_,rest=body.partition('\n')
    if first in ('```','```'+lang) and rest.rstrip().endswith('\n```'):
        return rest.rstrip()[:-3]
    return body

def run(name,edit=None,body=None):
    lang,task=name.split('-')[:2]
    header=scaffold(lang)[0]
    if body is None:
        body=Path('bodies',name+'.txt').read_text()
    body=unpack(lang,body)
    source=work/('src/grain.blood' if lang=='blood' else 'grain.rs')
    if edit is not None:
        # Distinct syntax even in a content-addressed compiler cache.
        n=str(edit)+('u64' if lang=='blood' else 'usize')
        assert 'keys[i]' in body
        body=body.replace('keys[i]',f'keys[(i + {n}) - {n}]',1)
    source.write_text(header+body+'}\n')
    output=work/(lang+'.wasm')
    output.unlink(missing_ok=True)
    start=time.perf_counter()
    build=subprocess.run(commands[lang].split(),cwd=work,capture_output=True,text=True,timeout=30)
    elapsed=round((time.perf_counter()-start)*1000,2)
    if build.returncode:
        return elapsed,False,build.stdout+build.stderr
    check=subprocess.run(['node','check.cjs',task,output],capture_output=True,text=True,timeout=5)
    return elapsed,not check.returncode,check.stdout+check.stderr

if __name__=='__main__':
    for name in sys.argv[1:] or sorted(p.stem for p in Path('bodies').glob('*.txt')):
        elapsed,ok,result=run(name)
        print(name,elapsed,ok,result)
        expected=name not in ('blood-wrap','blood-wrap-2','blood-validate')
        if ok!=expected:
            raise SystemExit('Result differs from recorded trial for '+name)
