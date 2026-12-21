// @ts-expect-error Node.js 24 native strip-types tests require an explicit .ts extension.
import {configError,demoBars,runDemoBacktest} from './futures-demo.ts';
import type {DemoConfig,DemoResult} from './futures-demo';

// Increment whenever the signal, execution or accounting model changes.
export const BACKTEST_ENGINE_VERSION='demo-engine/3.0.0';
export const RUN_STORAGE_KEY='futures-lab.backtests.v1';
export const MAX_SAVED_RUNS=50,MAX_PARAMETER_COMBINATIONS=100;
export type ParameterKey='fast'|'slow'|'stop'|'gridStep'|'entryFast'|'entrySlow'|'pullbackPct';
export type ParameterRange={key:ParameterKey;enabled:boolean;from:number;to:number;step:number};
export type TradeFocus={tradeId:number;kind:'entry'|'exit';revision:number};
export const PARAMETER_SPECS={fast:{label:'快均线',min:2,max:119,integer:true},slow:{label:'慢均线',min:3,max:120,integer:true},stop:{label:'止损参数',min:.5,max:6,integer:false},gridStep:{label:'网格间距 (%)',min:.2,max:5,integer:false},entryFast:{label:'1分钟入场快线',min:2,max:119,integer:true},entrySlow:{label:'1分钟入场慢线',min:3,max:120,integer:true},pullbackPct:{label:'20分钟回调容差 (%)',min:0,max:5,integer:false}} as const;
export function defaultParameterRanges(c:DemoConfig):ParameterRange[]{
  if(c.mtf?.enabled)return [{key:'entryFast',enabled:true,from:Math.max(2,c.mtf.entryFast-1),to:Math.min(119,c.mtf.entryFast+1),step:1},{key:'entrySlow',enabled:true,from:Math.max(3,c.mtf.entrySlow-2),to:Math.min(120,c.mtf.entrySlow+2),step:2},{key:'pullbackPct',enabled:false,from:.1,to:.5,step:.2}];
  return c.template==='trend'?[
    {key:'fast',enabled:true,from:Math.max(2,c.fast-4),to:Math.min(119,c.fast+4),step:4},
    {key:'slow',enabled:true,from:Math.max(3,c.slow-10),to:Math.min(120,c.slow+10),step:10},
    {key:'stop',enabled:false,from:1.5,to:3,step:.5},
  ]:[{key:'gridStep',enabled:true,from:.5,to:1.5,step:.5},{key:'stop',enabled:true,from:1.5,to:3,step:.5}];
}
export function parameterPlan(base:DemoConfig,ranges:ParameterRange[]){
  const error=configError(base);if(error)throw Error(error);
  if(!Array.isArray(ranges)||ranges.length>4)throw Error('参数范围格式错误');
  const allowed=base.mtf?.enabled?['entryFast','entrySlow','pullbackPct','stop']:base.template==='trend'?['fast','slow','stop']:['gridStep','stop'];
  const axes=ranges.filter(r=>r.enabled);if(!axes.length)throw Error('至少启用一个比较参数');
  if(new Set(axes.map(r=>r.key)).size!==axes.length)throw Error('比较参数不能重复');
  let requested=1;
  const values=axes.map(r=>{
    const spec=PARAMETER_SPECS[r.key];
    if(!spec||!allowed.includes(r.key))throw Error('比较参数不适用于当前策略');
    if(![r.from,r.to,r.step].every(Number.isFinite)||r.step<=0||r.from>r.to)throw Error(`${spec.label}：起点不能大于终点，步长须大于 0`);
    if(r.from<spec.min||r.to>spec.max||spec.integer&&![r.from,r.to,r.step].every(Number.isInteger))throw Error(`${spec.label}：须在 ${spec.min}—${spec.max} 范围内${spec.integer?'，且使用整数':''}`);
    const count=Math.floor((r.to-r.from)/r.step+1e-9)+1;requested*=count;
    if(requested>MAX_PARAMETER_COMBINATIONS)throw Error(`组合过多，每次最多 ${MAX_PARAMETER_COMBINATIONS} 组，请增大步长或缩小范围`);
    return Array.from({length:count},(_,i)=>Number((r.from+i*r.step).toFixed(8)));
  });
  let configs:DemoConfig[]=[{...base}];
  axes.forEach((r,i)=>{configs=configs.flatMap(c=>values[i].map(value=>['entryFast','entrySlow','pullbackPct'].includes(r.key)?{...c,mtf:{...c.mtf!,[r.key]:value}}:{...c,[r.key]:value}));});
  configs=configs.filter(c=>!configError(c));
  if(!configs.length)throw Error('没有有效组合，请确保快均线小于慢均线');
  return {configs,requested,skipped:requested-configs.length};
}

