"""Offline helpers for single-function kernels in this directory."""
import argparse
from pathlib import Path
import re
import subprocess
import sys
from task import prompt, scaffold, tasks

cards={
    'blood': """Blood slice and word examples
Inside for i in 0..keys.len(), i and keys.len() are already u64. Use keys[i] directly. Only convert a u32 value at an index or length boundary. Blood has no as cast.
let slot = offsets[i].to_u64()
if slot >= pixels.len() { return }
For a u32 bit mask use a typed hex literal. ! is logical negation. Clear the low byte of a u32 with
let upper = keys[i] & 0xffffff00u32
Keep intermediate values in u32 range, including for large step.""",
    'rust': """Rust slice and word examples
Inside for i in 0..keys.len(), i and keys.len() are already usize. Use keys[i] directly. Only convert a u32 value at an index or length boundary. Rust supports as casts.
let slot = offsets[i] as usize;
if slot >= pixels.len() { return; }
For a u32 bit mask use a typed hex literal. ! supports integer complement. Clear the low byte of a u32 with
let upper = keys[i] & 0xffffff00u32;
Keep intermediate values in u32 range, including for large step."""
}

def guided(lang,task):
    return prompt(lang,task).replace('\nTask\n','\n'+cards[lang]+'\nTask\n')

def advice(message):
    """Attach a short explanation only to compiler-confirmed failures."""
    location=re.search(r'src/grain\.blood:(\d+):(\d+)',message)
    if not location:
        return ''
    line=int(location[1])-scaffold('blood')[0].count('\n')
    where=f'Body line {line}, column {location[2]}. ' if line>0 else ''
    if 'has no `as` cast' in message:
        return where+'Use offsets[i].to_u64() for a u32 offset. Leave pixels.len() and ramp.len() alone.'
    if 'no method `.to_u64` on `u64`' in message:
        return where+'The loop counter and slice lengths already have type u64. Use keys[i] directly.'
    if 'invalid_operator' in message and 'u32' in message and re.search(r'!(?![=])',message):
        return where+'For integer complement use a typed mask. For example, k & 0xffffff00u32 clears the low byte.'
    return where.rstrip()

def check(body):
    from replay import unpack,work
    header=scaffold('blood')[0]
    (work/'src/grain.blood').write_text(header+unpack('blood',body)+'}\n')
    result=subprocess.run(['blood','check','grain'],cwd=work,capture_output=True,text=True,timeout=30)
    return result.returncode==0,result.stdout+result.stderr

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest='action',required=True)
    prompts=sub.add_parser('prompt',help='print a standalone guided task')
    prompts.add_argument('task',choices=tasks)
    prompts.add_argument('--lang',choices=cards,default='blood')
    quick=sub.add_parser('check',help='typecheck a Blood body without linking')
    full=sub.add_parser('test',help='compile a Blood body and run the guarded Wasm oracle')
    full.add_argument('task',choices=tasks)
    for cmd in (quick,full):
        cmd.add_argument('file',nargs='?',type=Path,help='body file, default stdin')
    args=parser.parse_args()
    if args.action=='prompt':
        print(guided(args.lang,args.task),end='')
        return 0
    body=args.file.read_text() if args.file else sys.stdin.read()
    if args.action=='check':
        ok,report=check(body)
    else:
        from replay import run
        _,ok,report=run('blood-'+args.task,body=body)
    print(report.rstrip())
    if not ok:
        hint=advice(report)
        if hint:
            print(hint,file=sys.stderr)
        return 1
    return 0

if __name__=='__main__':
    sys.exit(main())
