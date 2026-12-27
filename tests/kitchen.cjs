// Run with node tests/kitchen.cjs after installing the project's Playwright dependency and Chrome.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const meals = ['Pasta','Tacos','Curry','Stew','Soup','Salad','Roast'].map((name,i)=>({
  date:'2026-12-'+(14+i), day:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i], name,
  people:'4 adults', start_at:'17:30', tea_at:'18:00', ingredients:[], item_ids:[], cost:5, has_recipe:true
}));
const receipt = {version:2,shop:{id:"tesco",name:"Tesco"},week_start:meals[0].date,mode:'basket',status:'basket',
  budget:{food:75,extras:15},totals:{food:42,extras:12,total:54},meals,items:[],cupboard:[],settings:{look:'sage'}};
const tomorrow={date:'2026-12-15',start:'18:00',end:'19:00',fee:3};
const api = {'api/delivery-options':{week:meals[0].date,days:[{date:meals[0].date,full:true},{date:tomorrow.date,best:tomorrow}],fallback:true,suggested:tomorrow},'api/receipt':receipt,'api/settings':receipt.settings,'api/history':{weeks:[],top:[]},
  'api/job':{running:false},'api/recipe':{recipe:{ingredients:[],steps:[{text:'First step',minutes:1},{text:'Second step',minutes:2}]}}};
