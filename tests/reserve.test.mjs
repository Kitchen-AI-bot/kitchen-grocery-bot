import test from 'node:test';
import assert from 'node:assert/strict';
import {eligible,selectEvening,reserveEvening} from '../reserve.mjs';
const receipt={shop:{id:'tesco'},week_start:'2027-01-04',mode:'basket',status:'basket'};
const clock={date:'2027-01-03'};
const slot=(date,charge=6)=>({id:date,start:date+'T18:00:00Z',end:date+'T19:00:00Z',charge,status:'Available'});
const mon=slot('2027-01-04'),tue=slot('2027-01-05',3);
const snapshot={id:'test',items:[{sku:'milk',quantity:1}]};
function fixture(rows=[tue,mon]){
 const calls=[];
 const args={receipt,snapshot,enabled:()=>true,now:()=>Date.parse('2027-01-03T13:40Z'),claim:()=>true,
  client:{orders:{list:async()=>[]},basket:{get:async()=>({...snapshot,shoppingMethod:'delivery'})},
   slots:{list:async()=>rows,book:async id=>{
    calls.push(id);
    return {...rows.find(s=>s.id===id),status:'Booked',reservationExpiry:'2027-01-03T15:40Z'};
   }}}};
 return {args,calls};
}
test('Sunday after a fresh Tesco shop only',()=>{
 assert(eligible(receipt,clock,true,false));
 for(const change of [{mode:'list'},{status:'ordered'},{shop:{id:'other'}},{week_start:'2027-01-11'}])
  assert(!eligible({...receipt,...change},clock,true,false));
 assert(!eligible(receipt,clock,true,true));
 assert(!eligible(receipt,clock,false,false));
 assert(!eligible(receipt,{date:'2027-01-04'},true,false));
});
test('Monday first even if Tuesday costs less, with Tesco expiry',async()=>{
 const {args,calls}=fixture();
 const r=await reserveEvening(args);
 assert.deepEqual(calls,[mon.id]);assert.equal(r.state,'held');assert.equal(r.expiry,'2027-01-03T15:40Z');
});
test('Tuesday only in the exact window and within the cap',async()=>{
 for(const change of [{charge:6.01},{charge:null},{priceAfterDiscount:7},{status:'Unavailable'},{end:'2027-01-04T20:00Z'}]){
  const {args,calls}=fixture([{...mon,...change},tue]);
  assert.equal((await reserveEvening(args)).state,'held');assert.deepEqual(calls,[tue.id]);
 }
 assert.equal(selectEvening([slot('2027-01-06'),{...tue,charge:7}],mon.id),null);
 assert(selectEvening([{...mon,start:'2027-07-05T17:00Z',end:'2027-07-05T18:00Z'}],'2027-07-05'));
});
test('stop on existing orders, reservations, changed baskets and previous attempts',async()=>{
 for(const change of [a=>a.client.orders.list=async()=>[{}],a=>a.client.slots.list=async()=>[mon,{...tue,status:'Booked'}],
 a=>a.snapshot={...snapshot,items:[]},a=>a.claim=()=>false,a=>a.enabled=()=>false]){
  const {args,calls}=fixture();change(args);await reserveEvening(args);assert.equal(calls.length,0);
 }
});
test('no second booking on uncertain result',async()=>{
 for(const result of [null,{...mon,status:'Booked',reservationExpiry:null},{...tue,status:'Booked',reservationExpiry:'2027-01-03T15:40Z'}]){
  const {args,calls}=fixture();
  args.client.slots.book=async id=>{calls.push(id);if(!result)throw Error('timeout');return result;};
  assert.equal((await reserveEvening(args)).state,'unknown');assert.deepEqual(calls,[mon.id]);
 }
});