const canonical=(value:unknown):string=>{
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value!==null&&typeof value==='object')return '{'+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
  if(typeof value==='number'&&!Number.isFinite(value))throw Error('记录中包含无效数字');
  return JSON.stringify(value);
};
async function digest(value:unknown){
  if(!globalThis.crypto?.subtle)throw Error('当前浏览器不支持样本校验，请使用 HTTPS 或本机地址');
  const data=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(value)));
  return Array.from(new Uint8Array(data),b=>b.toString(16).padStart(2,'0')).join('');
}
const resultPayload=(r:DemoResult)=>({config:r.config,trades:r.trades,curve:r.curve,balance:r.balance,returnPct:r.returnPct,maxDrawdown:r.maxDrawdown,winRate:r.winRate,fees:r.fees,rejected:r.rejected,exposure:r.exposure,blocked:r.blocked,openLots:r.openLots,settlements:r.settlements,daily:r.daily});
export type SavedRun={
  schema:1;id:string;name:string;createdAt:string;engineVersion:string;config:DemoConfig;
  dataHash:string;resultHash:string;source:{contract:string;range:string;count:number;provider:string};
  summary:{balance:number;returnPct:number;maxDrawdown:number;winRate:number;fees:number;trades:number};
};
export async function createSavedRun(result:DemoResult,name:string):Promise<SavedRun>{
  const [dataHash,resultHash]=await Promise.all([digest(demoBars(result.config)),digest(resultPayload(result))]);
  return {schema:1,id:crypto.randomUUID(),name:name.trim().slice(0,80)||`${result.source.contract} · ${result.label}`,createdAt:new Date().toISOString(),engineVersion:BACKTEST_ENGINE_VERSION,config:structuredClone(result.config),dataHash,resultHash,source:{contract:result.source.contract,range:result.source.range,count:result.bars.length,provider:result.source.provider},summary:{balance:result.balance,returnPct:result.returnPct,maxDrawdown:result.maxDrawdown,winRate:result.winRate,fees:result.fees,trades:result.trades.length}};
}
export function validateSavedRun(value:unknown):SavedRun{
  if(!value||typeof value!=='object')throw Error('回测记录格式错误');
  const r=value as SavedRun;
  if(r.schema!==1||typeof r.id!=='string'||r.id.length>100||!r.id||typeof r.name!=='string'||!r.name.trim()||r.name.length>80||typeof r.createdAt!=='string'||!Number.isFinite(Date.parse(r.createdAt))||typeof r.engineVersion!=='string'||r.engineVersion.length>80)throw Error('回测记录版本或标识无效');
  if(!r.config||typeof r.config!=='object')throw Error('回测参数缺失');
  const keys=Object.keys(configKeyConfigTemplate);
  if(Object.keys(r.config).some(k=>!keys.includes(k)))throw Error('回测记录包含未知参数');
  if(!['symbol','period','template','direction','capital','lots','fast','slow','atr','rsi','stop','marginLimit','fee','slippage','gridStep'].every(k=>Object.hasOwn(r.config,k)))throw Error('回测参数不完整');
  if(!['AU','RB','SC'].includes(r.config.symbol)||typeof r.config.atr!=='boolean'||typeof r.config.rsi!=='boolean'||!['period','capital','lots','fast','slow','stop','marginLimit','fee','slippage','gridStep'].every(k=>Number.isFinite(r.config[k as 'period']))||configError(r.config,false))throw Error('回测参数无效');
  if(!/^[a-f0-9]{64}$/.test(r.dataHash)||!/^[a-f0-9]{64}$/.test(r.resultHash))throw Error('回测记录缺少有效指纹');
  if(!r.source||!['contract','range','provider'].every(k=>typeof r.source[k as 'contract']==='string'&&r.source[k as 'contract'].length<500)||!Number.isInteger(r.source.count)||r.source.count<1)throw Error('回测样本信息无效');
  if(!r.summary||!['balance','returnPct','maxDrawdown','winRate','fees','trades'].every(k=>Number.isFinite(r.summary[k as 'balance']))||!Number.isInteger(r.summary.trades)||r.summary.trades<0)throw Error('回测摘要无效');
  return JSON.parse(JSON.stringify(r)) as SavedRun;
}
const configKeyConfigTemplate={mtf:0,dataId:0,execution:0,dataset:0,symbol:0,period:0,template:0,direction:0,capital:0,lots:0,fast:0,slow:0,atr:0,rsi:0,stop:0,marginLimit:0,fee:0,slippage:0,gridStep:0};
export function parseSavedRun(text:string):SavedRun{
  if(text.length>32000)throw Error('记录文件过大，每条最多 32 KB');
  return validateSavedRun(JSON.parse(text));
}
type RunStorage=Pick<Storage,'getItem'|'setItem'>;
export function readSavedRuns(storage:RunStorage):SavedRun[]{
  const raw=storage.getItem(RUN_STORAGE_KEY);if(!raw)return [];
  if(raw.length>1600000)throw Error('回测记录过大，原内容已保留');
  let values:unknown;try{values=JSON.parse(raw);}catch{throw Error('回测记录无法读取，原内容已保留，未覆盖');}
  if(!Array.isArray(values)||values.length>MAX_SAVED_RUNS)throw Error('回测记录格式错误，原内容已保留');
  return values.map(validateSavedRun);
}
export function persistSavedRun(storage:RunStorage,record:SavedRun){
  const validated=validateSavedRun(record),previous=readSavedRuns(storage);
  const existing=previous.find(r=>r.id===validated.id);
  if(existing){if(canonical(existing)!==canonical(validated))throw Error('同编号记录内容冲突，原记录已保留');return previous;}
  if(previous.length>=MAX_SAVED_RUNS)throw Error(`已保存 ${MAX_SAVED_RUNS} 条记录，请先导出保留；未覆盖旧记录`);
  const next=[validated,...previous];storage.setItem(RUN_STORAGE_KEY,JSON.stringify(next));return next;
}
export async function replaySavedRun(value:SavedRun):Promise<DemoResult>{
  const record=validateSavedRun(value);
  if(record.engineVersion!==BACKTEST_ENGINE_VERSION)throw Error(`引擎版本不同（记录 ${record.engineVersion}，当前 ${BACKTEST_ENGINE_VERSION}），未覆盖原记录`);
  const bars=demoBars(record.config);
  if(await digest(bars)!==record.dataHash)throw Error('样本指纹不一致，无法按原数据复现，原记录已保留');
  const result=runDemoBacktest(record.config);
  if(canonical(record.source)!==canonical({contract:result.source.contract,range:result.source.range,count:result.bars.length,provider:result.source.provider}))throw Error('样本来源信息不一致，原记录已保留');
  if(await digest(resultPayload(result))!==record.resultHash||canonical(record.summary)!==canonical({balance:result.balance,returnPct:result.returnPct,maxDrawdown:result.maxDrawdown,winRate:result.winRate,fees:result.fees,trades:result.trades.length}))throw Error('重新计算结果与原记录不一致，原记录已保留');
  return result;
}
