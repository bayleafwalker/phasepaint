"""Generate repair prompt on stdout. No network access."""
from pathlib import Path
import sys
from task import prompt
from replay import run
name=sys.argv[1]
lang,task=name.split('-')[:2]
_,ok,diagnostic=run(name)
assert not ok
print(prompt(lang,task),end='')
print('Your previous answer failed. Submit a corrected body only.')
print(Path('bodies',name+'.txt').read_text())
print('Diagnostic')
print(diagnostic.replace(str(Path.cwd()),'.').strip())
