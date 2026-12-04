import { execFileSync } from "child_process";
const run = a => execFileSync("npx", ["basketeer", ...a], { encoding: "utf8", maxBuffer: 20e6 });
const b = JSON.parse(run(["basket", "get"]));
const items = b.items || [];
console.log("Lines in basket:", items.length);
const skuOf = i => i.sku ?? i.tpnc ?? i.product?.sku ?? i.product?.tpnc ?? i.productId ?? i.id;
if (items.length && !skuOf(items[0])) { console.log("Cannot find sku field. First item:", JSON.stringify(items[0]).slice(0, 300)); process.exit(1); }
for (const i of items) { const s = skuOf(i); run(["basket", "remove", String(s)]); console.log("removed", s); }
const after = JSON.parse(run(["basket", "get"]));
console.log("Lines now:", (after.items || []).length);
