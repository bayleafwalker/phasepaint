// Run with the repository served on loopback. An optional URL points to present/.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const base = new URL(process.argv[2] || 'http://127.0.0.1:8792/present/');
const browser = await chromium.launch({executablePath:process.env.CHROME || process.env.TEST_CHROME});
try {
  const context = await browser.newContext({reducedMotion:'reduce', viewport:{width:1250,height:900}});
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  context.on('request', r => requests.push(r.url()));
  const el = selector => page.locator(selector);
  const art = id => el('.art [data-id="' + id + '"]');
  const control = (name, role='button') => page.getByRole(role,{name,exact:true});
  const time = control('Presentation time','slider');
  const position = async () => Number(await time.inputValue());
  const press = key => page.keyboard.press(key);
  async function check(ms, title) {
    assert.equal(await position(),ms);
    assert.equal(await el('.start').getAttribute('aria-label'),
      ms === Number(await time.getAttribute('max')) ? 'Replay (Space)' : 'Play (Space)');
    if (title) {
      assert.equal(await el('.words h1').textContent(), title);
      assert.equal(await el('#chapters [aria-current=step]').getAttribute('title'), title);
      assert.ok((await time.getAttribute('aria-valuetext')).endsWith(' · '+title));
    }
  }
  async function drag(target, axis, from, to) {
    const b = await target.boundingBox();
    const point = f => [b.x+b.width*(axis==='x'?f:0.5), b.y+b.height*(axis==='y'?f:0.5)];
    await page.mouse.move(...point(from));
    await page.mouse.down();
    await page.mouse.move(...point(to), {steps:6});
    await page.mouse.up();
  }
  const bob = () => art('sisu').getAttribute('transform');
  const gauge = () => art('gauge').textContent();
  const level = () => art('gauge').evaluate(g=>g.transform.baseVal.getItem(0).matrix.f);
  const valve = id => art(id+'-valve').evaluate(g=>g.lastElementChild.transform.baseVal.getItem(1).angle);

  // Reduced motion holds both clocks even when switching examples.
  await page.goto(base.href);
  await check(0,'How a canal lock works');
  assert.equal(await el('.air').getAttribute('aria-pressed'),'false');
  await el('#choose').click();
  await page.getByRole('button',{name:/last chance for letter/}).click();
  await el('#panel').waitFor({state:'hidden'});
  await check(0,'Which queue wins?');
  assert.equal(await el('.air').getAttribute('aria-pressed'),'false');

  // A shared instant restores both clocks and the label preference on reload.
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(new URL('?show=lock&at=12250&air=1350&labels=0',base).href);
  for (const reload of [false,true]) {
    if (reload) await page.reload();
    await check(12250,'Let gravity lift the boat');
    assert.equal(await bob(),'translate(0 -2)');
    assert.equal(await level(),338);
    assert.equal(await art('gauge').isVisible(),false);
    assert.equal(await el('.air').getAttribute('aria-pressed'),'false');
  }
  await context.setOffline(true);
  const lockRequests=requests.length;
  await press('l');
  assert.ok(await art('gauge').isVisible());
  assert.equal(await gauge(),'2 m');
  await press('a');
  await page.waitForFunction(()=>document.querySelector('[data-id=sisu]').getAttribute('transform')!=='translate(0 -2)');
  await press('a');
  await check(12250);
  const held = await bob();
  await press('ArrowRight');
  await check(16100,'Match the upper canal');
  await press('PageUp');
  await press(',');
  await check(8499,'Close the lower gate');
  await press('.');
  await check(8500,'Let gravity lift the boat');
  assert.equal(await bob(),held);
  await press('n');
  assert.match(await el('.sheet p').textContent(),/fill valve/i);
  await press('Escape');
  assert.ok(await el('.sheet').isHidden());

  const explore=el('.explore[aria-pressed]');
  assert.ok(await el('.hint').isHidden());
  await explore.click();
  assert.match(await el('.hint').textContent(),/Drag the water level/);
  assert.equal(await el('[data-inspect] rect').first().evaluate(r=>getComputedStyle(r).strokeOpacity),'1');
  await press('i');
  assert.equal(await explore.getAttribute('aria-pressed'),'false');
  assert.ok(await el('.hint').isHidden());
  await control('Inspect the lower gate').click();
  await check(6750,'Close the lower gate');
  await control('Inspect the upper gate').press('Enter');
  await check(17750,'Match the upper canal');
  await control('See water drain to the lower canal').click();
  await check(30400,'Reset the chamber');
  assert.deepEqual([await valve('drain'),await valve('supply')],[90,0]);
  await control('See water enter the chamber').click();
  await check(12250,'Let gravity lift the boat');
  assert.deepEqual([await valve('drain'),await valve('supply')],[0,90]);

  const water = page.getByRole('slider',{name:/^Drag the water level up or down/});
  await drag(water,'y',0.15,0.75);
  assert.ok(Math.abs(await level()-366)<2,'pointer should follow the eased water level');
  assert.equal(await gauge(),'1 m');
  const quarter = Number(await water.getAttribute('aria-valuenow'));
  assert.ok(Math.abs(quarter-25)<=1);
  await water.press('ArrowUp');
  assert.equal(Number(await water.getAttribute('aria-valuenow')),quarter+5);
  assert.ok(Math.abs(await level()-(394-(quarter+5)*1.12))<0.1);
  await water.press('ArrowDown');
  assert.equal(Number(await water.getAttribute('aria-valuenow')),quarter);
  await drag(water,'y',0.7,-0.15); // Capture continues outside the gauge.
  await check(15100);
  assert.equal(await gauge(),'4 m');
  await water.press('Home');
  await check(9400);
  assert.equal(await gauge(),'0 m');
  await water.press('End');
  await check(15100);
  await el('#chapters button').last().click();
  await check(24900,'Reset the chamber');
  await press('End');
  await check(34000);
  assert.equal(await gauge(),'0 m');
  assert.equal(await art('boat').getAttribute('transform'),'translate(1048 282)');
  assert.equal(requests.length,lockRequests);

  await context.setOffline(false);
  await page.goto(new URL('?show=post&at=6888&air=0',base).href);
  await check(6888,'Too quick for #357');
  await context.setOffline(true);
  const postRequests=requests.length;
  assert.equal(await art('retry-result').getAttribute('opacity'),'0');
  await time.press('ArrowRight');
  await check(6889,'A longer wait pays off');
  assert.equal(await art('retry-result').getAttribute('opacity'),'1');

  const chart = control('Scrub the delivery chart','slider');
  await drag(chart,'x',0.95,0.5);
  assert.ok(Math.abs(await position()-7000)<30);
  assert.equal(await art('lead-count').textContent(),'22');
  for (const [label, times] of [['Retry all',[4200,5150,6889]],['Skip invalid',[4006,4556,5506]]]) {
    for (const [index,t] of times.entries()) {
      const target = control(label+' · attempt '+(index+1));
      if (index===1) await target.press('Space');
      else await target.click();
      await check(t);
      const mark = art((label==='Retry all'?'retry':'skip')+'-attempt-'+(index+1)).locator('g');
      assert.equal(await mark.getAttribute('opacity'),'1');
      await press(',');
      await check(t-1);
      assert.equal(await mark.getAttribute('opacity'),'0');
    }
  }
  // Start one millisecond before the end of the cue. A resumed presentation
  // must advance to the following cue rather than sticking at the boundary.
  await el('.index').click();
  await el('.sheet input').check();
  await el('.sheet li button').nth(3).click();
  await check(6889);
  await press(',');
  await press(',');
  await el('select[aria-label="Playback speed"]').selectOption('2');
  await el('.start').click();
  await el('.start[aria-label^="Play"]').waitFor();
  await check(6888,'Too quick for #357');
  await el('.start').click();
  await el('.start[aria-label^="Play"]').waitFor();
  await check(9999,'A longer wait pays off');
  await press('ArrowRight');
  await check(10000,'Ahead at ten seconds');
  assert.equal(await art('lead-count').textContent(),'37');
  await chart.press('End');
  await press(',');
  await check(13999);
  await el('.start').click();
  await el('.start[aria-label^="Replay"]').waitFor();
  await check(14000,'13 fewer deliveries');
  assert.equal(await art('lead-count').textContent(),'-13');
  for (const [id,n] of [['skip',797],['retry',810]])
    assert.ok((await art(id+'-total').textContent()).includes(String(n)));
  assert.equal(await chart.getAttribute('aria-valuenow'),'100');
  await el('.start').click();
  await page.waitForFunction(()=>Number(document.querySelector('.scrub input').value)>0);
  await page.emulateMedia({reducedMotion:'reduce'});
  await el('.start[aria-label^="Play"]').waitFor();
  assert.ok(await position()<4000);
  assert.equal(await el('.air').getAttribute('aria-pressed'),'false');
  assert.equal(requests.length,postRequests);
  assert.deepEqual(requests.filter(u=>new URL(u).origin!==base.origin),[]);
  assert.deepEqual(errors,[]);
  console.log('Player passed: two shows, pinned clocks, offline controls, six attempts and final totals.');
} finally {
  await browser.close();
}
