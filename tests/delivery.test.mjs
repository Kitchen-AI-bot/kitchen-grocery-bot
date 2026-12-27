import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryOptions} from '../slot.mjs';
const pref={date:'2026-12-28',start:'18:00',end:'19:00'};
const now=Date.parse('2026-12-27T12:00Z');
function row(day,h,status='Available',charge=3){
 return {start:day+'T'+h+':00:00Z',end:day+'T'+(h+1)+':00:00Z',status,charge};
}
const tuesday=row('2026-12-29',18);
const full=row(pref.date,18,'Unavailable');
test('keep preferred day before a cheaper exact time tomorrow',()=>{
 const out=deliveryOptions([tuesday,full,row(pref.date,19,'Available',6),row(pref.date,21)],pref,now);
 assert.equal(out.suggested.start,'19:00');assert.equal(out.suggested.fee,6);
 assert.equal(out.fallback,false);
});
test('full day automatically suggests tomorrow, ignoring later dates',()=>{
 const out=deliveryOptions([full,tuesday,row('2026-12-30',18)],pref,now);
 assert(out.days[0].full);assert(out.fallback);assert.equal(out.suggested.date,'2026-12-29');
 assert.equal(deliveryOptions([full,row('2026-12-30',18)],pref,now).suggested,null);
});
test('missing and unknown data are not sold out or bookable',()=>{
 for(const rows of [null,[],[row(pref.date,18,'Unknown')]]){
   const out=deliveryOptions(rows,pref,now);assert(!out.days[0].full);assert.equal(out.suggested,null);
 }
});
test('UK summer time and expired slots',()=>{
 const date='2027-03-28', offers=[row(date,17)];
 assert.equal(deliveryOptions(offers,{...pref,date},now).suggested.start,'18:00');
 assert.equal(deliveryOptions(offers,{...pref,date},Date.parse(date+'T17:01Z')).suggested,null);
});
