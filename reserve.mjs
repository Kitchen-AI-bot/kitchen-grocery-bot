// Only a completed Sunday basket fill can call the reservation path.
// No checkout, payment, release, or automatic retry of an uncertain booking.
import { addDays, londonISO, londonClock } from './lib.mjs';

export function eligible(receipt, clock, enabled, resume) {
  return enabled === true && !resume && receipt?.shop?.id === 'tesco' &&
    receipt.mode === 'basket' && receipt.status === 'basket' &&
    new Date(clock.date+'T12:00Z').getUTCDay() === 0 &&
    receipt.week_start === addDays(clock.date,1);
}

export function selectEvening(rows, week) {
  if (!Array.isArray(rows) || rows.some(x=>!['available','unavailable'].includes(String(x?.status).toLowerCase()))) return null;
  for (const date of [week,addDays(week,1)]) {
    const start=londonISO(date,'18:00'), end=londonISO(date,'19:00');
    const row=rows.find(x=>x.id && x.status==='Available' &&
      Date.parse(x.start)===Date.parse(start) && Date.parse(x.end)===Date.parse(end) &&
      Number.isFinite(x.charge) && x.charge>=0 && x.charge<=6 &&
      (x.priceAfterDiscount==null || (Number.isFinite(x.priceAfterDiscount) && x.priceAfterDiscount>=0 && x.priceAfterDiscount<=6)));
    if(row) return {id:row.id,start,end,fee:row.charge};
  }
  return null;
}

export async function reserveEvening({client,receipt,snapshot,enabled,resume,claim,now=Date.now}) {
  const week=receipt.week_start;
  const allowed=()=>eligible(receipt,londonClock(new Date(now())),enabled(),resume);
  if(!allowed())return {state:'off'};
  let sent=false;
  try {
    const orders=await client.orders.list();
    if(!Array.isArray(orders)||orders.length)return {state:'order'};
    const basket=await client.basket.get();
    const lines=b=>b.items.map(x=>String(x.sku)+'='+x.quantity).sort().join('|');
    if(!snapshot?.id || basket.id!==snapshot.id || basket.isInAmend ||
       basket.shoppingMethod!=='delivery' || !basket.items.length || lines(basket)!==lines(snapshot))
      return {state:'basket'};
    const rows=await client.slots.list();
    if(!Array.isArray(rows)||!rows.length)return {state:'error'};
    if(rows.some(x=>!['available','unavailable'].includes(String(x?.status).toLowerCase())))return {state:'existing'};
    const choice=selectEvening(rows,week);
    if(!choice)return {state:'none'};
    if(!allowed()||!claim())return {state:'skip'};
    sent=true;
    const held=await client.slots.book(choice.id);
    if(!['booked','reserved','held'].includes(String(held.status).toLowerCase()) ||
       Date.parse(held.start)!==Date.parse(choice.start) || Date.parse(held.end)!==Date.parse(choice.end) ||
       !(Date.parse(held.reservationExpiry)>now()))return {state:'unknown'};
    return {state:'held',start:choice.start,end:choice.end,fee:choice.fee,expiry:held.reservationExpiry};
  } catch { return {state:sent?'unknown':'error'}; }
}
