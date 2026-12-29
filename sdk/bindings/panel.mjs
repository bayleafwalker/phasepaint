// The supplied URL is never navigated. Only its fragment is examined.
export function moments({capture,convert,apply,upgrade=false}){
  const box=document.createElement('details')
  box.id='moments'
  box.innerHTML=`<summary>Transfer a saved moment</summary>
  <label>Bookmark or link <input type="text" maxlength="18000" autocomplete="off"></label>
  <button type="button" id="current">Use current settings</button>
  <button type="button" id="preview">Preview</button>
  <label id="upgrade"><input type="checkbox"> Enable individual logs at 100% · reflected light may change</label>
  <div aria-live="polite"></div>
  <button id="apply" type="button" disabled>Apply and save named link</button>`
  const find=s=>box.querySelector(s)
  const input=find('input'),logs=find('#upgrade input'),button=find('#apply'),report=find('div')
  find('#upgrade').hidden=!upgrade
  let pending
  function clear(){
    pending=null
    button.disabled=true
    report.textContent=''
  }
  function preview(){
    clear()
    try{
      const text=input.value.trim()
      if(!text.includes('#'))throw RangeError()
      pending=convert(text.slice(text.indexOf('#')),logs.checked)
      const {sample,controls,edition}=pending.saved
      report.textContent='Sample '+sample+' · '+edition+' · '+Object.entries(controls)
        .map(([k,v])=>k+' '+(v??'following')).join(' · ')
      button.disabled=false
    }catch{report.textContent='Cannot read this moment. Check the painting and edition.'}
  }
  input.oninput=clear
  logs.onchange=preview
  find('#preview').onclick=preview
  find('#current').onclick=()=>{input.value=capture();preview()}
  button.onclick=()=>{
    if(!pending)return
    apply(pending)
    clear()
    report.textContent='Saved. Copy the address to reopen this moment.'
  }
  document.querySelector('footer').before(box)
}
