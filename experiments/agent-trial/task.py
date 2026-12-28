"""Generate one prompt or assemble the submitted body in the supplied wrapper."""
from pathlib import Path
import sys

tasks = {
    'wrap': 'For each i, use keys[i] to select a color from ramp. Keep the 16-color bank containing the key and rotate its low four bits forward by step modulo 16. Write the selected word to pixels[offsets[i]]. Every key and offset is valid and ramp contains complete banks.',
    'alpha': 'For each i, blend source ramp[keys[i]] over destination pixels[offsets[i]], writing the result there. Words are opaque 0xFFBBGGRR. For each of R, G, B use integer division (source * step + destination * (255 - step) + 127) / 255. Preserve opaque alpha. Every key and offset is valid and step is 0 through 255.',
    'validate': 'For each i, copy ramp[keys[i]] to pixels[offsets[i]]. If ANY key or offset is out of bounds, leave the ENTIRE pixels slice unchanged. No trap. Ignore step.'
}

def scaffold(lang):
    if lang == 'blood':
        return Path('../../engine/src/grain.blood').read_text().split('    for i')[0], 'Blood', (
            'for i in 0..keys.len() {\n    let k = keys[i]\n    pixels[offsets[i].to_u64()] = ramp[k.to_u64()]\n}', 'u64')
    assert lang == 'rust'
    return Path('../../engine/grain.rs').read_text().split('    for (i')[0]+'''    let keys = from_raw_parts(keys, n);
    let offsets = indices;
    let ramp = palette;
''', 'Rust', (
        'for i in 0..keys.len() {\n    let k = keys[i];\n    pixels[offsets[i] as usize] = ramp[k as usize];\n}', 'usize')

def prompt(lang, task):
    _,name,(example,index)=scaffold(lang)
    return f"""Complete just the body of a {name} function targeting wasm32. Return code only, with no fences, signature, imports or explanation. No allocation, external calls or unsafe operations. Use slices and integer arithmetic.
In scope are mutable pixels and read-only offsets, keys and ramp (all slices of u32), plus step (u32). Slice indices and lengths use {index}. offsets and keys have equal length, possibly zero. Visit i in ascending order including repeated offsets. Only change the specified words.
Example syntax for a simple unchecked-index contract with valid inputs
{example}
Use 15u32 for a typed literal.
Task
{tasks[task]}
"""

if __name__ == '__main__':
    lang,task=sys.argv[1:]
    print(prompt(lang,task),end='')
