export const safeJson=object=>JSON.stringify(object).replaceAll('<','\\u003c').replaceAll('&','\\u0026')
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const ferry='<svg aria-hidden="true" viewBox="0 0 32 24" fill="currentColor" shape-rendering="crispEdges"><path d="M1 15h30v2h-2v2H5v-2H1zM4 13V8h4V4h6V0h4v4h6v4h4v5h-3v-3h-3v3h-3v-3h-3v3h-3v-3h-3v3H7v-3H6v3z"/><path fill="#79cec7" d="M1 21h7v2H1zm10 0h12v2H11zm15 0h5v2h-5z"/></svg>'
const icon=path=>'<svg width="20" height="20" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>'
const next=icon('M4 12h16m-7-7 7 7-7 7')
const previous=icon('M20 12H4m7-7-7 7 7 7')
const share=icon('M8 11H6a3 3 0 0 0-3 3v4a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-4a3 3 0 0 0-3-3h-2M12 15V3m-4 4 4-4 4 4')
const normal=icon('M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6')
const menu=icon('M5 5h14M5 12h14M5 19h14')
const open=icon('M5 19 19 5m-11 0h11v11')
const both=icon('M9 5v14m6-14v14')
const play=icon('M6 4v16l13-8z')
const close=icon('m6 6 12 12M6 18 18 6')

export function page(book,{wall=false,stylesheet,script,offline=false,still}={}){
  const title=escape(book.slides[0].title),back=wall?'../':'./'
  // A publisher may supply one rendered still for the opening work.
  // Keep the bytes out of the viewer's JSON and out of the project format.
  const showStill=still&&still.work===book.slides[0].work
  if(showStill&&(typeof still.webp!=='string'||still.webp.length>65536||
    !/^[a-zA-Z0-9+/]+={0,2}$/.test(still.webp)||still.webp.length%4))throw Error('Invalid cover')
  const poster=showStill?'src="data:image/webp;base64,'+still.webp+'" alt="'+escape(still.alt)+'"':'alt="" hidden'
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#111831">
<title>${wall?'Phasepaint Player':title+' · Phasepaint Present'}</title>
<meta name="description" content="${wall?'Open a living painting in Phasepaint Player. Hold a clock or replay a recorded scene.':escape(book.description)}">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(ferry.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ').replace('currentColor','#ffda88'))}">
${stylesheet}
</head>
<body${wall?' class="wall"':''}>
<div class="page">
<header>
  <a id="brand" href="${offline?'#'+book.slides[0].id:back}" aria-label="Phasepaint ${wall?'Player':'Present'}, start of the talk">${ferry}Phasepaint<span>${wall?'Player':'Present'}</span></a>
  ${wall?'<a id="return" class="link" href="../">Back to the talk</a>':'<button type="button" class="quiet" id="inside" title="Inside this talk">Inside the talk</button>'}
  <div class="tools">
    <button id="pause" aria-label="Pause all motion" title="Pause all motion (space)">${both}${play}<span>Pause all</span></button>
    ${!book.engine.data?'<button id="share" aria-label="Copy link to this view" title="Copy link to this view">'+share+'<span>Copy link</span></button>':''}
    <button id="full" aria-label="Enter fullscreen" title="Enter fullscreen">${normal}</button>
    ${!wall?'<button id="chapters" aria-label="Show slides" title="Show slides">'+menu+'</button>':''}
  </div>
</header>
<main>
  <figure>
    <div class="mat">
      <img id="poster" ${poster} />
${book.poster?'      <noscript><img alt="'+escape(book.works[0].alt)+'" width="'+book.works[0].width+'" height="'+book.works[0].height+'" src="'+back+book.poster+'"></noscript>':''}
      <canvas hidden role="img"></canvas>
    </div>
    <figcaption>
      <span id="credit">${escape(book.works[0].title)}</span>
${wall?'      <button id="replay">Replay</button><select id="works" aria-label="Choose a painting"></select>':!offline?'      <a id="painting" href="painting/">Open painting '+open+'</a>':''}
    </figcaption>
  </figure>
  ${wall?'':`<section class="story" aria-labelledby="heading">
    <div aria-live="polite" aria-atomic="true">
      <p class="chapter" id="chapter"></p>
      <h1 id="heading" dir="auto">${escape(book.slides[0].title)}</h1>
      <p class="body" id="body" dir="auto">${escape(book.slides[0].body)}</p>
    </div>
    <div id="actions"></div>
  </section>`}
  <p id="fail" role="alert" hidden>The painting couldn’t open. Check the connection or try a browser with WebAssembly and gzip support. <button id="retry">Try again</button></p>
  <div class="transcript">
    <p>Reading view · Enable JavaScript for motion and controls.</p>
    ${book.slides.slice(wall?0:1).map(s=>'<h2 dir="auto">'+escape(s.title)+'</h2><p dir="auto">'+escape(s.body)+'</p>').join('')}
  </div>
</main>
${wall?'':`<nav aria-label="Slide navigation">
  <button id="prev" title="Previous slide (left arrow)" aria-label="Previous slide">${previous}</button>
  <span id="count"></span>
  <div id="route"></div>
  <button id="next" title="Next slide (right arrow)">Next ${next}</button>
</nav>`}
</div>
<output class="toast" id="notice" hidden></output>
<dialog id="panel" aria-labelledby="dialogTitle"><div class="top"><h2 id="dialogTitle"></h2><form method="dialog"><button aria-label="Close">${close}</button></form></div><div id="panelBody"></div></dialog>
<script type="application/json" id="book">${safeJson(book)}</script>
${script}
</body></html>`
}
