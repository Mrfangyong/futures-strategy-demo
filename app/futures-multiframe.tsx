import {useMemo} from 'react';
import {analyzeMultiFrame,DEFAULT_MULTI_FRAME} from '../lib/futures-multiframe';
import type {MultiFrameConfig,MultiFrameAnalysis} from '../lib/futures-multiframe';
import type {DemoBar,DemoConfig} from '../lib/futures-demo';

export function MultiFrameSettings({config,busy,onChange}:{config:DemoConfig;busy:boolean;onChange:(mtf:MultiFrameConfig)=>void}){
  const m=config.mtf??DEFAULT_MULTI_FRAME;
  return <div className="fd-mtf-settings"><label className="fd-mtf-toggle"><input type="checkbox" checked={m.enabled} disabled={busy} onChange={e=>onChange({...m,enabled:e.target.checked})}/><b>60 / 20 / 1 分钟联动示例</b></label><p className="fd-small">使用本地 1 分钟快照或 AU2702 的 1 分钟冻结样本，同源聚合趋势与回调；示例参数可修改，真实规则稍后在本地填写。</p>{m.enabled&&<><label className="fd-field"><span>方向来源</span><select value={m.directionMode} onChange={e=>onChange({...m,directionMode:e.target.value as MultiFrameConfig['directionMode']})}><option value="manual">人工选择方向，自动寻找进出场</option><option value="trend">60 分钟均线示例自动判断方向</option></select></label><div className="fd-field-pair">{(['trendFast','trendSlow','pullbackLength','entryFast','entrySlow','pullbackPct'] as const).map(key=><label className="fd-field" key={key}><span>{{trendFast:'60分钟快均线',trendSlow:'60分钟慢均线',pullbackLength:'20分钟回调均线',entryFast:'1分钟入场快线',entrySlow:'1分钟入场慢线',pullbackPct:'回调容差 %'}[key]}</span><input type="number" value={Number.isFinite(m[key])?m[key]:''} step={key==='pullbackPct'?.1:1} min={key==='pullbackPct'?0:2} max={key==='pullbackPct'?5:key==='entryFast'||key==='entrySlow'?120:30} onChange={e=>onChange({...m,[key]:e.target.value===''?NaN:Number(e.target.value)})}/></label>)}</div><label className="fd-mtf-toggle"><input type="checkbox" checked={m.useVwap} onChange={e=>onChange({...m,useVwap:e.target.checked})}/>分时均价参考过滤</label></>}</div>;
}
export function MultiFramePanel({bars,config,analysis}:{bars:DemoBar[];config:DemoConfig;analysis?:MultiFrameAnalysis}){
  const m=config.mtf??DEFAULT_MULTI_FRAME;
  const data=useMemo(()=>{
    if(analysis)return analysis;
    if(!m.enabled||bars.length===0||![m.trendFast,m.trendSlow,m.pullbackLength,m.entryFast,m.entrySlow].every(v=>Number.isInteger(v)&&v>=2))return null;
    return analyzeMultiFrame(bars,m,config.direction);
  },[analysis,bars,m,config.direction]);
  if(!m.enabled||!data)return null;
  const last=data.points.at(-1),recent=bars.slice(-240),reference=data.points.slice(-240);
  const all=[...recent.map(b=>b.close),...reference.flatMap(p=>p.vwap===null?[]:[p.vwap])],low=Math.min(...all),high=Math.max(...all),span=Math.max(.1,high-low),x=(i:number)=>20+i/Math.max(1,recent.length-1)*850,y=(v:number)=>20+(high-v)/span*150;
  const closePath=recent.map((b,i)=>`${i?'L':'M'}${x(i)},${y(b.close)}`).join(' ');
  let started=false;const referencePath=reference.map((p,i)=>{if(p.vwap===null){started=false;return '';}const path=`${started?'L':'M'}${x(i)},${y(p.vwap)}`;started=true;return path;}).join(' ');
  return <section className="fd-card fd-mtf-analysis" aria-label="三周期信号对齐"><div className="fd-card-heading"><h3>三周期判断与分时参考</h3><span className="fd-tag warning">可修改的示例规则</span></div><div className="fd-snapshot-fields"><span>60 分钟 · 趋势<b>{last?.trend===1?'均线偏多':last?.trend===-1?'均线偏空':'预热或均线持平'} · {m.directionMode==='manual'?'仅供参考，服从人工方向':'自动方向示例'}</b><small>最后收盘：{last?.trendAt||'不足完整周期'}</small></span><span>20 分钟 · 回调<b>MA{m.pullbackLength} · 容差 {m.pullbackPct}%</b><small>最后收盘：{last?.pullbackAt||'不足完整周期'}</small></span><span>1 分钟 · 入场<b>MA{m.entryFast}/{m.entrySlow} 交叉{m.useVwap?'＋分时过滤':''}</b><small>{last?.reason}</small></span></div><svg className="fd-intraday-svg" viewBox="0 0 952 198" role="img" aria-label="分钟收盘价与样本分时均价参考"><path d={closePath} stroke="var(--fd-ink)" strokeWidth="1.4" fill="none"/><path d={referencePath} stroke="var(--fd-accent)" strokeWidth="1.4" fill="none"/><text x="885" y="25" fill="var(--fd-muted)" fontSize="11">{high.toFixed(2)}</text><text x="885" y="173" fill="var(--fd-muted)" fontSize="11">{low.toFixed(2)}</text><text x="20" y="193" fill="var(--fd-muted)" fontSize="10">{recent[0]?.datetime?.slice(5,16)}</text><text x="870" y="193" textAnchor="end" fill="var(--fd-muted)" fontSize="10">{recent.at(-1)?.datetime?.slice(5,16)}</text></svg><p className="fd-research-note">白线：分钟收盘；黄线：收盘价按样本成交量加权的时段参考均价，成交量口径尚未核实，不冒充逐笔成交 VWAP。已获得完整 60 分钟 {data.hour.length} 根、20 分钟 {data.pullback.length} 根；排除不完整窗口 {data.droppedHour} / {data.droppedPullback} 个、未识别时段分钟 {data.unrecognized} 根。未使用未来或未收盘高周期；休市、缺口和预热不足时不产生入场信号。节假日、夜盘交易日归属须接入柜台日历进一步校验。</p></section>;
}
