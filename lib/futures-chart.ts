export type CandleRange={start:number;count:number};
import type {DemoBar} from './futures-demo';
/** Display-only OHLC buckets keep a large overview bounded; strategy data stay untouched. */
export function candleOverview(bars:DemoBar[],maximum=1200){
  const width=Math.max(1,Math.ceil(bars.length/Math.max(1,Math.floor(maximum)))),buckets:{start:number;end:number;bar:DemoBar}[]=[];
  for(let i=0;i<bars.length;i+=width){const group=bars.slice(i,i+width),first=group[0],last=group.at(-1)!;buckets.push({start:i,end:i+group.length-1,bar:{...last,open:first.open,high:group.reduce((n,b)=>Math.max(n,b.high),-Infinity),low:group.reduce((n,b)=>Math.min(n,b.low),Infinity),volume:group.every(b=>b.volume!==undefined)?group.reduce((n,b)=>n+b.volume!,0):undefined}});}
  return buckets;
}
export function fitCandleRange(total:number,start:number,count:number):CandleRange{
  const length=Math.max(0,Math.floor(Number.isFinite(total)?total:0));
  if(!length)return {start:0,count:0};
  const size=Math.max(Math.min(8,length),Math.min(length,Math.round(Number.isFinite(count)?count:80)));
  return {start:Math.max(0,Math.min(length-size,Math.round(Number.isFinite(start)?start:0))),count:size};
}
export function zoomCandleRange(total:number,range:CandleRange,factor:number,anchor=.5):CandleRange{
  const current=fitCandleRange(total,range.start,range.count),fraction=Math.max(0,Math.min(1,Number.isFinite(anchor)?anchor:.5));
  const multiplier=Number.isFinite(factor)&&factor>0?factor:1;
  const next=fitCandleRange(total,0,current.count*multiplier),fixed=current.start+fraction*Math.max(0,current.count-1);
  return fitCandleRange(total,fixed-fraction*Math.max(0,next.count-1),next.count);
}
export function panCandleRange(total:number,range:CandleRange,bars:number):CandleRange{
  return fitCandleRange(total,range.start+(Number.isFinite(bars)?bars:0),range.count);
}
export function focusCandleRange(total:number,range:CandleRange,index:number):CandleRange{
  const view=fitCandleRange(total,range.start,range.count);
  if(!Number.isInteger(index)||index<0||index>=total)return view;
  return index>=view.start&&index<view.start+view.count?view:fitCandleRange(total,index-Math.floor(view.count/2),view.count);
}
