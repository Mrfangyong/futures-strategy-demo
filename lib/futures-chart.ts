export type CandleRange={start:number;count:number};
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
