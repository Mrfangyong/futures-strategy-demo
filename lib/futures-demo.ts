/** Local research demo: frozen historical or synthetic prices; no live trading connection. */
// @ts-expect-error Node.js 24 native strip-types requires explicit TypeScript extensions.
import {analyzeMultiFrame,multiFrameError} from './futures-multiframe.ts';
import type {MultiFrameConfig,MultiFrameAnalysis} from './futures-multiframe';
// @ts-expect-error Node strip-types requires explicit extensions.
import {getHistorySummary,historyBars,historyInfo} from './futures-data.ts';
// @ts-expect-error Node strip-types requires explicit extensions.
import {barFill} from './futures-matching.ts';
import goldSample from '../samples/futures/gold-akshare-daily.json' with {type:'json'};
import goldMinutes from '../samples/futures/gold-akshare-minutes.json' with {type:'json'};
export type DemoSymbol = 'RB' | 'AU' | 'SC';
export type DemoDataset = 'synthetic' | 'gold-akshare' | 'gold-akshare-minutes' | 'local-history';
export type BacktestSettings={marginRate:number;feeMode:'lot'|'notional';openFee:number;closeTodayFee:number;closeYesterdayFee:number;from:string;to:string};
export type DemoConfig = {
  dataset?: DemoDataset; dataId?:string; mtf?:MultiFrameConfig; execution?:BacktestSettings;
  symbol: DemoSymbol; period: number; template: 'trend' | 'grid'; direction: 'both' | 'long' | 'short';
  capital: number; lots: number; fast: number; slow: number; atr: boolean; rsi: boolean;
  stop: number; marginLimit: number; fee: number; slippage: number; gridStep: number;
};
export const DEMO_MARKETS = {
  RB: {name: '螺纹钢', exchange: 'SHFE', base: 3450, multiplier: 10, tick: 1, margin: .12, amplitude: 4.2},
  AU: {name: '黄金', exchange: 'SHFE', base: 580, multiplier: 1000, tick: .02, margin: .14, amplitude: .7},
  SC: {name: '原油', exchange: 'INE', base: 500, multiplier: 1000, tick: .1, margin: .15, amplitude: .85},
} as const;
export const DEFAULT_DEMO_CONFIG: DemoConfig = {symbol:'RB',period:15,template:'trend',direction:'both',capital:100000,lots:1,fast:10,slow:30,atr:true,rsi:false,stop:2,marginLimit:35,fee:5,slippage:1,gridStep:1};
export const GOLD_DEMO_CONFIG: DemoConfig = {...DEFAULT_DEMO_CONFIG,dataset:'gold-akshare',symbol:'AU',period:1440,capital:1000000,fee:10};
export const GOLD_MINUTE_CONFIG: DemoConfig = {...GOLD_DEMO_CONFIG,dataset:'gold-akshare-minutes',period:goldMinutes.series.some(s=>s.period===15)?15:goldMinutes.series[0].period};
export type DemoBar = {index:number;day:number;session:number;minute:number;open:number;high:number;low:number;close:number;date?:string;datetime?:string;volume?:number;turnover?:number;settle?:number;tradingDay?:string;upper?:number;lower?:number};
export type DemoTrade = {id:number;side:number;lots:number;entry:number;exit:number;entryBar:number;exitBar:number;gross:number;fee:number;net:number;reason:string;entryReason:string;stopPrice:number};
export type DemoPoint = {index:number;day:number;equity:number;drawdown:number;price:number};
export type DemoDataInfo = {kind:'historical'|'synthetic';title:string;contract:string;range:string;count:number;days:number;coverage:string;quality:string;provider:string;fetchedAt:string;start:string;end:string};
export type DemoResult = {config:DemoConfig;source:DemoDataInfo;bars:DemoBar[];trades:DemoTrade[];curve:DemoPoint[];balance:number;returnPct:number;maxDrawdown:number;winRate:number;fees:number;rejected:number;exposure:number;label:string;multiFrame?:MultiFrameAnalysis;blocked:number;openLots:number;settlements:{bar:number;tradingDay:string;price:number;variation:number}[];daily:{day:string;equity:number;pnl:number;drawdown:number}[];warnings:string[]};
export const periodLabel=(period:number)=>period===1440?'日线':period===60?'1 小时':`${period} 分钟`;
export const barLabel=(bar:DemoBar)=>bar.datetime?.slice(0,16)??bar.date??`D${bar.day} ${String(Math.floor(bar.minute/60)).padStart(2,'0')}:${String(bar.minute%60).padStart(2,'0')}`;
export const demoPeriods=(dataset?:DemoDataset,dataId?:string):number[]=>dataset==='local-history'?[getHistorySummary(dataId)?.period??1]:dataset==='gold-akshare-minutes'?goldMinutes.series.map(s=>s.period):dataset==='gold-akshare'?[1440]:[5,15,60];
function minuteSeries(period:number){const series=goldMinutes.series.find(s=>s.period===period);if(!series)throw Error('该分钟周期没有已获取的历史样本，不会回退到合成数据');return series;}
export function demoDataInfo(c:DemoConfig):DemoDataInfo{
  if(c.dataset==='local-history')return historyInfo(c.dataId!);
  if(c.dataset==='gold-akshare-minutes'){const s=minuteSeries(c.period);return {kind:'historical',title:`黄金 ${goldMinutes.symbol} · ${periodLabel(c.period)}历史`,contract:goldMinutes.symbol,range:`${s.start.slice(0,16)} — ${s.end.slice(0,16)}`,count:s.count,days:s.calendarDays,coverage:`覆盖 ${s.calendarDays} 个自然日期`,quality:`原始 ${s.rawCount} 根 · 排除近期/未来 ${s.excludedRecentOrFutureBars} 根、周末非交易时间 ${s.excludedNonTradingWeekendBars} 根`,provider:`AKShare ${goldMinutes.libraryVersion} / ${goldMinutes.provider}`,fetchedAt:s.fetchedAt,start:s.start,end:s.end};}
  if(c.dataset==='gold-akshare')return {kind:'historical',title:`黄金 ${goldSample.symbol} · 历史日线`,contract:goldSample.symbol,range:`${goldSample.start} — ${goldSample.end}`,count:goldSample.count,days:goldSample.count,coverage:`${goldSample.count} 个历史交易日`,quality:'冻结日线，非实时行情',provider:`AKShare ${goldSample.libraryVersion} / ${goldSample.provider}`,fetchedAt:goldSample.fetchedAt,start:goldSample.start,end:goldSample.end};
  return {kind:'synthetic',title:`${DEMO_MARKETS[c.symbol].name} · 合成样本`,contract:c.symbol,range:'40 个合成交易日',count:40*[75,60,90].reduce((n,length)=>n+Math.ceil(length/c.period),0),days:40,coverage:'40 个合成交易日',quality:'本地生成样本，仅用于演示',provider:'本地固定种子生成',fetchedAt:'',start:'',end:''};
}
export function demoBars(c:DemoConfig):DemoBar[]{
  if(c.dataset==='local-history')return historyBars(c.dataId!);
  if(c.dataset==='gold-akshare-minutes'){
    if(c.symbol!=='AU')throw Error('黄金分钟样本不能用于其他品种');
    let day=0,lastDate='';
    return minuteSeries(c.period).rows.map((row,index)=>{const date=row.datetime.slice(0,10);if(date!==lastDate){day++;lastDate=date;}return {...row,index,day,date,session:0,minute:Number(row.datetime.slice(11,13))*60+Number(row.datetime.slice(14,16))};});
  }
  if(c.dataset==='gold-akshare'){
    if(c.symbol!=='AU'||c.period!==1440)throw Error('黄金历史样本只提供原始日线，不能转换为分钟行情');
    return goldSample.rows.map((row,index)=>({...row,index,day:index+1,session:0,minute:900,tradingDay:row.date}));
  }
  return syntheticBars(c.symbol,c.period);
}
const round=(n:number)=>Math.round(n*100)/100;
const tickPrice=(price:number,tick:number)=>Math.round(price/tick)*tick;
export const configKey=(config:DemoConfig)=>JSON.stringify(config);
export function configError(c:DemoConfig,requireData=true): string {
  if(!DEMO_MARKETS[c.symbol])return '请选择样本品种';
  if(c.dataset!==undefined&&!['synthetic','gold-akshare','gold-akshare-minutes','local-history'].includes(c.dataset))return '数据来源无效';
  if(c.dataset==='local-history'){
    if(typeof c.dataId!=='string'||!/^[a-f0-9]{64}$/.test(c.dataId))return '本地历史数据缺少有效指纹';
    const data=getHistorySummary(c.dataId);if(requireData&&!data)return '本地历史快照尚未加载';
    if(data&&(data.symbol!==c.symbol||data.period!==c.period))return '所选周期或品种与本地历史数据不匹配';
  }
  if(c.dataset==='gold-akshare-minutes'&&(c.symbol!=='AU'||!demoPeriods(c.dataset).includes(c.period)))return '请选择已获取的黄金分钟周期，不提供其他品种或补造周期';
  if(c.dataset!=='local-history'&&c.dataset!=='gold-akshare-minutes'&&(c.dataset==='gold-akshare'?(c.symbol!=='AU'||c.period!==1440):![5,15,60].includes(c.period)))return c.dataset==='gold-akshare'?'黄金历史样本仅支持黄金日线；不生成分钟数据':'周期须为 5、15 或 60 分钟';
  if(!['trend','grid'].includes(c.template)||!['both','long','short'].includes(c.direction))return '策略类型或交易方向无效';
  if(!Number.isFinite(c.capital)||c.capital<1000||c.capital>10000000)return '虚拟本金须在 1,000 至 10,000,000 元之间';
  if(!Number.isInteger(c.lots)||c.lots<1||c.lots>20)return '下单数量须为 1 至 20 整手';
  if(c.template==='trend'&&(!Number.isInteger(c.fast)||!Number.isInteger(c.slow)||c.fast<2||c.slow>120||c.fast>=c.slow))return '均线须满足 2 ≤ 快线 < 慢线 ≤ 120';
  if(!Number.isFinite(c.marginLimit)||c.marginLimit<5||c.marginLimit>80)return '保证金使用上限须为 5% 至 80%';
  if(!Number.isFinite(c.stop)||c.stop<.5||c.stop>6)return '止损参数须为 0.5 至 6';
  if(!Number.isFinite(c.fee)||c.fee<0||c.fee>100||!Number.isInteger(c.slippage)||c.slippage<0||c.slippage>10)return '请检查手续费和滑点';
  if(!Number.isFinite(c.gridStep)||c.gridStep<.2||c.gridStep>5)return '网格间距须为 0.2% 至 5%';
  if(c.execution!==undefined){
    const e=c.execution;
    if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).some(k=>!['marginRate','feeMode','openFee','closeTodayFee','closeYesterdayFee','from','to'].includes(k)))return '成交与费用设置格式无效';
    if(!['lot','notional'].includes(e.feeMode)||!Number.isFinite(e.marginRate)||e.marginRate<.01||e.marginRate>1||![e.openFee,e.closeTodayFee,e.closeYesterdayFee].every(v=>Number.isFinite(v)&&v>=0&&v<=(e.feeMode==='lot'?10000:.01)))return '检查保证金比例和开仓、平今、平昨费率；按金额费率使用小数';
    if(![e.from,e.to].every(d=>typeof d==='string'&&(!d||/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d)))return '回测日期无效';
    if(e.from&&e.to&&e.from>e.to)return '回测起点不能晚于终点';
  }
  return multiFrameError(c);
}
export function syntheticBars(symbol:DemoSymbol,period=15):DemoBar[]{
  const market=DEMO_MARKETS[symbol];let seed=19790517+symbol.charCodeAt(0),price:number=market.base;
  const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
  const bars:DemoBar[]=[];let count=0;
  for(let day=1;day<=40;day++){
    for(const [session,[start,length]] of [[540,75],[630,60],[810,90]].entries()){
      const base:DemoBar[]=[];
      for(let k=0;k<length/5;k++){
        const open=price,trend=Math.sin(count/84)*.4+Math.sin(count/211)*.25;
        price=Math.max(market.base*.5,tickPrice(open+market.amplitude*(trend+(random()-.48)*1.6),market.tick));
        base.push({index:count++,day,session,minute:start+(k+1)*5,open,close:price,high:tickPrice(Math.max(open,price)+market.amplitude*(.2+random()),market.tick),low:tickPrice(Math.min(open,price)-market.amplitude*(.2+random()),market.tick)});
      }
      const width=period/5;
      for(let i=0;i<base.length;i+=width){const group=base.slice(i,i+width);bars.push({index:bars.length,day,session,minute:group.at(-1)!.minute,open:group[0].open,high:Math.max(...group.map(b=>b.high)),low:Math.min(...group.map(b=>b.low)),close:group.at(-1)!.close});}
    }
  }
  return bars;
}
export function indicators(bars:DemoBar[],config:DemoConfig){
  const closes=bars.map(b=>b.close);
  const mean=(values:number[],end:number,length:number)=>end<length-1?null:values.slice(end-length+1,end+1).reduce((a,b)=>a+b,0)/length;
  const ranges=bars.map((b,i)=>Math.max(b.high-b.low,Math.abs(b.high-(bars[i-1]?.close??b.open)),Math.abs(b.low-(bars[i-1]?.close??b.open))));
  return bars.map((bar,i)=>{
    let gains=0,losses=0;
    for(let j=Math.max(1,i-13);j<=i;j++){const diff=closes[j]-closes[j-1];gains+=Math.max(diff,0);losses+=Math.max(-diff,0);}
    return {fast:mean(closes,i,config.fast),slow:mean(closes,i,config.slow),atr:mean(ranges,i,14)??ranges[i],rsi:i<14?50:losses===0?(gains===0?50:100):100-100/(1+gains/losses)};
  });
}
export function strategyRules(c:DemoConfig):string[]{
  if(c.mtf?.enabled)return [`示例三周期：60 分钟均线作方向参考；${c.mtf.directionMode==='manual'?'人工选择做多或做空':'按 60 分钟均线自动选择方向'}。`,`20 分钟已收盘 K 线触及 MA${c.mtf.pullbackLength} 附近（容差 ${c.mtf.pullbackPct}%），1 分钟 MA${c.mtf.entryFast}/${c.mtf.entrySlow} 交叉${c.mtf.useVwap?'并通过样本分时均价过滤':''}后，下一根开盘成交。`,`同一份 1 分钟数据聚合 20/60 分钟；缺失、未收盘、跨休市的不完整窗口不参与信号。`,`按当前手数、资金限制和${c.atr?'1 分钟 ATR':'固定比例'}保护止损执行。示例规则可修改，尚非你的真实策略。`];
  const direction=c.direction==='both'?'双向':c.direction==='long'?'只做多':'只做空',e=backtestSettings(c);
  return c.template==='trend'?[
    `${periodLabel(c.period)}已收盘 K 线，MA${c.fast} 上穿 MA${c.slow} 做多，下穿做空；${direction}。`,
    c.rsi?'RSI14 过滤：多头不高于 70，空头不低于 30。':'不启用 RSI 过滤。',
    c.atr?`入场时固定止损距离为前一根 ATR14 × ${c.stop}。`:`固定止损 ${c.stop}%。`,
    `信号在下一根开盘执行；每次 ${c.lots} 手，反向信号先平后开。`,
    `保证金比例 ${e.marginRate*100}%，使用不超过权益 ${c.marginLimit}%；开仓/平今/平昨费 ${e.openFee}/${e.closeTodayFee}/${e.closeYesterdayFee}${e.feeMode==='lot'?' 元/手':' × 成交金额'}，滑点 ${c.slippage} 跳。`,
  ]:[
    `以首个有效信号前的收盘价为锚点，间距 ${c.gridStep}%；${direction}。`,
    `已收盘价格低于锚点一格做多，高于一格做空；下一根开盘执行。`,
    c.rsi?'RSI14 同步过滤开仓，返回锚点平仓。':'价格返回锚点平仓；单层网格，不逐层加仓。',
    c.atr?`固定保护止损：入场前 ATR14 × ${c.stop}。`:`固定保护止损 ${c.stop}%。`,
    `每次 ${c.lots} 手；保证金使用上限 ${c.marginLimit}%，计入手续费和滑点。`,
  ];
}
export function backtestSettings(c:DemoConfig):BacktestSettings{return c.execution??{marginRate:DEMO_MARKETS[c.symbol].margin,feeMode:'lot',openFee:c.fee,closeTodayFee:c.fee,closeYesterdayFee:c.fee,from:'',to:''};}
export function backtestFee(c:DemoConfig,price:number,lots:number,offset:'open'|'closeToday'|'closeYesterday'|'unknown'){
  const e=backtestSettings(c),rate=offset==='open'?e.openFee:offset==='closeToday'?e.closeTodayFee:offset==='closeYesterday'?e.closeYesterdayFee:Math.max(e.closeTodayFee,e.closeYesterdayFee);
  return rate*lots*(e.feeMode==='notional'?price*DEMO_MARKETS[c.symbol].multiplier:1);
}
export function strategyPlan(c:DemoConfig,bars:DemoBar[]){
  const values=indicators(bars,c),multiFrame=c.mtf?.enabled?analyzeMultiFrame(bars,c.mtf,c.direction):undefined;
  const warmup=multiFrame?c.mtf!.entrySlow:c.template==='trend'?c.slow:14,anchor=bars[warmup]?.close??bars[0]?.close??0;
  function target(index:number,positionSide:number):number|null{
    if(index<=warmup)return null;
    const prev=values[index],before=values[index-1];let target:number|null=null;
    if(multiFrame)target=multiFrame.points[index].signal||null;
    else if(c.template==='trend'){
      if(before.fast!<=before.slow!&&prev.fast!>prev.slow!)target=1;
      if(before.fast!>=before.slow!&&prev.fast!<prev.slow!)target=-1;
    }else if(positionSide&&((positionSide===1&&bars[index].close>=anchor)||(positionSide===-1&&bars[index].close<=anchor)))target=0;
    else if(!positionSide){if(bars[index].close<=anchor*(1-c.gridStep/100))target=1;else if(bars[index].close>=anchor*(1+c.gridStep/100))target=-1;}
    return target;
  }
  function reason(index:number,side:number){return multiFrame?multiFrame.points[index].reason:c.template==='trend'?`上一根已收盘 K 线：MA${c.fast} ${side===1?'上穿':'下穿'} MA${c.slow}${c.rsi?`，RSI ${values[index].rsi.toFixed(2)} 通过过滤`:''}，下一根开盘成交。`:`上一根收盘 ${bars[index].close} ${side===1?'低于下沿':'高于上沿'}，网格锚点 ${anchor.toFixed(2)}、间距 ${c.gridStep}%，下一根开盘成交。`;}
  return {values,multiFrame,warmup,anchor,target,reason};
}
export function runDemoBacktest(config:DemoConfig):DemoResult{
  const error=configError(config);if(error)throw Error(error);
  const c=structuredClone(config),market=DEMO_MARKETS[c.symbol],settings=backtestSettings(c),bars=demoBars(c),plan=strategyPlan(c,bars),{values,multiFrame}=plan;
  const inRange=(bar:DemoBar)=>{const date=bar.datetime?.slice(0,10)??bar.date??'';return (!settings.from||date>=settings.from)&&(!settings.to||date<=settings.to);};
  const valid=bars.map((b,i)=>inRange(b)?i:-1).filter(i=>i>=0);if(!valid.length)throw Error('所选日期范围没有历史行情');
  const lastIndex=valid.at(-1)!;
  const trades:DemoTrade[]=[],curve:DemoPoint[]=[],settlements:DemoResult['settlements']=[],daily:DemoResult['daily']=[];
  let cash=c.capital,peak=c.capital,maxDrawdown=0,fees=0,rejected=0,maxExposure=0,blocked=0;
  let position:{side:number;entry:number;basis:number;bar:number;tradingDay?:string;stop:number;fee:number;entryReason:string}|null=null,forcedExit='',remainingVolume=Infinity;
  const equity=(price:number)=>cash+(position?(price-position.basis)*position.side*market.multiplier*c.lots:0);
  const positionSide=()=>position?.side??0;
  const close=(reference:number,index:number,reason:string)=>{
    if(!position)return true;
    const fill=barFill(-position.side,reference,{...bars[index],volume:remainingVolume},market.tick,c.slippage,c.lots);if(fill.price===null){blocked++;return false;}remainingVolume-=c.lots;
    const exit=fill.price,gross=(exit-position.entry)*position.side*market.multiplier*c.lots;
    const offset=position.tradingDay&&bars[index].tradingDay?(position.tradingDay===bars[index].tradingDay?'closeToday':'closeYesterday'):'unknown';
    const fee=backtestFee(c,exit,c.lots,offset);
    cash+=(exit-position.basis)*position.side*market.multiplier*c.lots-fee;fees+=fee;
    trades.push({id:trades.length+1,side:position.side,lots:c.lots,entry:position.entry,exit,entryBar:position.bar,exitBar:index,gross:round(gross),fee:round(position.fee+fee),net:round(gross-position.fee-fee),reason,entryReason:position.entryReason,stopPrice:position.stop});position=null;forcedExit='';return true;
  };
  for(let i=0;i<=lastIndex;i++){
    const bar=bars[i],eligible=inRange(bar);remainingVolume=bar.volume??Infinity;
    if(eligible&&forcedExit&&position)close(bar.open,i,forcedExit);
    const target:number|null=eligible&&i>0&&inRange(bars[i-1])?plan.target(i-1,positionSide()):null;
    if(target!==null&&!forcedExit){
      if(position&&target!==position.side)close(bar.open,i,target===0?'回到网格锚点':'反向信号');
      const allowed=target!==0&&(c.direction==='both'||target===1&&c.direction==='long'||target===-1&&c.direction==='short');
      const filtered=c.rsi&&(target===1&&values[i-1].rsi>70||target===-1&&values[i-1].rsi<30);
      if(!position&&allowed&&!filtered){
        const fill=barFill(target,bar.open,{...bar,volume:remainingVolume},market.tick,c.slippage,c.lots);
        if(fill.price===null)blocked++;
        else{
          const entry=fill.price,fee=backtestFee(c,entry,c.lots,'open'),margin=entry*market.multiplier*settings.marginRate*c.lots;
          if(cash<=0||margin+fee>cash||margin>(cash-fee)*c.marginLimit/100)rejected++;
          else{cash-=fee;fees+=fee;remainingVolume-=c.lots;const distance=c.atr?values[i-1].atr*c.stop:entry*c.stop/100;position={side:target,entry,basis:entry,bar:i,tradingDay:bar.tradingDay,fee,entryReason:plan.reason(i-1,target),stop:tickPrice(entry-target*distance,market.tick)};}
        }
      }
    }
    if(position&&eligible){
      const p=position;
      if(p.side===1&&bar.low<=p.stop||p.side===-1&&bar.high>=p.stop){forcedExit='保护止损';close(p.side===1?Math.min(bar.open,p.stop):Math.max(bar.open,p.stop),i,forcedExit);}
    }
    if(position){
      const margin=bar.close*market.multiplier*settings.marginRate*c.lots,eq=equity(bar.close);maxExposure=Math.max(maxExposure,eq>0?margin/eq*100:100);
      if(eq<=margin)forcedExit='样本保证金不足：下一根可成交行情退出';
    }
    if(i===lastIndex&&position)close(bar.close,i,'样本结束平仓');
    // Only an explicit exchange settlement + trading-day boundary rebases cash.
    if(bar.tradingDay&&bar.settle!==undefined&&(i===lastIndex||bars[i+1].tradingDay!==bar.tradingDay)){
      const variation=position?(bar.settle-position.basis)*position.side*market.multiplier*c.lots:0;
      cash+=variation;if(position)position.basis=bar.settle;
      settlements.push({bar:i,tradingDay:bar.tradingDay,price:bar.settle,variation:round(variation)});
    }
    const current=round(equity(bar.close));peak=Math.max(peak,current);const drawdown=peak>0?(peak-current)/peak*100:0;maxDrawdown=Math.max(maxDrawdown,drawdown);
    curve.push({index:i,day:bar.day,equity:current,drawdown,price:bar.close});
    const day=bar.tradingDay??bar.date??`样本 D${bar.day}`;
    const prev=daily.at(-1);if(prev?.day===day){prev.equity=current;prev.drawdown=Math.max(prev.drawdown,drawdown);prev.pnl=round(current-(daily.at(-2)?.equity??c.capital));}
    else daily.push({day,equity:current,pnl:round(current-(prev?.equity??c.capital)),drawdown});
  }
  const balance=curve.at(-1)!.equity,openLots=position?c.lots:0;
  const warnings=['K线仅估算完整订单成交，不还原盘口深度和排队；部分成交请使用执行回放。','缺少交易日时平仓按平今/平昨较高费率计费，不从自然日期推断交易日。','保证金比例为所填假设，未接收券商临时调整；止损不保证成交。'];
  if(!settlements.length)warnings.push('没有明确交易日与结算价，权益按收盘价盯市，未冒充交易所每日结算。');
  if(openLots)warnings.push('样本末尾未能成交平仓，期末权益包含未平仓浮盈亏。');
  if(settings.from||settings.to)warnings.push('日期范围按行情北京时间自然日期筛选；此前数据仅用于指标预热。');
  return {config:c,source:demoDataInfo(c),bars:bars.slice(0,lastIndex+1),trades,curve,balance,returnPct:(balance/c.capital-1)*100,maxDrawdown,winRate:trades.length?trades.filter(t=>t.net>0).length/trades.length*100:0,fees:round(fees),rejected,exposure:maxExposure,multiFrame,blocked,openLots,settlements,daily,warnings,label:multiFrame?`60/20/1 · 入场 ${c.mtf!.entryFast}/${c.mtf!.entrySlow} · 回调 ${c.mtf!.pullbackPct}% · ${c.mtf!.directionMode==='manual'?'人工方向':'趋势方向'}`:c.template==='trend'?`MA ${c.fast} / ${c.slow}`:`单层网格 ${c.gridStep}%`};
}
export function demoCandidates(c:DemoConfig):DemoConfig[]{
  if(c.template==='grid')return [.5,1,1.5].flatMap(gridStep=>[1.5,2,3].map(stop=>({...c,gridStep,stop})));
  return [...new Set([Math.max(2,c.fast-4),c.fast,c.fast+4])].flatMap(fast=>[...new Set([Math.max(fast+1,c.slow-10),Math.max(fast+1,c.slow),Math.min(120,Math.max(fast+1,c.slow+10))])].map(slow=>({...c,fast,slow}))).filter(x=>!configError(x));
}
export type PaperOrder={id:number;bar:number;label:string;lots:number;price:number;fee:number;realized:number};
export type PaperAccount={symbol:DemoSymbol;initial:number;cash:number;index:number;position:{side:number;lots:number;entry:number}|null;orders:PaperOrder[];notice:string;fees:number};
export function createDemoAccount(symbol:DemoSymbol='RB',initial=100000):PaperAccount{return {symbol,initial,cash:initial,index:90,position:null,orders:[],notice:'虚拟账户已就绪，点击推进样本开始体验。',fees:0};}
export function paperSnapshot(a:PaperAccount){const market=DEMO_MARKETS[a.symbol],bars=syntheticBars(a.symbol),bar=bars[Math.min(a.index,bars.length-1)],floating=a.position?(bar.close-a.position.entry)*a.position.side*a.position.lots*market.multiplier:0,margin=a.position?bar.close*a.position.lots*market.multiplier*market.margin:0;return {bar,price:bar.close,floating,margin,equity:a.cash+floating,available:a.cash+floating-margin,bars};}
export function paperAction(account:PaperAccount,action:{type:'advance';steps:number}|{type:'open';side:number;lots:number}|{type:'close'}):PaperAccount{
  const a:PaperAccount={...account,position:account.position?{...account.position}:null,orders:[...account.orders]},market=DEMO_MARKETS[a.symbol];
  const close=(label:string)=>{if(!a.position)return;const {price}=paperSnapshot(a),p=a.position,exit=tickPrice(price-p.side*market.tick,market.tick),fee=p.lots*5,realized=(exit-p.entry)*p.side*p.lots*market.multiplier;a.cash+=realized-fee;a.fees+=fee;a.orders.unshift({id:a.orders.length+1,bar:a.index,label,lots:p.lots,price:exit,fee,realized});a.position=null;};
  if(action.type==='advance'){
    if(!Number.isInteger(action.steps)||action.steps<1||action.steps>10)return {...account,notice:'每次可推进 1 至 10 根样本 K 线。'};
    const end=syntheticBars(a.symbol).length-1;
    if(a.index>=end)return {...account,notice:'样本已结束，可重建虚拟账户重新体验。'};
    let forced=false;
    for(let i=0;i<action.steps&&a.index<end;i++){a.index++;const snap=paperSnapshot(a);if(a.position&&snap.available<=0){close('样本保证金不足平仓');forced=true;}}
    a.notice=forced?'样本权益不足覆盖保证金，已演示强制平仓。':`已推进至样本 D${paperSnapshot(a).bar.day}；所有价格均为合成数据。`;
  }else if(action.type==='close'){
    if(!a.position)return {...account,notice:'当前没有模拟持仓。'};
    close('手动平仓');a.notice='模拟持仓已平，释放保证金。';
  }else{
    if(![1,-1].includes(action.side)||!Number.isInteger(action.lots)||action.lots<1||action.lots>20)return {...account,notice:'请输入 1 至 20 整手。'};
    if(a.position&&a.position.side!==action.side)return {...account,notice:'本 Demo 使用单向仓位，请先平仓再切换方向。'};
    const snap=paperSnapshot(a),price=tickPrice(snap.price+action.side*market.tick,market.tick),fee=action.lots*5,newLots=(a.position?.lots??0)+action.lots,margin=snap.price*newLots*market.multiplier*market.margin;
    const markedEquity=snap.equity-fee+(snap.price-price)*action.side*action.lots*market.multiplier;
    if(margin>markedEquity)return {...account,notice:'可用资金不足，模拟订单已拒绝；没有生成成交。'};
    const entry=a.position?(a.position.entry*a.position.lots+price*action.lots)/newLots:price;
    a.position={side:action.side,lots:newLots,entry};a.cash-=fee;a.fees+=fee;a.orders.unshift({id:a.orders.length+1,bar:a.index,label:action.side===1?'买入开仓':'卖出开仓',lots:action.lots,price,fee,realized:0});a.notice=`已模拟${action.side===1?'买入':'卖出'} ${action.lots} 手；单边手续费 5 元/手，滑点 1 跳。`;
  }
  return a;
}
