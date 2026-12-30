#!/usr/bin/env python3
"""Time the ordered colour passes and dirty rectangle candidates in Chromium."""
import argparse
import json
import os
from pathlib import Path
import shutil

from playwright.sync_api import sync_playwright

from check import fixtures, profile


CASES = {
    'talvisatama': (('wake', 128_000), ('still water', 200_000)),
    'kipinakoski': (('new log', 450_000), ('low embers', 810_000)),
}


def compare(browser, name, frames, repeats):
    page = browser.new_page()
    requests = fixtures(page)
    modes = ['sequential']
    if name == 'kipinakoski':
        modes.extend(['merged', 'rectangles', 'row patches', 'all candidates'])
    modes.extend(['two draws', 'draw pair'])
    opened = page.evaluate("""async ({name,modes})=>{
      const {openHarbour}=await import('./harbour.mjs')
      const entries={}
      for (const mode of modes) {
        const colors=mode==='merged'||mode==='all candidates'?'merged':'sequential'
        const damage=mode==='rectangles'||mode==='all candidates'
        const patchRows=mode==='row patches'||mode==='all candidates'
        const t=performance.now()
        const room=await openHarbour(name,{colors,damage,patchRows})
        const openMs=performance.now()-t
        const paired=mode==='two draws'||mode==='draw pair'
        const outputs=Array.from({length:paired?2:1},(_,i)=>{
          const canvas=document.createElement('canvas')
          canvas.width=room.width
          canvas.height=room.height
          const context=canvas.getContext('2d',{alpha:false})
          const pixels=room.draw(0,room.branches[i])
          const image=new ImageData(paired?pixels.slice():pixels,room.width,room.height)
          context.putImageData(image,0,0)
          return {context,image}
        })
        entries[mode]={room,outputs,openMs}
      }
      window.rig=entries
      return Object.fromEntries(Object.entries(entries).map(([name,{room,outputs,openMs}])=>{
        const {dirtyRects,width,height}=room
        return [name,{openMs,rectangles:outputs.length*(dirtyRects?.length??1),
                      submittedPixels:outputs.length*(dirtyRects?.reduce((n,r)=>n+r.width*r.height,0)??width*height)}]
      }))
    }""", dict(name=name, modes=modes))
    expected = ['', 'harbour.mjs'] + [f'packs/{name}.harbour.gz'] * len(modes)
    assert requests == expected, requests
    page.context.set_offline(True)
    results = {}
    for label, base in CASES[name]:
        series = page.evaluate("""({modes,base,frames,repeats})=>{
          const stats=Object.fromEntries(modes.map(mode=>[mode,{draw:[],write:[],total:[]}]))
          function measure(mode,i,record){
            const {room,outputs}=window.rig[mode]
            const ms=base+Math.ceil(i*1000/24)
            const t=performance.now()
            if (mode==='draw pair') room.drawPair(ms,outputs[0].image.data,outputs[1].image.data)
            else if (mode==='two draws')
              outputs.forEach(({image},branch)=>image.data.set(room.draw(ms,room.branches[branch])))
            else if (room.draw(ms)!==outputs[0].image.data) throw Error('ImageData stopped sharing the frame buffer')
            const rendered=performance.now()
            for (const {context,image} of outputs) {
              if (room.dirtyRects) {
                for (const {x,y,width,height} of room.dirtyRects)
                  context.putImageData(image,0,0,x,y,width,height)
              } else context.putImageData(image,0,0)
            }
            const written=performance.now()
            if (record) {
              stats[mode].draw.push(rendered-t)
              stats[mode].write.push(written-rendered)
              stats[mode].total.push(written-t)
            }
          }
          for (let r=0; r<repeats; r++) {
            const order=modes.slice(r%modes.length).concat(modes.slice(0,r%modes.length))
            for (const mode of order) {
              for (let i=0;i<30;i++) measure(mode,i,false)
              for (let i=0;i<frames;i++) measure(mode,i,true)
            }
          }
          return stats
        }""", dict(modes=modes, base=base, frames=frames, repeats=repeats))
        results[label] = {mode: {key: profile(times) for key, times in measured.items()}
                          for mode, measured in series.items()}
    assert requests == expected, requests
    page.close()
    return dict(painting=name, modes=opened, cases=results)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chrome', default=os.environ.get('TEST_CHROME') or shutil.which('chromium'))
    parser.add_argument('--frames', type=int, default=128)
    parser.add_argument('--repeats', type=int, default=4)
    parser.add_argument('--only', choices=CASES)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if not 1 <= args.frames <= 576 or not 1 <= args.repeats <= 8:
        parser.error('Use 1–576 frames and 1–8 repetitions')
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(executable_path=args.chrome)
        result = dict(chromium=browser.version, frames=args.frames, repeats=args.repeats,
                      results=[compare(browser, name, args.frames, args.repeats)
                               for name in ([args.only] if args.only else CASES)])
    output = json.dumps(result, indent=2)+'\n'
    if args.output:
        args.output.write_text(output)
    print(output, end='')


if __name__ == '__main__':
    main()
