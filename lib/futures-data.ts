/** Immutable, local historical snapshots. No network or broker client. */
import type {DemoBar,DemoDataInfo,DemoSymbol} from './futures-demo';

export type HistoryRow={datetime:string;open:number;high:number;low:number;close:number;volume?:number;turnover?:number;tradingDay?:string;settle?:number;upper?:number;lower?:number};
export type HistoryInput={contract:string;symbol:DemoSymbol;period:number;timestamp:'open'|'close';provider:string;rows:unknown[]};
export type HistorySnapshot={schema:1;id:string;contract:string;symbol:DemoSymbol;exchange:string;period:number;timestamp:'close';originalTimestamp:'open'|'close';provider:string;createdAt:string;rows:HistoryRow[];quality:{duplicates:number;reordered:boolean;zeroVolume:number;missingVolume:number;missingTradingDay:number;settlements:number;gaps:number;notes:string[]}};
export type HistorySummary=Omit<HistorySnapshot,'rows'> & {count:number;start:string;end:string};
export const MAX_HISTORY_ROWS=100000,MAX_HISTORY_BYTES=24000000;
const registry=new Map<string,HistorySnapshot>();
const clone=<T>(v:T):T=>structuredClone(v);
const contracts={RB:/^RB\d{3,4}$/i,AU:/^AU\d{3,4}$/i,SC:/^SC\d{3,4}$/i};
export function historyTime(value:unknown){
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d)?$/.test(value))throw Error('时间须为北京时间 YYYY-MM-DD HH:mm:ss，不接受模糊时区');
  const text=value.replace('T',' ').padEnd(19,':00'),at=Date.parse(text.replace(' ','T')+'Z');
  if(!Number.isFinite(at)||new Date(at).toISOString().slice(0,19).replace('T',' ')!==text)throw Error('存在无效日期或时间');
  return {at,text};
}
const clock=(at:number)=>new Date(at).toISOString().slice(0,19).replace('T',' ');
const number=(v:unknown,name:string,positive=false)=>{if(typeof v!=='number'||!Number.isFinite(v)||(positive?v<=0:v<0))throw Error(`${name}须为有效${positive?'正':'非负'}数`);return v;};
function normalize(input:HistoryInput){
  if(!input||!Object.hasOwn(contracts,input.symbol)||typeof input.contract!=='string'||!contracts[input.symbol].test(input.contract))throw Error('请选择已支持的具体合约（RB/AU/SC），不能用主连代替可交易合约');
  if(![1,5,15,20,30,60,1440].includes(input.period)||!['open','close'].includes(input.timestamp))throw Error('周期或时间戳口径无效');
  if(typeof input.provider!=='string'||!input.provider.trim()||input.provider.length>200||!Array.isArray(input.rows)||!input.rows.length||input.rows.length>MAX_HISTORY_ROWS)throw Error(`来源必填，每份样本须为 1—${MAX_HISTORY_ROWS} 根`);
  const rows:HistoryRow[]=input.rows.map((value,index)=>{
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error(`第 ${index+1} 行格式无效`);
    const r=value as Record<string,unknown>,t=historyTime(r.datetime),datetime=input.timestamp==='open'&&input.period!==1440?clock(t.at+input.period*60000):t.text;
    const row:HistoryRow={datetime,open:number(r.open,'开盘价',true),high:number(r.high,'最高价',true),low:number(r.low,'最低价',true),close:number(r.close,'收盘价',true)};
    if(row.high<Math.max(row.open,row.close)||row.low>Math.min(row.open,row.close)||row.high<row.low)throw Error(`第 ${index+1} 行 OHLC 高低价冲突`);
    for(const k of ['volume','turnover','settle','upper','lower'] as const)if(r[k]!==undefined&&r[k]!==null&&r[k]!=='')row[k]=number(r[k],k,k!=='volume'&&k!=='turnover');
    if(r.tradingDay!==undefined&&r.tradingDay!==''){
      if(typeof r.tradingDay!=='string'||!/^\d{4}-\d\d-\d\d$/.test(r.tradingDay))throw Error('交易日须为 YYYY-MM-DD；夜盘不能直接使用自然日期');
      historyTime(r.tradingDay+' 00:00:00');row.tradingDay=r.tradingDay;
    }
    if(row.upper!==undefined&&row.high>row.upper+1e-7||row.lower!==undefined&&row.low<row.lower-1e-7||row.upper!==undefined&&row.lower!==undefined&&row.lower>=row.upper)throw Error('行情超出提供的涨跌停范围');
    return row;
  });
  const reordered=rows.some((r,i)=>i>0&&r.datetime<rows[i-1].datetime);rows.sort((a,b)=>a.datetime.localeCompare(b.datetime));
  const unique:HistoryRow[]=[];let duplicates=0;
  for(const row of rows){if(unique.at(-1)?.datetime===row.datetime){if(JSON.stringify(unique.at(-1))!==JSON.stringify(row))throw Error(`同一时间 ${row.datetime} 存在冲突行情，未覆盖`);duplicates++;}else unique.push(row);}
  const gaps=unique.reduce((n,r,i)=>n+(i>0&&r.datetime.slice(0,10)===unique[i-1].datetime.slice(0,10)&&historyTime(r.datetime).at-historyTime(unique[i-1].datetime).at>input.period*60000?1:0),0);
  const quality={duplicates,reordered,zeroVolume:unique.filter(r=>r.volume===0).length,missingVolume:unique.filter(r=>r.volume===undefined).length,missingTradingDay:unique.filter(r=>!r.tradingDay).length,settlements:unique.filter(r=>r.settle!==undefined).length,gaps,notes:['北京时间；分钟时间统一为收盘时刻；日线保留原时间。','不补造缺失行情；时间间隔包含休市，尚非完整交易日历。','K线不含真实盘口和排队信息，不能据此验证逐笔成交。']};
  if(quality.missingTradingDay)quality.notes.push('部分或全部记录缺少柜台交易日，不能据此认定平今平昨和每日结算。');
  return {contract:input.contract.toUpperCase(),symbol:input.symbol,exchange:input.symbol==='SC'?'INE':'SHFE',period:input.period,timestamp:'close' as const,originalTimestamp:input.timestamp,provider:input.provider.trim(),rows:unique,quality};
}
const canonical=(value:unknown):string=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':value!==null&&typeof value==='object'?'{'+Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}':JSON.stringify(value);
async function fingerprint(value:unknown){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(value)));return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');}
export async function createHistorySnapshot(input:HistoryInput):Promise<HistorySnapshot>{const data=normalize(input);return {schema:1,id:await fingerprint(data),createdAt:new Date().toISOString(),...data};}
export async function registerHistorySnapshot(value:HistorySnapshot){
  if(!value||value.schema!==1||!/^[a-f0-9]{64}$/.test(value.id)||!Number.isFinite(Date.parse(value.createdAt))||!value.quality||!['duplicates','zeroVolume','missingVolume','missingTradingDay','settlements','gaps'].every(k=>Number.isInteger(value.quality[k as 'duplicates'])&&value.quality[k as 'duplicates']>=0)||typeof value.quality.reordered!=='boolean'||!Array.isArray(value.quality.notes)||value.quality.notes.length>20||value.quality.notes.some(s=>typeof s!=='string'||s.length>500))throw Error('历史快照格式无效');
  // Verify the exact normalized payload, preserving the original source timestamp convention.
  const normalized=normalize({...value,timestamp:'close'});
  if(canonical(normalized.rows)!==canonical(value.rows)||normalized.contract!==value.contract||normalized.exchange!==value.exchange||value.timestamp!=='close'||!['open','close'].includes(value.originalTimestamp))throw Error('历史快照未规范化');
  const {schema,id,createdAt,...payload}=value;
  if(await fingerprint(payload)!==id)throw Error('历史数据指纹不一致，未加载');
  registry.set(id,clone(value));return clone(value);
}
export const getHistorySnapshot=(id?:string)=>id&&registry.has(id)?clone(registry.get(id)!):undefined;
export const listHistorySnapshots=()=>[...registry.values()].map(historySummary);
export const getHistorySummary=(id?:string)=>id&&registry.has(id)?historySummary(registry.get(id)!):undefined;
export const historySummary=(snapshot:HistorySnapshot):HistorySummary=>{const {rows,...metadata}=snapshot;return clone({...metadata,count:rows.length,start:rows[0].datetime,end:rows.at(-1)!.datetime});};
export function historyBars(id:string):DemoBar[]{
  const snapshot=registry.get(id);if(!snapshot)throw Error('该本地历史快照尚未加载，请从数据中心载入匹配指纹的样本');
  let day=0,last='';return snapshot.rows.map((row,index)=>{const date=row.datetime.slice(0,10),key=row.tradingDay??date;if(key!==last){day++;last=key;}return {...row,index,day,date,session:0,minute:Number(row.datetime.slice(11,13))*60+Number(row.datetime.slice(14,16))};});
}
export function historyInfo(id:string):DemoDataInfo{
  const s=registry.get(id);if(!s)throw Error('本地历史快照尚未加载');const q=s.quality;
  return {kind:'historical',title:`${s.contract} · 本地历史快照`,contract:s.contract,range:`${s.rows[0].datetime} — ${s.rows.at(-1)!.datetime}`,count:s.rows.length,days:new Set(s.rows.map(r=>r.tradingDay??r.datetime.slice(0,10))).size,coverage:`${s.rows.length.toLocaleString()} 根 · ${s.period} 分钟`,quality:`去重 ${q.duplicates} 根；零成交量 ${q.zeroVolume} 根；缺交易日 ${q.missingTradingDay} 根；结算记录 ${q.settlements} 根`,provider:s.provider,fetchedAt:s.createdAt,start:s.rows[0].datetime,end:s.rows.at(-1)!.datetime};
}
/** Strict CSV import; quoted cells and CRLF supported, no eval or spreadsheet formulas. */
export function parseHistoryCsv(text:string):unknown[]{
  if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_HISTORY_BYTES)throw Error('CSV 文件过大');
  text=text.replace(/^\uFEFF/,'');
  const table:string[][]=[];let row:string[]=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else if(!quoted&&cell!=='')throw Error('CSV 引号格式错误');else quoted=!quoted;}else if(!quoted&&(c===','||c==='\n'||c==='\r')){row.push(cell);cell='';if(c!==','){if(c==='\r'&&text[i+1]==='\n')i++;if(row.some(v=>v.trim()))table.push(row);row=[];}}else cell+=c;}
  if(quoted)throw Error('CSV 引号未闭合');row.push(cell);if(row.some(v=>v.trim()))table.push(row);
  const aliases:Record<string,string>={datetime:'datetime',date:'datetime',时间:'datetime',日期:'datetime',open:'open',open_price:'open',开盘:'open',high:'high',high_price:'high',最高:'high',low:'low',low_price:'low',最低:'low',close:'close',close_price:'close',收盘:'close',volume:'volume',成交量:'volume',turnover:'turnover',成交额:'turnover',trading_day:'tradingDay',tradingDay:'tradingDay',交易日:'tradingDay',settle:'settle',settlement_price:'settle',结算价:'settle',upper:'upper',limit_up:'upper',涨停价:'upper',lower:'lower',limit_down:'lower',跌停价:'lower'};
  const header=table.shift()?.map((v,i)=>{const key=(i===0?v.replace(/^\uFEFF/,''):v).trim();return Object.hasOwn(aliases,key)?aliases[key]:'';})??[];
  if(!['datetime','open','high','low','close'].every(k=>header.includes(k))||new Set(header.filter(Boolean)).size!==header.filter(Boolean).length)throw Error('CSV 需要唯一的 datetime/open/high/low/close 表头');
  return table.map((values,index)=>{if(values.length!==header.length)throw Error(`CSV 第 ${index+2} 行列数不匹配`);const r:Record<string,unknown>={};header.forEach((k,i)=>{const value=values[i].trim();if(!k||!value)return;if(k==='datetime')r[k]=value.length===10?value+' 15:00:00':value;else r[k]=k==='tradingDay'?value:Number(value);});return r;});
}
