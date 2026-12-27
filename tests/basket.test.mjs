import test from "node:test";
import assert from "node:assert/strict";
import { session, fill, quantities, refreshTotals } from "../basket.mjs";
import { basketProof } from "../mealcheck.mjs";

function fake(initial = {}, history = null) {
  const f = { state:history, items:new Map(Object.entries(initial)), writes:[], off:new Set(), reject:new Set() };
  f.open = (merge=false,keepAll=false) => session({merge,keepAll,batch:f.batch,store:"tesco", load:()=>f.state, save:s=>{f.state=structuredClone(s);},
    run(op,sku,q) {
      if (op === "get") return {id:"b", items:[...f.items].map(([sku,quantity])=>({sku,quantity,available:!f.off.has(sku)}))};
      f.writes.push([sku,Number(q||0)]);
      if (f.crash === "before") throw Error("disconnect");
      if (f.reject.has(sku)) throw Error("Unavailable");
      if (op === "set") f.items.set(sku,Number(q)); else f.items.delete(sku);
      if (f.crash === "after") throw Error("disconnect");
    }});
  return f;
}
const product = (sku,price=2) => ({sku,title:"Product "+sku,price,qty:1});
const owned = {shop:"tesco",id:"b",quantities:{a:1}};
for (const [name,items,history] of [
  ["manual match",{a:1},null],["legacy file",{a:1},{shop:"tesco",skus:["a"]}],
  ["extra quantity",{a:2},owned],["extra product",{a:1,b:1},owned],
  ["different shop",{a:1},{...owned,shop:"sainsburys"}],["different basket",{a:1},{...owned,id:"other"}]
]) test("preserves "+name,()=>{
  const f=fake(items,history);
  assert.throws(f.open,/unverified/);
  assert.deepEqual(f.writes,[]);
});
for (const when of ["before","after"]) test("resume disconnect "+when+" write",()=>{
  const f=fake({a:1},owned);
  f.crash=when;
  assert.throws(()=>f.open().set("a",2),/disconnect/);
  assert.equal(f.state.pending.qty,2);
  f.crash=null;
  f.open().set("a",2);
  assert.equal(f.items.get("a"),2);
  assert.equal(f.writes.length,when==="before"?2:1);
});
test("manual edit after preflight stops writes",()=>{
  const f=fake(), b=f.open();
  f.items.set("a",3);
  assert.throws(()=>b.set("a",1),/unverified/);
  assert.deepEqual(f.writes,[]);
});
test("reject malformed and duplicated product data",()=>{
  for (const b of [{},{items:[{}]},{items:[{sku:"a",quantity:1},{sku:"a",quantity:2}]}])
    assert.throws(()=>quantities(b));
});
test("verify excess, missing, unavailable and unexpected",()=>{
  const issues=basketProof(new Map([["a",1],["b",2],["c",1]]),{items:[
    {sku:"a",quantity:2},{sku:"c",quantity:1,available:false},{sku:"x",quantity:1}]});
  assert.deepEqual(issues.map(x=>x.sku),["a","b","c","x"]);
});
test("aggregate shared products, retire old lines and rerun without writes",()=>{
  const f=fake({a:1},owned), lines=[product("b"),product("b")];
  fill(lines,5,f.open()); fill(lines,5,f.open());
  assert.deepEqual(f.writes,[["b",2],["a",0]]);
});
test("skip expensive substitute and take affordable alternative",()=>{
  const f=fake(), l=product("a");
  l.cands=[product("expensive",8),product("cheap",3)];
  f.reject.add("a");
  fill([l],3,f.open());
  assert.deepEqual(f.writes,[["a",1],["cheap",1]]);
  assert.equal(l.wanted,"Product a");
});
test("availability changes after write",()=>{
  const f=fake(), l=product("a");
  f.off.add("a"); l.cands=[product("b")];
  fill([l],3,f.open());
  assert.deepEqual([...f.items],[["b",1]]);
});
test("lost mixed offer affects substitute budget and final meal costs",()=>{
  const f=fake(), a=product("a",4), b=product("b",4);
  a.cc=b.cc={id:"deal",multi:{n:2,total:5},text:"2 for £5"};
  a.cands=[product("c",2)]; f.reject.add("a");
  b.byDay={Mon:1};
  fill([a,b],5,f.open());
  assert.equal(a.fill_status,"not_added");
  assert.deepEqual([...f.items],[["b",1]]);
  const p={dinnerLines:[a,b],staples:[],extraLines:[],dayMealLines:[],
    essentialLines:[{...product("e",3),essential:true}],totals:{},budget:{food:5},mealCosts:{Mon:5}};
  refreshTotals(p);
  assert.equal(p.totals.budgeted,4); assert.equal(p.totals.total,7);
  assert.equal(p.mealCosts.Mon,4); assert.equal(p.totals.savings,0);
});
test("do not edit a placed order or clear a basket on empty search results",()=>{
  assert.throws(()=>quantities({items:[],isInAmend:true}),/amending/);
  const f=fake({a:1},owned);
  assert.throws(()=>fill([],3,f.open()),/No products/);
  assert.deepEqual(f.writes,[]);
});
test("a new basket may receive its ID on the first write",()=>{
  let id=null;
  const b=session({store:"tesco",load:()=>null,save:()=>{},run(op){
    if(op==="set") id="new";
    return {id,items:id?[{sku:"a",quantity:1}]:[]};
  }});
  b.set("a",1);
  assert.equal(b.read().id,"new");
});

