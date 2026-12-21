import type {DemoBar,DemoConfig} from './futures-demo';

export type MultiFrameConfig={enabled:boolean;directionMode:'manual'|'trend';trendFast:number;trendSlow:number;pullbackLength:number;pullbackPct:number;entryFast:number;entrySlow:number;useVwap:boolean};
export const DEFAULT_MULTI_FRAME:MultiFrameConfig={enabled:false,directionMode:'manual',trendFast:3,trendSlow:5,pullbackLength:3,pullbackPct:.3,entryFast:3,entrySlow:8,useVwap:true};
export type ClosedFrame={bar:DemoBar;end:number;start:number};
export type FramePoint={trend:1|-1|0;signal:1|-1|0;trendAt:string;pullbackAt:string;vwap:number|null;ready:boolean;reason:string};
export type MultiFrameAnalysis={points:FramePoint[];hour:ClosedFrame[];pullback:ClosedFrame[];droppedHour:number;droppedPullback:number;unrecognized:number};
const MINUTE=60000;
export function minuteTimestamp(bar:DemoBar){
  if(!bar.datetime||!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(bar.datetime))return NaN;
  const s=bar.datetime;return Date.UTC(Number(s.slice(0,4)),Number(s.slice(5,7))-1,Number(s.slice(8,10)),Number(s.slice(11,13)),Number(s.slice(14,16)),Number(s.slice(17,19)));
}
// Treat the source timestamp as the minute's close. This is a sample convention,
// not a trading-day/holiday calendar. Midnight remains in the preceding night session.
function sessionStart(timestamp:number){
  const date=new Date(timestamp),day=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()),minute=date.getUTCHours()*60+date.getUTCMinutes();
  if(date.getUTCSeconds()!==0)return NaN;
  if(minute<=150)return day-3*60*MINUTE;
  if(minute>1260)return day+1260*MINUTE;
  for(const [start,end] of [[540,615],[630,690],[810,900]])if(minute>start&&minute<=end)return day+start*MINUTE;
  return NaN;
}
export function aggregateClosedMinutes(bars:DemoBar[],period:20|60){
  const buckets=new Map<number,{start:number;bars:DemoBar[];times:number[]}>();let unrecognized=0,last=-Infinity;
  for(const bar of bars){
    const at=minuteTimestamp(bar);if(!Number.isFinite(at)||at<=last)throw Error('多周期输入须为按时间严格递增、无重复的 1 分钟数据');last=at;
    const session=sessionStart(at);if(!Number.isFinite(session)){unrecognized++;continue;}
    const start=session+Math.floor((at-session-1)/(period*MINUTE))*period*MINUTE;
    const bucket=buckets.get(start)??{start,bars:[],times:[]};bucket.bars.push(bar);bucket.times.push(at);buckets.set(start,bucket);
  }
  const closed:ClosedFrame[]=[];let dropped=0;
  for(const bucket of buckets.values()){
    const complete=bucket.bars.length===period&&bucket.times.every((at,i)=>at===bucket.start+(i+1)*MINUTE);
    if(!complete){dropped++;continue;}
    const first=bucket.bars[0],last=bucket.bars.at(-1)!;
    closed.push({start:bucket.start,end:bucket.times.at(-1)!,bar:{...last,index:closed.length,open:first.open,high:Math.max(...bucket.bars.map(b=>b.high)),low:Math.min(...bucket.bars.map(b=>b.low)),volume:bucket.bars.every(b=>Number.isFinite(b.volume)&&b.volume!>=0)?bucket.bars.reduce((sum,b)=>sum+b.volume!,0):undefined}});
  }
  return {closed,dropped,unrecognized};
}
export function multiFrameError(config:DemoConfig){
  const m=config.mtf;if(m===undefined)return '';
  if(!m||typeof m!=='object'||Array.isArray(m)||typeof m.enabled!=='boolean'||Object.keys(m).some(k=>!Object.hasOwn(DEFAULT_MULTI_FRAME,k)))return '三周期配置格式无效';
  if(!m.enabled)return '';
  if(config.template!=='trend'||!['gold-akshare-minutes','local-history'].includes(config.dataset??'')||config.period!==1)return '三周期示例仅使用黄金 1 分钟冻结样本或本地 1 分钟快照，策略类型须为趋势跟踪';
  if(!['manual','trend'].includes(m.directionMode)||m.directionMode==='manual'&&config.direction==='both')return '三周期手动方向模式请先选择“只做多”或“只做空”';
  if(![m.trendFast,m.trendSlow,m.pullbackLength,m.entryFast,m.entrySlow].every(Number.isInteger)||m.trendFast<2||m.trendFast>=m.trendSlow||m.trendSlow>30||m.entryFast<2||m.entryFast>=m.entrySlow||m.entrySlow>120||m.pullbackLength<2||m.pullbackLength>30)return '请检查三周期均线：快线小于慢线，趋势慢线不超过 30，回调均线为 2—30';
  if(!Number.isFinite(m.pullbackPct)||m.pullbackPct<0||m.pullbackPct>5||typeof m.useVwap!=='boolean')return '回调容差须为 0—5%，分时均价过滤须为开关值';
  return '';
}
const mean=(bars:DemoBar[],end:number,length:number)=>end+1<length?null:bars.slice(end-length+1,end+1).reduce((sum,b)=>sum+b.close,0)/length;
export function analyzeMultiFrame(bars:DemoBar[],m:MultiFrameConfig,direction:DemoConfig['direction']):MultiFrameAnalysis{
  const hourly=aggregateClosedMinutes(bars,60),twenty=aggregateClosedMinutes(bars,20),hour=hourly.closed,pullback=twenty.closed;
  const hourBars=hour.map(h=>h.bar),pullbackBars=pullback.map(h=>h.bar);
  let h=-1,p=-1,session=NaN,volume=0,turnover=0;
  const points=bars.map((bar,index):FramePoint=>{
    const at=minuteTimestamp(bar);while(hour[h+1]?.end<=at)h++;while(pullback[p+1]?.end<=at)p++;
    const nextSession=sessionStart(at);if(nextSession!==session){volume=0;turnover=0;session=nextSession;}
    if(Number.isFinite(nextSession)&&Number.isFinite(bar.volume)&&bar.volume!>0){volume+=bar.volume!;turnover+=bar.close*bar.volume!;}
    const vwap=volume>0?turnover/volume:null;
    const hf=mean(hourBars,h,m.trendFast),hs=mean(hourBars,h,m.trendSlow),pm=mean(pullbackBars,p,m.pullbackLength),ef=mean(bars,index,m.entryFast),es=mean(bars,index,m.entrySlow),bf=mean(bars,index-1,m.entryFast),bs=mean(bars,index-1,m.entrySlow);
    const trend:1|-1|0=hf===null||hs===null?0:hf>hs?1:hf<hs?-1:0;
    const point:FramePoint={trend,signal:0,trendAt:hour[h]?.bar.datetime??'',pullbackAt:pullback[p]?.bar.datetime??'',vwap,ready:false,reason:''};
    if([pm,ef,es,bf,bs].some(v=>v===null)||h<0||m.directionMode==='trend'&&(hf===null||hs===null)){point.reason='等待足够的已收盘高周期与入场均线';return point;}
    // Expired context after a break/gap must not silently carry over into a new session.
    if(at-hour[h].end>60*MINUTE||at-pullback[p].end>20*MINUTE){point.reason='高周期数据过期，等待当前时段完整 K 线';return point;}
    const start=bars[Math.max(0,index-m.entrySlow)].datetime;
    if(!Number.isFinite(nextSession)||index>0&&minuteTimestamp(bar)-minuteTimestamp(bars[index-1])!==MINUTE||!start){point.reason='入场分钟数据断档或不在已定义样本时段';return point;}
    // The complete entry lookback must stay inside one continuous session.
    const entryWindow=bars.slice(index-m.entrySlow,index+1);
    if(entryWindow.some((b,i)=>sessionStart(minuteTimestamp(b))!==nextSession||i>0&&minuteTimestamp(b)-minuteTimestamp(entryWindow[i-1])!==MINUTE)){point.reason='入场均线窗口跨休市或缺失分钟，等待重新预热';return point;}
    if(m.useVwap&&vwap===null){point.reason='分时量价数据不足，未触发交易';return point;}
    point.ready=true;
    const bias=m.directionMode==='manual'?(direction==='long'?1:direction==='short'?-1:0):trend;
    const longCross=bf!<=bs!&&ef!>es!,shortCross=bf!>=bs!&&ef!<es!;
    const pullbackLong=pullback[p].bar.low<=pm!*(1+m.pullbackPct/100)&&pullback[p].bar.close>=pm!*(1-m.pullbackPct/100);
    const pullbackShort=pullback[p].bar.high>=pm!*(1-m.pullbackPct/100)&&pullback[p].bar.close<=pm!*(1+m.pullbackPct/100);
    const allowLong=direction!=='short',allowShort=direction!=='long';
    if(bias===1&&allowLong&&pullbackLong&&longCross&&(!m.useVwap||bar.close>=vwap!))point.signal=1;
    if(bias===-1&&allowShort&&pullbackShort&&shortCross&&(!m.useVwap||bar.close<=vwap!))point.signal=-1;
    point.reason=point.signal?`${m.directionMode==='manual'?'人工方向':'60 分钟均线方向'}${point.signal===1?'做多':'做空'}；已收盘 20 分钟触及回调均线，1 分钟 MA${m.entryFast}/${m.entrySlow}${point.signal===1?'上穿':'下穿'}${m.useVwap?'且通过分时均价过滤':''}，下一根开盘成交。`:'方向、20 分钟回调、1 分钟交叉或分时过滤未同时满足';
    return point;
  });
  return {points,hour,pullback,droppedHour:hourly.dropped,droppedPullback:twenty.dropped,unrecognized:hourly.unrecognized};
}
