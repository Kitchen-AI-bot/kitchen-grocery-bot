import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, copyFileSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

test("offline CLI: preview, fill, interrupted fill, manual edit, skip and list mode", t => {
  const cwd = mkdtempSync(join(tmpdir(),"grocery-test-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  for (const f of readdirSync(".").filter(x=>x.endsWith(".mjs"))) copyFileSync(f,join(cwd,f));
  mkdirSync(join(cwd,"data"));
  const save = (name,v)=>writeFileSync(join(cwd,name),JSON.stringify(v));
  const read = name=>JSON.parse(readFileSync(join(cwd,name),"utf8"));
  const config = {...JSON.parse(readFileSync("config.example.json","utf8")), extras:null,
    pinned_staples:[{sku:"123",name:"milk",qty:2,est_price_gbp:1.75}],fill_mode:"basket"};
  save("config.json",config);
  save("data/plan-latest.json",{week_start:"2026-12-14",meals:[]});
  save("shop.json",{id:"abc",items:[]});
  writeFileSync(join(cwd,"npx"),'#!'+process.execPath+'\n'+`
    const fs=require("node:fs");
    const [, ,tool,cmd,op,sku,q]=process.argv;
    if (tool!=="basketeer") process.exit(3);
    const b=JSON.parse(fs.readFileSync("shop.json"));
    if(cmd==="basket"){
      if(op==="set") b.items=[{sku,quantity:Number(q)}];
      else if(op==="remove") b.items=[];
      else if(op!=="get") process.exit(4);
      fs.writeFileSync("shop.json",JSON.stringify(b));
      if(op==="set" && process.env.INTERRUPT) process.exit(5);
      console.log(JSON.stringify(b));
    } else console.log(JSON.stringify(cmd==="product"?{price:{actual:1.5},title:"Milk"}:{results:[]}));
  `,{mode:0o755});
  function run(args,fail=false,interrupt=false){
    const result=spawnSync(process.execPath,args,{cwd,encoding:"utf8",
      env:{PATH:cwd,SHOP:"tesco",INTERRUPT:interrupt?"yes":""}});
    assert.equal(result.status,fail?1:0,result.stdout+result.stderr);
  }
  const fill=["tesco.mjs","--fill"], skip=["clearbasket.mjs"];
  run(["tesco.mjs"]);
  assert.deepEqual(read("shop.json").items,[]);
  run(fill,true,true);
  assert.equal(read("data/basket-owned.json").pending.qty,2);
  run(fill);
  assert.equal(read("data/basket-preview.json").totals.total,3);
  assert.equal(read("shop.json").items[0].quantity,2);
  const confirmed=read("shop.json");
  save("shop.json",{...confirmed,items:[{sku:"123",quantity:4}]});
  run(fill); run(fill); run(skip,true);
  assert.deepEqual(read("data/basket-preview.json").manual,{"123":4});
  assert.equal(read("shop.json").items[0].quantity,4);
  save("shop.json",{...confirmed,items:[]});
  run(fill);
  run(skip);
  assert.deepEqual(read("shop.json").items,[]);
  save("config.json",{...config,fill_mode:"list"});
  run(fill);
  assert.deepEqual(read("shop.json").items,[]);
});
