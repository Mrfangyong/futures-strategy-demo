import {useEffect,useState} from 'react';
import {advanceStrategyReplay,newStrategyReplay,recoverStrategyReplay,replayControl,validateStrategyReplay} from '../lib/futures-replay';
import {executionFunds} from '../lib/futures-execution';
import {demoBars} from '../lib/futures-demo';
import {loadLocalHistory} from './futures-data';
import type {StrategyReplay,ReplayControlAction} from '../lib/futures-replay';
import type {DemoResult} from '../lib/futures-demo';

const KEY='futures-lab.strategy-replay.v1';
type State={replay:StrategyReplay|null;revision:number};
const money=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:2});
export function StrategyReplayWorkspace({standalone,report}:{standalone:boolean;report:DemoResult}){
  const [state,setState]=useState<State>({replay:null,revision:0}),[busy,setBusy]=useState(false),[auto,setAuto]=useState(false),[depth,setDepth]=useState(1),[message,setMessage]=useState('将当前回测参数部署到独立虚拟账户，逐根接收历史行情并自动执行策略。');
  const r=state.replay,s=r?.bundle.session,funds=s?executionFunds(s):null,canAdvance=s?.status==='ready'||s?.status==='halted'&&r?.stopTriggered&&s.connected&&s.reconciled;
  const read=async()=>{
    if(standalone){const raw=localStorage.getItem(KEY);if(!raw)return {replay:null,revision:0};if(raw.length>8000000)throw Error('回放检查点过大，原数据已保留');const parsed=JSON.parse(raw);validateStrategyReplay(parsed.replay);if(!Number.isInteger(parsed.revision)||parsed.revision<1)throw Error('回放检查点版本无效');return parsed as State;}
    const response=await fetch('/api/local/futures-replay'),data=await response.json();if(!response.ok)throw Error(data.error);
    if(data.replay?.config.dataset==='local-history')await loadLocalHistory(data.replay.config.dataId);return data as State;
  };
  useEffect(()=>{let mounted=true;void read().then(saved=>{if(!mounted)return;if(standalone&&saved.replay){saved={...saved,replay:recoverStrategyReplay(saved.replay),revision:saved.revision+1};localStorage.setItem(KEY,JSON.stringify(saved));}setState(saved);}).catch(e=>{if(mounted)setMessage(e.message);});return()=>{mounted=false;};},[standalone]);
  const dispatch=async(type:'create'|'advance'|'control',action?:ReplayControlAction,steps=1)=>{
    if(busy)return;setBusy(true);
    try{
      let next:State;
      if(standalone){const current=await read();if(type!=='create'&&current.revision!==state.revision){setState(current);throw Error('另一个标签页已更新回放，请重新核对');}
        if(type==='create'&&current.replay)localStorage.setItem(`${KEY}.run.${current.replay.id}`,JSON.stringify(current));
        const replay=type==='create'?newStrategyReplay(report.config,depth):type==='advance'?advanceStrategyReplay(current.replay!,steps):replayControl(current.replay!,action!);next={replay,revision:current.revision+1};localStorage.setItem(KEY,JSON.stringify(next));
      }else{const response=await fetch('/api/local/futures-replay',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'offline',type,id:r?.id,config:type==='create'?report.config:undefined,depth,expectedRevision:state.revision,action,steps})});const data=await response.json();if(!response.ok){if(response.status===409)setState(await read());throw Error(data.error);}next=data;}
      setState(next);setMessage(type==='create'?'已创建独立虚拟执行账户；历史回测资金与当前演练资金相互独立。':next.replay?.events.at(-1)?.message??'执行状态已更新');
    }catch(error){setAuto(false);setMessage((error as Error).message);}finally{setBusy(false);}
  };
  useEffect(()=>{if(!auto||busy||!r||r.finished||!canAdvance)return;const timer=setTimeout(()=>void dispatch('advance',undefined,20),600);return()=>clearTimeout(timer);},[auto,busy,state]);
  let positionLabel='尚未启动';try{if(r){const bar=demoBars(r.config)[r.cursor];positionLabel=bar?.datetime??bar?.date??`样本第 ${r.cursor+1} 根`;}}catch{positionLabel='请先载入对应历史快照';}
  const statuses={disconnected:'断线 · 等待恢复',reconciling:'查询核对中',ready:'执行就绪',paused:'暂停 · 待核对',halted:'停止新增开仓'};
  return <section className="fd-card fd-strategy-replay"><div className="fd-card-heading"><div><h3>策略自动执行 · 历史仿真</h3><span className="fd-tag warning">独立虚拟资金</span></div><span className="fd-tag neutral">{s?statuses[s.status]:'未创建'}</span></div><div className="fd-live-fields"><p>使用当前已运行回测的参数，在独立账户逐根接收行情。信号在收盘后生成，后续行情撮合；盘口为 K 线合成，可演练部分成交与在途委托，不代表真实 Tick 排队。</p><div className="fd-field-pair"><label className="fd-field"><span>每次合成盘口深度 · 手</span><input type="number" min="1" max="20" value={depth} disabled={busy} onChange={e=>setDepth(Number(e.target.value))}/></label><div className="fd-live-controls"><button className="fd-button" disabled={busy||auto||report.config.direction==='both'} onClick={()=>dispatch('create')}>使用当前回测参数创建执行回放</button></div></div>{report.config.direction==='both'&&<p className="fd-small">请先在模拟区人工选择“只做多”或“只做空”并运行回测，再创建执行回放。</p>}
    {r&&<><p className="fd-small">运行 {r.id.slice(0,8)} · {r.bundle.session.rules.contract} · MA {r.config.fast}/{r.config.slow} · {r.config.direction==='long'?'只做多':'只做空'} · {r.config.lots} 手 · 当前 {positionLabel} · {Math.max(0,r.cursor-r.first+1)} / {r.last-r.first+1} 根。{r.finished?'样本结束，持仓与委托保留。':''}</p><div className="fd-live-controls"><button className="fd-button" disabled={busy||r.finished||!canAdvance||auto} onClick={()=>dispatch('advance')}>推进 1 根并执行</button><button className="fd-button subtle" disabled={busy||r.finished||!canAdvance||auto} onClick={()=>dispatch('advance',undefined,100)}>推进 100 根</button><button className="fd-button" disabled={r.finished||!canAdvance} onClick={()=>setAuto(!auto)}>{auto?'暂停自动回放':'自动回放'}</button><button className="fd-button subtle" disabled={busy} onClick={()=>{setAuto(false);void dispatch('control',{type:'disconnect'});}}>模拟行情断线</button><button className="fd-button subtle" disabled={busy||s?.connected} onClick={()=>dispatch('control',{type:'connect'})}>重新连接</button><button className="fd-button subtle" disabled={busy||!s?.connected} onClick={()=>dispatch('control',{type:'reconcile'})}>核对账户 / 委托 / 成交</button><button className="fd-button subtle" disabled={busy} onClick={()=>{setAuto(false);void dispatch('control',{type:'pause'});}}>停止新增开仓</button><button className="fd-button subtle" disabled={busy||!s?.connected||!s?.reconciled||r.finished} onClick={()=>{setAuto(false);void dispatch('control',{type:'requestExit'});}}>请求平仓（仿真）</button><button className="fd-button subtle" disabled={busy||!s?.halted} onClick={()=>dispatch('control',{type:'resume'})}>核对后恢复</button></div>
    <div className="fd-snapshot-fields"><span>虚拟权益<b>¥{money(funds!.equity)}</b></span><span>可用 / 冻结<b>¥{money(funds!.available)} / {money(funds!.reserved)}</b></span><span>浮动盈亏 / 手续费<b>¥{money(funds!.floating)} / {money(s!.account.fees)}</b></span><span>持仓保证金 / 风险占比<b>¥{money(funds!.occupied)} / {money(funds!.riskPct)}%</b></span><span>持仓 / 待成交<b>{Object.values(s!.positions).reduce((n,p)=>n+p.lots,0)} 手 / {s!.orders.filter(o=>!['filled','cancelled','rejected'].includes(o.status)).reduce((n,o)=>n+o.lots-o.filled,0)} 手</b></span><span>保护止损<b>{r.stop===null?'—':money(r.stop)}{r.stopTriggered?' · 已触发，等待完成退出':''}</b></span></div>
    <div className="fd-table-scroll"><table className="fd-table"><thead><tr><th>最近委托</th><th>操作 / 数量</th><th>限价 / 已成</th><th>状态</th></tr></thead><tbody>{s!.orders.slice(-12).reverse().map(o=><tr key={o.id}><td>{o.id}<small>{o.signalId}</small></td><td>{o.side==='buy'?'买':'卖'} · {o.offset==='open'?'开仓':o.offset==='closeToday'?'平今':'平昨'} · {o.lots} 手</td><td>{money(o.price)} / {o.filled} 手</td><td>{o.status}</td></tr>)}</tbody></table></div><details className="fd-method"><summary>执行日志与模型边界</summary><p>同一盘口事件共享可成交数量；没有对手盘时等待。回放速度代表计算速度，与真实下单延迟无关。缺源交易日时不推断夜盘归属，平仓费按较高费率；没有实际结算价时不冒充日结。不会把回测末尾强行平仓结果搬到执行账户。本机重启后须重新连接核对。</p><ol className="fd-execution-log">{r.events.slice(-20).reverse().map((e,i)=><li key={i}><b>#{e.bar+1}</b><span>{e.message}</span></li>)}</ol></details></>}
    <p className="fd-feedback" role="status">{busy?'正在推进并保存执行检查点…':message}</p></div></section>;
}