(async()=>{
 api['api/dinner-ideas']=(await import('../dinner-ideas.mjs')).dinners;
 api['api/wishlist']={week_for:'2026-12-14',requests:[],shortlist:[]};
 api['api/away']={week_for:'2026-12-14',days:meals.map((m,i)=>({date:m.date,people:m.people,mode:i===2?'out':i===3?'takeaway':'cook'}))};
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
  const p=await browser.newPage();
  p.setDefaultTimeout(3000);
  const errors=[], swaps=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.addInitScript(()=>{
    window.SpeechRecognition=class {start(){window.listen=this;}abort(){window.listen=null;}};
    Object.defineProperty(navigator,'wakeLock',{value:{request:async()=>({release(){window.released=true;},addEventListener(){}})}});
  });
  await p.route('**/*',async route=>{
    const k=new URL(route.request().url()).pathname.slice(1);
    if(k==='api/swap-idea'){
      swaps.push(route.request().postDataJSON());
      return route.fulfill({status:202,json:{started:true}});
    }
    if(k==='api/wishlist' && route.request().method()==='POST'){
      const body=route.request().postDataJSON();
      api[k].requests=[{id:'sample',text:body.text}];
    }
    if(k==='kitchen')return route.fulfill({path:'public/kitchen.html',contentType:'text/html'});
    if(k.startsWith('fonts/') && fs.existsSync('public/'+k))return route.fulfill({path:'public/'+k});
    return api[k]?route.fulfill({json:api[k]}):route.fulfill({status:404,body:''});
  });
  for(const [width,height,look] of [[1280,800,'sage'],[1024,600,'dusk'],[800,480,'kitchen'],[390,844,'fresh'],[360,780,'sage']]){
    api["api/wishlist"].requests=[];
    await p.emulateMedia({reducedMotion:width===360?'reduce':'no-preference'});
    await p.setViewportSize({width,height});
    await p.goto('http://localhost/kitchen?date=2026-12-16&time=16:30&look='+look);
    await p.waitForSelector('#weekList li',{state:'attached'});
    await p.waitForSelector('.deliveryPicks:has-text("Try the next day")');
    assert.match(await p.locator('.deliveryPicks:visible').innerText(),/6pm.*7pm.*£3/);
    assert.equal(await p.textContent('#tName'),'Curry');
    assert.equal(await p.evaluate(()=>document.body.scrollWidth),width);
    await p.click((width>760?'#family':'#familyPhone')+' [data-discover]');
    await p.waitForSelector('.dishCard');
    assert.equal(await p.locator('.dishCard').count(),120);
    assert.equal(await p.isVisible('#dishSchedule'),false);
    assert.equal(await p.isVisible('#dishTools'),false);
    assert.equal(await p.locator('#discover').evaluate(e=>getComputedStyle(e).animationName),width===360?'none':'dinnerOpen');
    await p.click('#dishFiltersToggle');
    assert((await p.locator('#dishTime').boundingBox()).width>115);
    await p.locator('.dishCard').last().scrollIntoViewIfNeeded();
    await p.click('#dishTop');
    await p.selectOption('#dishOrder','fast');
    assert.match(await p.locator('.dishCard').first().textContent(),/15 min/);
    await p.click('#dishView');
    assert.equal(await p.locator('#dishGrid.compact').count(),1);
    assert(await p.evaluate(()=>document.querySelector('#discover').scrollWidth<=document.querySelector('#discover').clientWidth));
    await p.click('#dishView');
    await p.click('#dishReset');
    await p.fill('#dishSearch','zzzzzzz');
    await p.click('#showAllIdeas');
    await p.fill('#dishSearch','bulgogi');
    await p.click('#dishFuture');
    assert.equal(await p.locator('[data-pick]').count(),0);
    assert(await p.isDisabled('[data-night="3"]'));
    assert(await p.isDisabled('[data-night="4"]'));
    await p.click('[data-night="5"]');
    await p.click('#dishCurrent');
    await p.click('.dishName');
    assert(await p.isDisabled('[data-slot="0"]'));
    assert(await p.isDisabled('#pickConfirm'));
    await p.click('[data-slot="4"]');
    assert.match(await p.textContent('#pickSummary'),/Soup.*bulgogi.*Friday/);
    await p.click('#pickCancel');
    assert.equal(swaps.length,0);
    await p.click('.dishHeart');
    await p.click('#dishFuture');
    assert.equal(await p.textContent('.dishAsk'),'Request Friday');
    await p.click('.dishAsk');
    await p.waitForSelector('#dishNotes:text-matches("bulgogi")');
    assert.equal(api['api/wishlist'].requests[0].text,'Korean beef bulgogi bowls on Friday');
    assert(await p.evaluate(()=>document.querySelector('#discover').scrollWidth<=document.querySelector('#discover').clientWidth));
    assert.match(await p.textContent('#dishNotes'),/Friday.*bulgogi/);
    await p.click('#dishClose');
    await p.click((width>760?'#family':'#familyPhone')+' [data-discover="fast"]');
    await p.waitForSelector('.dishCard');
    assert.equal(await p.inputValue('#dishTime'),'20');
    await p.click('#dishClose');
    if(width>760){
      await p.click('#family [data-dest=receipt]');
      assert(await p.isVisible('#receipt'));
      await p.click('[data-tab=family]');
      assert(await p.isVisible('#family'));
    }else{
      await p.click('#bnav [data-view=week]');
      await p.click('#weekList li:nth-child(4) button');
      assert.equal(await p.textContent('#tName'),'Stew');
      await p.click('#quickCook'); await p.click('#voiceStep');
      await p.evaluate(()=>window.listen.onresult({results:[[{transcript:'next step'}]]}));
      assert.equal(await p.textContent('.cook-now p'),'Second step');
      await p.click('#cookClose');
      assert(await p.evaluate(()=>!window.listen && window.released));
      await p.click('#bnav [data-view=receipt]');
      await p.click('#shopEss');
      assert(await p.isVisible('#essentials'));
    }
    await p.click((width>760?'[data-tab=family]':'#bnav [data-view=tonight]'));
    await p.click((width>760?'#family':'#familyPhone')+' [data-discover]');
    await p.waitForSelector('.dishCard');
    await p.fill('#dishSearch','bulgogi');
    await p.click('.dishName');
    await p.click('[data-slot="4"]');
    await p.click('#pickConfirm');
    await p.waitForSelector('#modal .spinner');
    assert.deepEqual(swaps.splice(0),[{idea:'Korean beef bulgogi bowls',date:'2026-12-18',before:'Soup'}]);
    console.log(look,width,'passed');
  }
  assert.deepEqual(errors,[]);
 } finally {await browser.close();}
})();
