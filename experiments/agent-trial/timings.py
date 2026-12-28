"""One warmup per language and task, then paired, interleaved edits."""
import csv
from statistics import median
import sys
from replay import run
from task import tasks

rows=[]
out=csv.writer(sys.stdout,lineterminator='\n')
out.writerow(['task','edit','blood_ms','rust_ms'])
for edit in range(8):
    for i,task in enumerate(tasks):
        ms={}
        for lang in (['blood','rust'] if (edit+i)%2==0 else ['rust','blood']):
            name=lang+'-'+task
            name+={'blood-validate':'-2','blood-wrap':'-3'}.get(name,'')
            elapsed,ok,result=run(name,edit)
            if not ok:
                raise RuntimeError(result)
            ms[lang]=elapsed
        if edit:
            row=[task,edit,ms['blood'],ms['rust']]
            rows.append(row)
            out.writerow(row)
            sys.stdout.flush()
for task in [*tasks,'overall']:
    print(task,*(median(r[i] for r in rows if r[0]==task or task=='overall') for i in [2,3]),file=sys.stderr)
