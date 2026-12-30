// A synchronous probe shared by the Firefox and WebKit automation drivers.
export function checkArticle(){
  const el=q=>document.querySelector(q);
  const pin=(name,t)=>el('#'+name+' [data-at="'+t+'"]').click();
  pin('mole',17014);
  pin('lock',15100);
  pin('post',6888);
  const result=()=>el('#post [data-id=retry-result]').getAttribute('opacity');
  const before=result();
  pin('post',6889);
  return [document.querySelectorAll('.plate svg').length,
    el('#mole .value').textContent,el('#lock .value').textContent,
    before,result(),performance.getEntriesByType('resource').length];
}
export const readings=[3,'Passing light','4.0 m rise','0','1',0];
