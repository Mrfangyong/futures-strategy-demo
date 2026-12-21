import {useEffect,useMemo,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Maximize2,Minus,Plus} from 'lucide-react';
import {barLabel,periodLabel} from '../lib/futures-demo';
import type {DemoBar,DemoTrade} from '../lib/futures-demo';
import type {TradeFocus} from '../lib/futures-research';
import {candleOverview,fitCandleRange,focusCandleRange,panCandleRange,zoomCandleRange} from '../lib/futures-chart';
import type {CandleRange} from '../lib/futures-chart';

const num=(value:number)=>value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const PLOT_LEFT=18,PLOT_WIDTH=842;
type Averages={values:{fast:number|null;slow:number|null}[];fast:number;slow:number};
export default function FuturesCandles({bars,period,symbol,averages,trades=[],focus,onSelectTrade}:{bars:DemoBar[];period:number;symbol:string;averages?:Averages;trades?:DemoTrade[];focus?:TradeFocus|null;onSelectTrade?:(tradeId:number,kind:'entry'|'exit')=>void}){
  const [range,setRange]=useState<CandleRange>(()=>fitCandleRange(bars.length,bars.length-80,80));
  const [hover,setHover]=useState<number|null>(null),[dragging,setDragging]=useState(false),[showMA,setShowMA]=useState(true);
  const [showTrades,setShowTrades]=useState(true);
  const svgRef=useRef<SVGSVGElement>(null),drag=useRef<{clientX:number;range:CandleRange;pointerId:number}|null>(null);
  useEffect(()=>{setRange(fitCandleRange(bars.length,bars.length-80,80));setHover(null);},[bars.length,bars[0]?.date,bars[0]?.open,period,symbol]);
  useEffect(()=>{
    const trade=focus&&trades.find(t=>t.id===focus.tradeId);if(!trade)return;
    const index=focus!.kind==='entry'?trade.entryBar:trade.exitBar;
    setRange(current=>focusCandleRange(bars.length,current,index));setHover(index);setShowTrades(true);
  },[focus?.tradeId,focus?.kind,focus?.revision,bars.length,trades]);
  useEffect(()=>{
    const svg=svgRef.current;if(!svg)return;
    const wheel=(event:WheelEvent)=>{
      if(!event.deltaY)return;
      event.preventDefault();const box=svg.getBoundingClientRect(),anchor=((event.clientX-box.left)/box.width*952-PLOT_LEFT)/PLOT_WIDTH;
      setRange(current=>zoomCandleRange(bars.length,current,event.deltaY>0?1.25:.8,anchor));setHover(null);
    };
    svg.addEventListener('wheel',wheel,{passive:false});return()=>svg.removeEventListener('wheel',wheel);
  },[bars.length]);
  const view=fitCandleRange(bars.length,range.start,range.count),visible=useMemo(()=>bars.slice(view.start,view.start+view.count),[bars,view.start,view.count]);
  const overview=useMemo(()=>candleOverview(visible),[visible]);
  const values=visible.flatMap(bar=>[bar.high,bar.low]);
  const events=trades.flatMap(trade=>[{trade,kind:'entry' as const,index:trade.entryBar,price:trade.entry},{trade,kind:'exit' as const,index:trade.exitBar,price:trade.exit}]);
  const visibleEvents=showTrades?events.filter(e=>e.index>=view.start&&e.index<view.start+view.count):[];
  for(const event of visibleEvents)values.push(event.price);
  if(showMA&&averages)for(const value of averages.values.slice(view.start,view.start+view.count)){if(value.fast!==null)values.push(value.fast);if(value.slow!==null)values.push(value.slow);}
  const min=values.reduce((n,v)=>Math.min(n,v),Infinity),max=values.reduce((n,v)=>Math.max(n,v),-Infinity),span=Math.max(max-min,.1),low=min-span*.1,high=max+span*.1;
  const left=PLOT_LEFT,width=PLOT_WIDTH,top=22,bottom=226,step=width/Math.max(view.count,1);
  const x=(index:number)=>left+(index+.5)*step,y=(value:number)=>top+(high-value)/Math.max(high-low,.1)*(bottom-top);
  const focused=Math.min(bars.length-1,Math.max(view.start,Math.min(view.start+view.count-1,hover??view.start+view.count-1))),bar=bars[focused];
  const prior=bars[focused-1]?.close??bar?.open??1,change=bar?bar.close-prior:0;
  const latest=bars.at(-1),latestVisible=view.start+view.count===bars.length;
  const latestColor=latest&&latest.close>=latest.open?'var(--fd-up)':'var(--fd-down)';
  const volumeMax=overview.reduce((n,item)=>Math.max(n,item.bar.volume??0),1),hasVolume=overview.some(item=>(item.bar.volume??0)>0);
  const zoom=(factor:number)=>{setRange(current=>zoomCandleRange(bars.length,current,factor));setHover(null);};
  const pan=(amount:number)=>{setRange(current=>panCandleRange(bars.length,current,amount));setHover(null);};
  const lines=showMA&&averages?[{name:`MA${averages.fast}`,values:averages.values.map(v=>v.fast),color:'var(--fd-chart-fast)',dashed:false},{name:`MA${averages.slow}`,values:averages.values.map(v=>v.slow),color:'var(--fd-chart-slow)',dashed:true}]:[];
  const linePath=(series:(number|null)[])=>{let started=false;return series.slice(view.start,view.start+view.count).map((value,index)=>{if(value===null||!Number.isFinite(value)){started=false;return '';}const point=`${started?'L':'M'}${x(index).toFixed(2)},${y(value).toFixed(2)}`;started=true;return point;}).join(' ');};
  const finishDrag=(event:React.PointerEvent<SVGSVGElement>)=>{if(svgRef.current?.hasPointerCapture(event.pointerId))svgRef.current.releasePointerCapture(event.pointerId);drag.current=null;setDragging(false);};
  if(!bar||!visible.length)return <div className="fd-inline-empty">暂无可展示的 K 线。</div>;
  return <section className="fd-card fd-kline" data-chart="candlestick">
    <div className="fd-kline-header"><div className="fd-kline-market"><div className="fd-kline-instrument"><h3>{symbol}</h3><span>/ {bars[0]?.date?'历史行情':'合成行情'}</span></div><p>K 线行情 · 已加载 {bars.length.toLocaleString('zh-CN')} 根 · {bars[0]?.date?'历史样本，非实时行情':'离线生成样本'}</p></div><div className="fd-kline-latest"><strong>{num(latest!.close)}</strong><span>样本最新价 · {barLabel(latest!)}</span></div></div>
    <div className="fd-kline-controls"><span className="fd-kline-period">{periodLabel(period)}</span><div className="fd-kline-toolbar" role="group" aria-label="K线缩放与定位">
      <button className="fd-kline-tool" aria-label="缩小K线" title="缩小，显示更多K线" disabled={view.count>=bars.length} onClick={()=>zoom(1.4)}><Minus size={14}/></button>
      <span className="fd-kline-count">{view.count} 根</span>
      <button className="fd-kline-tool" aria-label="放大K线" title="放大，显示更少K线" disabled={view.count<=Math.min(8,bars.length)} onClick={()=>zoom(1/1.4)}><Plus size={14}/></button>
      <button className="fd-kline-tool" aria-label="查看全部K线" title="查看全部" onClick={()=>{setRange(fitCandleRange(bars.length,0,bars.length));setHover(null);}}><Maximize2 size={14}/></button>
      <button className="fd-kline-reset" onClick={()=>{setRange(fitCandleRange(bars.length,bars.length-80,80));setHover(null);}}>回到最新</button>
    </div></div>
    <div className="fd-kline-quote" aria-live="off"><b>{barLabel(bar)}</b>{[['开',bar.open],['高',bar.high],['低',bar.low],['收',bar.close]].map(([label,value])=><span key={label}><i>{label}</i>{num(Number(value))}</span>)}<span><i>较前收</i>{change>0?'+':''}{num(change)} ({change>0?'+':''}{(change/prior*100).toFixed(2)}%)</span></div>
    <div className="fd-kline-legend"><span><i className="fd-candle-key hollow"/>阳线</span><span><i className="fd-candle-key solid"/>阴线</span>{trades.length>0&&<label><input type="checkbox" checked={showTrades} onChange={event=>setShowTrades(event.target.checked)}/>交易标记 · {trades.length} 笔</label>}{averages&&<label><input type="checkbox" checked={showMA} onChange={event=>setShowMA(event.target.checked)}/>显示均线</label>}{lines.map(line=><span key={line.name}><i className={`fd-ma-key ${line.dashed?'dashed':''}`} style={{borderColor:line.color}}/>{line.name}{line.values[focused]!==null&&<b>{num(line.values[focused]!)}</b>}</span>)}</div>
    <svg ref={svgRef} className={`fd-kline-svg ${dragging?'dragging':''}`} viewBox="0 0 952 322" role={trades.length?'group':'img'} aria-label={`${symbol} ${periodLabel(period)}开高低收K线图，可用滚轮或按钮缩放、拖动平移`} tabIndex={0}
      onKeyDown={event=>{if(['ArrowLeft','ArrowRight','+','=','-','Home','End'].includes(event.key)){event.preventDefault();if(event.key==='ArrowLeft')pan(-Math.max(1,Math.floor(view.count/5)));else if(event.key==='ArrowRight')pan(Math.max(1,Math.floor(view.count/5)));else if(event.key==='-')zoom(1.4);else if(event.key==='Home')setRange(fitCandleRange(bars.length,0,view.count));else if(event.key==='End')setRange(fitCandleRange(bars.length,bars.length-view.count,view.count));else zoom(1/1.4);}}}
      onPointerDown={event=>{if(event.button!==0)return;drag.current={clientX:event.clientX,range:view,pointerId:event.pointerId};svgRef.current?.setPointerCapture(event.pointerId);setDragging(true);}}
      onPointerUp={finishDrag} onPointerCancel={finishDrag} onLostPointerCapture={()=>{drag.current=null;setDragging(false);}}
      onPointerLeave={()=>{if(!drag.current)setHover(null);}}
      onPointerMove={event=>{
        const box=event.currentTarget.getBoundingClientRect();
        if(drag.current){const delta=-(event.clientX-drag.current.clientX)/(box.width*width/952)*drag.current.range.count;setRange(panCandleRange(bars.length,drag.current.range,delta));setHover(null);}
        else setHover(view.start+Math.max(0,Math.min(view.count-1,Math.floor(((event.clientX-box.left)/box.width*952-left)/step))));
      }}>
      <title>{`${symbol} ${periodLabel(period)}K线：${barLabel(visible[0])} 至 ${barLabel(visible.at(-1)!)}。青绿阳线，红色阴线。`}</title>
      {[0,1,2,3,4].map(i=>{const price=low+(high-low)*i/4;return <g key={i}><line x1={left} x2={left+width} y1={y(price)} y2={y(price)} stroke="var(--fd-line)" strokeOpacity=".65"/><text x={left+width+12} y={y(price)+4} fill="var(--fd-muted)" fontSize="11">{num(price)}</text></g>;})}
      {[0,.25,.5,.75,1].map(t=><line key={t} x1={left+width*t} x2={left+width*t} y1={top} y2={hasVolume?284:bottom} stroke="var(--fd-line)" strokeOpacity=".35"/>)}
      {overview.map(({bar:candle,start,end})=>{const index=(start+end)/2,rising=candle.close>=candle.open,color=rising?'var(--fd-up)':'var(--fd-down)',bodyWidth=Math.max(.5,Math.min(13,step*(end-start+1)*.68)),bodyY=Math.min(y(candle.open),y(candle.close)),bodyHeight=Math.max(1,Math.abs(y(candle.open)-y(candle.close)));return <g key={candle.index} className={`fd-candle ${rising?'hollow':'solid'}`}><title>{`${barLabel(candle)} 开${candle.open} 高${candle.high} 低${candle.low} 收${candle.close}`}</title><line x1={x(index)} x2={x(index)} y1={y(candle.high)} y2={y(candle.low)} stroke={color} strokeWidth="1"/><rect x={x(index)-bodyWidth/2} y={bodyY} width={bodyWidth} height={bodyHeight} fill={color} stroke={color} strokeWidth="1"/>{hasVolume&&<rect x={x(index)-bodyWidth/2} y={282-(candle.volume??0)/volumeMax*36} width={bodyWidth} height={(candle.volume??0)/volumeMax*36} fill={color} fillOpacity=".35"/>}</g>;})}
      {lines.map(line=><path key={line.name} d={linePath(line.values)} stroke={line.color} strokeWidth="1.2" strokeDasharray={line.dashed?'5 4':undefined} fill="none"/>)}
      {visibleEvents.map(event=>{
        const entry=event.kind==='entry',label=entry?event.trade.side===1?'开多':'开空':event.trade.reason==='保护止损'?'止损':'平仓';
        const color=entry?(event.trade.side===1?'var(--fd-up)':'var(--fd-down)'):'var(--fd-accent)';
        const selected=focus?.tradeId===event.trade.id,px=x(event.index-view.start)+(entry?-1:1)*Math.min(step,20)*.18;
        const candle=bars[event.index],py=Math.max(top+10,Math.min(bottom-10,entry?y(candle.low)+13:y(candle.high)-13));
        const caption=`交易 #${event.trade.id} ${label} · ${barLabel(candle)} · ${num(event.price)}`;
        const select=()=>onSelectTrade?.(event.trade.id,event.kind);
        return <g key={`${event.trade.id}-${event.kind}`} className={`fd-trade-marker ${selected?'selected':''}`} data-trade-id={event.trade.id} data-trade-event={event.kind} role="button" tabIndex={0} aria-label={caption} aria-pressed={selected} onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();select();}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();select();}}}>
          <title>{`${caption}。${entry?event.trade.entryReason:event.trade.reason}`}</title><line x1={px} x2={x(event.index-view.start)} y1={py} y2={y(event.price)} stroke={color} strokeOpacity=".65" strokeDasharray="2 2"/><circle cx={px} cy={py} r="10" fill="transparent"/>{selected&&<circle cx={px} cy={py} r="9" fill="var(--fd-panel)" stroke="var(--fd-ink)"/>}<path d={entry?`M${px},${py-5} l5,9 h-10 Z`:`M${px},${py-5} l5,5 -5,5 -5,-5 Z`} fill={color}/>{(selected||step>22)&&<text x={px} y={entry?py+17:py-10} textAnchor="middle" fill={color} fontSize="10">{label} #{event.trade.id}</text>}
        </g>;
      })}
      {hasVolume&&<><line x1={left} x2={left+width} y1="240" y2="240" stroke="var(--fd-line)"/><text x={left+width+12} y="258" fill="var(--fd-muted)" fontSize="10">成交量</text></>}
      {[0,.25,.5,.75,1].map(t=>{const index=Math.round(t*(view.count-1)),candle=visible[index];return <text key={t} x={x(index)} y={hasVolume?307:262} textAnchor={t===0?'start':t===1?'end':'middle'} fill="var(--fd-muted)" fontSize="11">{candle.datetime?(visible[0].date===visible.at(-1)!.date?candle.datetime.slice(11,16):`${candle.date!.slice(5)} ${candle.datetime.slice(11,16)}`):candle.date?.slice(5)??`D${candle.day}`}</text>;})}
      {hover!==null&&!dragging&&<g><line x1={x(focused-view.start)} x2={x(focused-view.start)} y1={top} y2={hasVolume?284:bottom} stroke="var(--fd-muted)" strokeDasharray="3 3"/><line x1={left} x2={left+width} y1={y(bar.close)} y2={y(bar.close)} stroke="var(--fd-muted)" strokeDasharray="3 3"/></g>}
      {latestVisible&&latest&&<g data-price="latest"><line x1={left} x2={left+width} y1={y(latest.close)} y2={y(latest.close)} stroke={latestColor} strokeDasharray="3 3"/><rect x={left+width} y={y(latest.close)-10} width="86" height="20" rx="2" fill={latestColor}/><text x={left+width+43} y={y(latest.close)+4} textAnchor="middle" fill="#071615" fontSize="11" fontWeight="600">{num(latest.close)}</text></g>}
    </svg>
    <div className="fd-kline-navigator"><button className="fd-kline-tool" aria-label="向前查看K线" disabled={view.start===0} onClick={()=>pan(-Math.max(1,Math.floor(view.count/3)))}><ChevronLeft size={14}/></button><input type="range" aria-label="K线可视区间起点" min="0" max={Math.max(0,bars.length-view.count)} step="1" value={view.start} disabled={view.count>=bars.length} onChange={event=>{setRange(fitCandleRange(bars.length,Number(event.target.value),view.count));setHover(null);}}/><button className="fd-kline-tool" aria-label="向后查看K线" disabled={view.start+view.count>=bars.length} onClick={()=>pan(Math.max(1,Math.floor(view.count/3)))}><ChevronRight size={14}/></button></div>
    <div className="fd-kline-foot"><span>{barLabel(visible[0])} — {barLabel(visible.at(-1)!)} · 共 {bars.length} 根</span><span>{overview.length<visible.length?'概览按 OHLC 聚合显示 · 原数据不变 · 放大查看逐根':'滚轮缩放 · 拖动平移 · 悬停查看 OHLC'}</span></div>
  </section>;
}