test("refill preserves new and increased lines, even on repeat and overlap",()=>{
  const f=fake({a:2,manual:1,stale:1},{...owned,quantities:{a:1,missing:1,stale:1}});
  const run=lines=>fill(lines,30,f.open(true));
  run([product("fresh")]);
  assert.deepEqual(Object.fromEntries(f.items),{a:2,manual:1,fresh:1});
  run([product("a"),product("fresh")]);
  assert.deepEqual(f.writes,[["fresh",1],["stale",0]]);
  assert.throws(()=>f.open(),/unverified/);
  run([{...product("a"),qty:4}]);
  run([product("fresh")]);
  assert.deepEqual(Object.fromEntries(f.items),{a:2,manual:1,fresh:1});
  f.items.delete("manual");
  run([product("fresh")]);
  assert.deepEqual(f.state.manual,{a:2});
});
test("manual protection survives interruption and cannot cross accounts",()=>{
  const f=fake({a:2},owned);
  f.crash="after";
  assert.throws(()=>fill([product("b")],5,f.open(true)),/disconnect/);
  f.crash=null;
  fill([product("b")],5,f.open(true));
  assert.equal(f.items.get("a"),2);
  f.state.id="different";
  assert.throws(()=>f.open(true),/unverified/);
});
test("manual unavailable line does not cause endless substitution",()=>{
  const f=fake({a:2},owned);
  f.off.add("a");
  fill([product("b")],5,f.open(true));
  assert.deepEqual(f.writes,[["b",1]]);
});
test("partial batch retry preserves manual products and only writes missing quantities",()=>{
  const f=fake({a:2,old:1},{...owned,quantities:{a:1,old:1}});
  const changed=[];
  let interrupt=true;
  f.batch=({id,before,changes})=>{
    assert.deepEqual(new Map(before),f.items);
    for(const [sku,q] of changes){
      changed.push(sku);
      if(q)f.items.set(sku,q);else f.items.delete(sku);
      if(interrupt)throw Error("disconnect");
    }
    return {basket:{id,items:[...f.items].map(([sku,quantity])=>({sku,quantity}))}};
  };
  const go=()=>fill([product("b"),product("c")],5,f.open(true));
  assert.throws(go,/disconnect/);interrupt=false;
  go();go();
  assert.deepEqual(changed,["b","c","old"]);
  assert.equal(f.items.get("a"),2);
});

test("keep all preserves unchanged products when the plan rolls over",()=>{
 const f=fake({a:1},owned);
 fill([product("b")],5,f.open(true,true));
 assert.deepEqual(f.writes,[["b",1]]);
 assert.deepEqual(f.state.manual,{a:1});
});
