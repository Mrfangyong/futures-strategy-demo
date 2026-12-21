/** Shared conservative matching primitives for bars and explicitly supplied quotes. */
export type QuoteDepth={bid:number;ask:number;bidLots:number;askLots:number;last:number;at:number;marketOpen:boolean;lower:number;upper:number};
export function quoteError(q:QuoteDepth){
  if(!q||![q.bid,q.ask,q.last,q.at,q.lower,q.upper].every(Number.isFinite)||q.last<=0||q.bid<0||q.ask<0||q.lower<=0||q.upper<=q.lower||q.last<q.lower||q.last>q.upper||q.bid>0&&(q.bid<q.lower||q.bid>q.upper)||q.ask>0&&(q.ask<q.lower||q.ask>q.upper)||q.bid>0&&q.ask>0&&q.bid>q.ask||![q.bidLots,q.askLots].every(n=>Number.isInteger(n)&&n>=0)||typeof q.marketOpen!=='boolean')return '盘口、数量、价格限制或时间无效';
  return '';
}
export function matchQuote(side:'buy'|'sell',limit:number,remaining:number,q:QuoteDepth){
  const error=quoteError(q);if(error)throw Error(error);
  if(!q.marketOpen)return null;
  const price=side==='buy'?q.ask:q.bid,depth=side==='buy'?q.askLots:q.bidLots;
  if(!price||!depth||side==='buy'&&limit<price||side==='sell'&&limit>price)return null;
  return {price,lots:Math.min(remaining,depth)};
}
export function barFill(side:number,reference:number,bar:{open:number;high:number;low:number;volume?:number;upper?:number;lower?:number},tick:number,slippage:number,lots=1){
  if(bar.volume===0)return {price:null,reason:'零成交量，未假设成交'};
  if(bar.volume!==undefined&&bar.volume<lots)return {price:null,reason:'本根剩余成交量不足整笔数量；回测不假设部分成交'};
  // One-price limit bars do not prove that an order could leave the queue.
  if(bar.high===bar.low&&(side>0&&bar.upper!==undefined&&bar.high>=bar.upper-tick/2||side<0&&bar.lower!==undefined&&bar.low<=bar.lower+tick/2))return {price:null,reason:'单边封板，未假设排队成交'};
  const raw=reference+side*slippage*tick,price=Math.round(raw/tick)*tick;
  if(price>bar.high+1e-6||price<bar.low-1e-6||bar.upper!==undefined&&price>bar.upper+1e-6||bar.lower!==undefined&&price<bar.lower-1e-6)return {price:null,reason:'含滑点价格超出本根成交范围'};
  return {price,reason:''};
}
