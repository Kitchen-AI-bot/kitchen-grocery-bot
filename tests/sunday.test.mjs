import test from 'node:test';
import assert from 'node:assert/strict';
import {sundayState} from '../sunday.mjs';
import {dinners,newThemes} from '../dinner-ideas.mjs';
import {londonClock} from '../lib.mjs';
const prefs={sunday_backup:true};
const clock={date:'2027-01-03',mins:795};
test('Sunday backup is opt-in and only due inside its London window',()=>{
 assert(!sundayState(clock,{}).due);
 for(const mins of [794,855])assert(!sundayState({...clock,mins},prefs).due);
 assert(sundayState(clock,prefs).due);
 assert(!sundayState({...clock,date:'2027-01-04'},prefs).due);
 assert(sundayState(londonClock(new Date('2027-07-04T12:15:00Z')),prefs).due);
});
test('never start a second scheduled fill after a claim, existing receipt or pause',()=>{
 const w='2027-01-04';
 assert.equal(sundayState(clock,prefs).week,w);
 assert(!sundayState(clock,prefs,{week:w}).due);
 assert(!sundayState(clock,prefs,null,{week_start:w}).due);
 assert(!sundayState(clock,{...prefs,pause_week:w}).due);
 assert(sundayState({...clock,date:'2027-01-10'},{...prefs,pause_week:w}).due);
});
test('dinner names fit a dated wishlist request and themes have valid patterns',()=>{
 assert.equal(new Set(dinners.map(x=>x.name)).size,120);
 assert.equal(new Set(dinners.map(x=>x.group)).size,20);
 for(const d of dinners){assert(d.minutes>0);assert((d.name+' on Wednesday').length<=60,d.name);}
 for(const t of Object.values(newThemes))assert(new RegExp(t.re,'i').test(t.examples));
});

import {ideaConflict} from '../dinner-ideas.mjs';
test('specific dinner changes require an editable matching plan and allowed choice',()=>{
 const date='2026-12-28', idea=dinners[0].name;
 const body={date,idea,before:'Soup'};
 const meal={date,dow:'Mon',name:'Soup'};
 const receipt={week_start:date,status:'basket',meals:[meal]};
 const plan={week_start:date,meals:[{day:'Mon',name:'Soup'}]};
 const check=(b={},r={},p={},today=date)=>ideaConflict({...body,...b},{...receipt,...r},{...plan,...p},today,dinners);
 assert.equal(check(),null);
 assert.equal(check({},{status:'list'}),null);
 assert(check({idea:'unknown'}));
 assert(check({before:'Pasta'}));
 assert(check({},{},{week_start:'2027-01-04'}));
 assert(check({},{},{meals:[...plan.meals,{day:'Tue',name:idea}]}));
 assert(check({},{},{},'2026-12-29'));
 for(const status of ['ordered','delivered']) assert(check({},{status}));
 for(const flag of ['away','christmas','leftovers_of'])assert(check({},{meals:[{...meal,[flag]:true}]}));
});
