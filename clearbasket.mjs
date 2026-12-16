// Skip only clears a verified, unchanged bot basket.
import { session } from "./basket.mjs";
import { cfg } from "./lib.mjs";
if (cfg().fill_mode !== "list") {
  const basket = session();
  for (const sku of basket.current.keys()) basket.set(sku, 0);
  basket.read();
}
