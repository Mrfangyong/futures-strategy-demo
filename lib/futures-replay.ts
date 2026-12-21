// @ts-expect-error Node strip-types requires explicit extensions.
import {backtestSettings,configError,demoBars,demoDataInfo,DEMO_MARKETS,strategyPlan} from './futures-demo.ts';
// @ts-expect-error Node strip-types requires explicit extensions.
import {executionAction,executionFunds,newExecutionBundle,recoverExecutionBundle,validateExecutionBundle} from './futures-execution.ts';
import type {DemoBar,DemoConfig} from './futures-demo';
import type {ExecutionAction,ExecutionBundle,ExecutionOffset,ExecutionSide} from './futures-execution';
import type {QuoteDepth} from './futures-matching';

export type StrategyReplay={schema:1;id:string;config:DemoConfig;cursor:number;first:number;last:number;depth:number;bundle:ExecutionBundle;pending:number|null;stop:number|null;stopTriggered:boolean;finished:boolean;events:{bar:number;message:string}[]};
export type ReplayControlAction=ExecutionAction|{type:'requestExit'};
const active=(s:string)=>!['filled','cancelled','rejected'].includes(s);
const copy=<T>(v:T):T=>structuredClone(v);
export function newStrategyReplay(config:DemoConfig,depth=1):StrategyReplay{
  const error=configError(config);if(error)throw Error(error);if(config.direction==='both')throw Error('执行回放请先人工选择只做多或只做空');
  if(!Number.isInteger(depth)||depth<1||depth>20)throw Error('每次模拟盘口深度须为 1—20 整手');
  const bars=demoBars(config),settings=backtestSettings(config),indices=bars.map((bar,i)=>{const day=bar.datetime?.slice(0,10)??bar.date??'';return (!settings.from||day>=settings.from)&&(!settings.to||day<=settings.to)?i:-1;}).filter(i=>i>=0);
  if(!indices.length)throw Error('所选日期没有行情');
  const market=DEMO_MARKETS[config.symbol],price=bars[indices[0]].open,unknownDay=bars.some(b=>!b.tradingDay),unknownFee=Math.max(settings.closeTodayFee,settings.closeYesterdayFee);
  const bundle=newExecutionBundle(0,{capital:config.capital,price,rules:{contract:demoDataInfo(config).contract===config.symbol?`${config.symbol}0000`:demoDataInfo(config).contract,exchange:market.exchange,tick:market.tick,multiplier:market.multiplier,margin:settings.marginRate,openFee:settings.openFee,closeTodayFee:unknownDay?unknownFee:settings.closeTodayFee,closeYesterdayFee:unknownDay?unknownFee:settings.closeYesterdayFee,feeMode:settings.feeMode,maxLots:config.lots,maxMarginPct:config.marginLimit}});
  let ready=executionAction(bundle,{type:'connect'},0);ready=executionAction(ready,{type:'reconcile'},0);ready=executionAction(ready,{type:'setDirection',direction:config.direction},0);
  if(bars[indices[0]].tradingDay)ready.session.tradingDay=bars[indices[0]].tradingDay;
  return {schema:1,id:crypto.randomUUID(),config:copy(config),cursor:indices[0]-1,first:indices[0],last:indices.at(-1)!,depth,bundle:ready,pending:null,stop:null,stopTriggered:false,finished:false,events:[{bar:indices[0],message:'历史执行回放已创建；盘口为K线合成，不是真实Tick。信号仅使用已收盘行情。'}]};
}
export function validateStrategyReplay(value:StrategyReplay){
  if(!value||value.schema!==1||typeof value.id!=='string'||configError(value.config,false)||!['long','short'].includes(value.config.direction)||![value.cursor,value.first,value.last,value.depth].every(Number.isInteger)||value.first<0||value.cursor<value.first-1||value.cursor>value.last||value.last<value.first||value.depth<1||value.depth>20||typeof value.finished!=='boolean'||typeof value.stopTriggered!=='boolean'||!([null,-1,0,1] as unknown[]).includes(value.pending)||value.stop!==null&&(!Number.isFinite(value.stop)||value.stop<=0)||!Array.isArray(value.events)||value.events.length>1000)throw Error('策略回放检查点格式无效，原内容未覆盖');
  validateExecutionBundle(value.bundle);return copy(value);
}
export function recoverStrategyReplay(value:StrategyReplay){const next=validateStrategyReplay(value);next.bundle=recoverExecutionBundle(next.bundle);return next;}
export function replayControl(value:StrategyReplay,action:ReplayControlAction){
  const next=validateStrategyReplay(value);
  if(action.type==='requestExit'){
    if(!next.bundle.session.connected||!next.bundle.session.reconciled||next.finished)throw Error('请先连接并核对，且样本尚有后续行情，才能请求退出');
    next.stopTriggered=true;next.stop??=next.bundle.session.quote.price;next.pending=null;next.bundle.session.halted=true;next.bundle.session.status='halted';next.events.push({bar:next.cursor,message:'已请求退出；后续行情取消在途开仓并提交平仓，不保证立即成交。'});if(next.events.length>1000)next.events.shift();return next;
  }
  if(!['connect','reconcile','disconnect','restart','pause','resume'].includes(action.type))throw Error('回放仅接受连接、核对和暂停控制');next.bundle=executionAction(next.bundle,action,next.bundle.session.quote.at);return next;
}
function sampleQuote(bar:DemoBar,price:number,at:number,tick:number,depth:number):QuoteDepth{
  const quantize=(p:number)=>Math.round(p/tick)*tick;
  const lower=bar.lower??Math.max(tick,quantize(price*.5)),upper=bar.upper??quantize(price*1.5);
  const bid=quantize(price-tick),ask=quantize(price+tick),locked=bar.high===bar.low;
  return {last:quantize(price),bid:bid<lower?0:bid,ask:ask>upper?0:ask,bidLots:bid<bar.low||locked&&bar.lower!==undefined&&price<=bar.lower?0:depth,askLots:ask>bar.high||locked&&bar.upper!==undefined&&price>=bar.upper?0:depth,at,marketOpen:bar.volume!==0,lower,upper};
}
export function advanceStrategyReplay(value:StrategyReplay,steps=1):StrategyReplay{
  const r=validateStrategyReplay(value);if(!Number.isInteger(steps)||steps<1||steps>100)throw Error('每次回放推进 1—100 根');
  if(r.finished)throw Error('样本已结束；未平仓和在途委托保留供检查');
  const canAdvance=()=>r.bundle.session.status==='ready'||r.bundle.session.status==='halted'&&r.stopTriggered&&r.bundle.session.connected&&r.bundle.session.reconciled;
  if(!canAdvance())throw Error('执行回放未就绪，请先连接、核对并恢复');
  const bars=demoBars(r.config),plan=strategyPlan(r.config,bars),tick=r.bundle.session.rules.tick;
  if(bars.length<=r.last)throw Error('样本与检查点不匹配，未推进');
  const act=(action:ExecutionAction,at=r.bundle.session.quote.at)=>{r.bundle=executionAction(r.bundle,action,at);};
  const emit=(message:string)=>{r.events.push({bar:r.cursor,message});if(r.events.length>1000)r.events.shift();};
  const cancelOrders=()=>{for(const order of r.bundle.session.orders){if(active(order.status)){act({type:'cancel',orderId:order.id});act({type:'cancelAck',orderId:order.id});}}};
  const submit=(side:ExecutionSide,offset:ExecutionOffset,lots:number,price:number,signalId:string)=>{try{act({type:'submit',signalId,side,offset,lots,price});}catch(error){emit(`风控拦截：${(error as Error).message}`);}};
  for(let step=0;step<steps&&r.cursor<r.last;step++){
    if(!canAdvance())break;
    r.cursor++;const bar=bars[r.cursor],previous=bars[r.cursor-1];
    const at=bar.datetime?Date.parse(bar.datetime.replace(' ','T')+'+08:00'):(r.cursor+1)*r.config.period*60000,openAt=at-r.config.period*60000;
    let remainingVolume=bar.volume===undefined?Infinity:Math.floor(bar.volume);
    const publish=(eventId:string,q:QuoteDepth)=>{
      const before=r.bundle.broker.orders.reduce((n,o)=>n+o.filled,0),depth=Math.min(r.depth,remainingVolume);
      act({type:'quote',eventId,quote:{...q,bidLots:Math.min(q.bidLots,depth),askLots:Math.min(q.askLots,depth)}},q.at);
      remainingVolume-=r.bundle.broker.orders.reduce((n,o)=>n+o.filled,0)-before;
    };
    if(bar.tradingDay&&bar.tradingDay!==r.bundle.session.tradingDay){
      cancelOrders();
      if(previous?.settle!==undefined&&previous.tradingDay===r.bundle.session.tradingDay)act({type:'settle',tradingDay:previous.tradingDay!,nextTradingDay:bar.tradingDay,price:previous.settle});
      else act({type:'rollTradingDay',nextTradingDay:bar.tradingDay});
    }
    let quote=sampleQuote(bar,bar.open,openAt,tick,r.depth);
    // Publish the new open first. Only pre-existing orders may consume this event.
    publish(`R${r.cursor}:open`,quote);
    const positionSide=()=>r.bundle.session.positions.longToday.lots+r.bundle.session.positions.longYesterday.lots?1:r.bundle.session.positions.shortToday.lots+r.bundle.session.positions.shortYesterday.lots?-1:0;
    const closePosition=(tag:string)=>{
      for(const key of ['longToday','longYesterday','shortToday','shortYesterday'] as const){const bucket=r.bundle.session.positions[key];if(!bucket.lots)continue;const side:ExecutionSide=key.startsWith('long')?'sell':'buy';submit(side,key.endsWith('Today')?'closeToday':'closeYesterday',bucket.lots,side==='buy'?quote.upper:quote.lower,`${tag}:${r.cursor}:${key}`);}
    };
    if(r.stopTriggered){cancelOrders();closePosition('protect-retry');}
    else if(r.pending!==null){
      const side=positionSide(),wanted=r.config.direction==='long'?1:-1;
      if(side&&r.pending!==side){cancelOrders();closePosition('exit');}
      else if(!side&&r.pending===wanted&&!r.bundle.session.orders.some(o=>active(o.status))){
        const buy=wanted===1,price=Math.max(quote.lower,Math.min(quote.upper,Math.round((bar.open+wanted*Math.max(1,r.config.slippage)*tick)/tick)*tick));
        const filtered=r.config.rsi&&(wanted===1&&plan.values[r.cursor-1].rsi>70||wanted===-1&&plan.values[r.cursor-1].rsi<30);
        if(!filtered)submit(buy?'buy':'sell','open',r.config.lots,price,`entry:${r.cursor}`);
        const distance=r.config.atr?plan.values[r.cursor-1].atr*r.config.stop:bar.open*r.config.stop/100;r.stop=Math.round((bar.open-wanted*distance)/tick)*tick;
      }
    }
    r.pending=null;
    // Orders created from the preceding close meet a later quote, never that close's OHLC.
    publish(`R${r.cursor}:arrival`,{...quote,at:openAt+1});
    const side=positionSide();
    if(side&&r.stop!==null&&(r.stopTriggered||side===1&&bar.low<=r.stop||side===-1&&bar.high>=r.stop)){
      r.stopTriggered=true;cancelOrders();quote=sampleQuote(bar,side===1?Math.min(bar.open,r.stop):Math.max(bar.open,r.stop),Math.max(openAt+2,at-1),tick,r.depth);
      closePosition('protect');publish(`R${r.cursor}:stop`,quote);
    }
    quote=sampleQuote(bar,bar.close,at,tick,r.depth);publish(`R${r.cursor}:close`,quote);
    if(!positionSide()&&!r.bundle.session.orders.some(o=>active(o.status))){r.stop=null;r.stopTriggered=false;}
    // Read this close only after all fills generated by this bar have been applied.
    r.pending=plan.target(r.cursor,positionSide());
    if(r.pending!==null)emit(`${bar.datetime??r.cursor} 已收盘信号 ${r.pending===1?'多':r.pending===-1?'空':'平'}；最早下根执行。`);
    const funds=executionFunds(r.bundle.session);if(funds.equity<=funds.occupied){r.bundle.session.halted=true;r.bundle.session.status='halted';emit('模拟权益不足维持保证金，已暂停；未假设强平必然成交。');}
  }
  if(r.cursor===r.last){r.finished=true;r.pending=null;emit('历史样本已结束；保留未平仓与在途委托，不伪造成交平仓。');}
  return validateStrategyReplay(r);
}
