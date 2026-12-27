// Tesco's SDK supports exact quantities in one request. Only accept a
// short list of changes from the journalled fill process on standard input.
import {readFileSync} from 'node:fs';
import {Basketeer,FileTokenStore} from 'basketeer';
import {BrowserAuthBackend} from 'basketeer/auth/browser/playwright';
import {quantities} from './basket.mjs';
const {id,before,changes}=JSON.parse(readFileSync(0,'utf8'));
if(!id || !changes.length || changes.length>10) throw Error('Invalid update');
const client=await Basketeer.resume({store:new FileTokenStore(),authBackend:new BrowserAuthBackend()});
const live=await client.basket.get(), actual=quantities(live);
if(live.id!==id || actual.size!==before.length || before.some(([s,q])=>actual.get(s)!==q))
  throw Error('Basket changed during fill. Review before retrying.');
const result=await client.basket.update(changes.map(([id,newValue])=>({id,newValue})));
process.stdout.write(JSON.stringify(result));
