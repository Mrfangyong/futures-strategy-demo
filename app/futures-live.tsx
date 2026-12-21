import {useEffect,useState} from 'react';
import {executionAction,executionFunds,newExecutionBundle,recoverExecutionBundle,validateExecutionBundle} from '../lib/futures-execution';
import type {ExecutionAction,ExecutionBundle,ExecutionOffset,ExecutionSide} from '../lib/futures-execution';
import type {DemoResult} from '../lib/futures-demo';

const KEY='futures-lab.execution-drill.v1';
const statuses={disconnected:'已断开',reconciling:'等待核对',ready:'演练就绪',paused:'暂停 · 待核对',halted:'已停止新增委托'};
const orderStatuses={submitting:'提交中',working:'已受理',partial:'部分成交',filled:'全部成交',cancelPending:'撤单待确认',cancelled:'已撤销',rejected:'明确拒单',unknown:'结果未知'};
type Event={at:string;action:string;reason:string};
type NativeProbe={python:string;executable:string;versions:Record<string,string|null>;checks:{coreImportable:boolean;backtestImportable:boolean;ctpImportable:boolean};localData:{available:boolean;bars:{symbol:string;exchange:string;interval:string;count:number;start:string;end:string}[];tickSeries?:number}};
type Checkpoint={bundle:ExecutionBundle|null;revision:number;journal:Event[]};
const empty:Checkpoint={bundle:null,revision:0,journal:[]};
function readBrowser():Checkpoint{
  const raw=window.localStorage.getItem(KEY);if(!raw)return empty;
  if(raw.length>2000000)throw Error('执行检查点过大，原内容已保留');
  const parsed=JSON.parse(raw);validateExecutionBundle(parsed.bundle);
  if(!Number.isInteger(parsed.revision)||parsed.revision<0||!Array.isArray(parsed.journal)||parsed.journal.some((event:Event)=>typeof event.at!=='string'||typeof event.action!=='string'||typeof event.reason!=='string'))throw Error('执行检查点格式错误，未覆盖原内容');
  return parsed;
}
export default function FuturesLiveWorkspace({standalone,report}:{standalone:boolean;report:DemoResult}){
  const [checkpoint,setCheckpoint]=useState<Checkpoint>(empty),[busy,setBusy]=useState(false),[message,setMessage]=useState('先连接离线网关，再核对资金、持仓、委托与成交。');
  const [side,setSide]=useState<ExecutionSide>('buy'),[offset,setOffset]=useState<ExecutionOffset>('open'),[lots,setLots]=useState(1),[price,setPrice]=useState(880),[outcome,setOutcome]=useState<'accepted'|'rejected'|'timeout'>('accepted');
  const [nativeProbe,setNativeProbe]=useState<NativeProbe|null>(null),[nativeTest,setNativeTest]=useState(''),[bridgeBusy,setBridgeBusy]=useState(false);
  const [bridgeStatus,setBridgeStatus]=useState('真实 CTP / 文华适配器尚未配置，实盘未解锁。');
  useEffect(()=>{
    let active=true;
    if(standalone){
      try{const saved=readBrowser();if(saved.bundle){const recovered={...saved,bundle:recoverExecutionBundle(saved.bundle),revision:saved.revision+1};window.localStorage.setItem(KEY,JSON.stringify(recovered));setCheckpoint(recovered);}}
      catch(e){setMessage((e as Error).message);}
    }else{
      fetch('/api/local/futures-execution').then(async res=>{const data=await res.json();if(!res.ok)throw Error(data.error);if(active)setCheckpoint({...data,journal:data.journal.map((event:{created_at:string;action:string;reason:string})=>({at:event.created_at,action:event.action,reason:event.reason}))});}).catch(e=>{if(active)setMessage(`本机执行服务不可用：${e.message}`);});
    }
    return()=>{active=false;};
  },[standalone]);
  const dispatch=async(action:ExecutionAction)=>{
    if(busy)return;setBusy(true);
    try{
      let next:Checkpoint;
      if(standalone){
        const saved=readBrowser();if(saved.revision!==checkpoint.revision){setCheckpoint(saved);throw Error('其他标签页已更新执行状态，已载入最新检查点，请重新核对');}
        if(saved.journal.length>=2000)throw Error('演练日志已达上限，未覆盖旧检查点');
        const bundle=executionAction(saved.bundle??newExecutionBundle(),action);
        next={bundle,revision:saved.revision+1,journal:[{at:new Date().toISOString(),action:action.type,reason:bundle.session.reason},...saved.journal]};
        window.localStorage.setItem(KEY,JSON.stringify(next));
      }else{
        const res=await fetch('/api/local/futures-execution',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'offline',expectedRevision:checkpoint.revision,action})});const data=await res.json();
        if(!res.ok){if(res.status===409){const latest=await fetch('/api/local/futures-execution');if(latest.ok)setCheckpoint(await latest.json());}throw Error(data.error);}
        next={...data,journal:data.journal.map((event:{created_at:string;action:string;reason:string})=>({at:event.created_at,action:event.action,reason:event.reason}))};
      }
      setCheckpoint(next);setMessage(next.bundle?.session.reason??'操作完成');
    }catch(e){setMessage((e as Error).message);}finally{setBusy(false);}
  };
  const session=checkpoint.bundle?.session,funds=session?executionFunds(session):null;
  const lastFill=checkpoint.bundle&&Object.entries(checkpoint.bundle.broker.fills).at(-1);
  const lastOrder=session?.orders.at(-1);
  const submit=(signalId=`example:${crypto.randomUUID()}`)=>dispatch({type:'submit',signalId,side,offset,lots,price,outcome});
  const checkBridge=async()=>{
    if(standalone){setBridgeStatus('当前是 GitHub 静态页面，不能加载本机 CTP SDK。请在本机研究台配置并检查适配器。');return;}
    setBridgeBusy(true);
    try{const res=await fetch('/api/local/futures-execution/gateway-status');const data=await res.json();if(!res.ok)throw Error(data.error);const probe=data.probe;if(probe?.checks)setNativeProbe(probe);const details=probe?.packages?`Python ${probe.python}；核心${probe.checks?.coreImportable?'可加载':'未就绪'}；回测引擎${probe.checks?.backtestImportable?'可加载':'未就绪'}；CTP 网关${probe.checks?.ctpImportable?'可加载':'未就绪'}；认证字段 ${Object.values(probe.credentialFieldsPresent??{}).filter(Boolean).length}/7 已设置。`:(probe?.error??'');setBridgeStatus(`${details}${data.note}。后续接入条件：${data.requirements.join('；')}`);}catch(e){setBridgeStatus((e as Error).message);}finally{setBridgeBusy(false);}
  };
  const verifyNative=async()=>{
    if(standalone||bridgeBusy)return;setBridgeBusy(true);setNativeTest('正在调用本机 vn.py 原生回测引擎…');
    try{const res=await fetch('/api/local/futures-execution/vnpy-self-test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'offline'})});const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||'原生引擎自检失败');setNativeTest(`原生回测自检通过：${data.bars} 根合成样本、${data.fills} 笔模拟成交，期末持仓 ${data.finalPosition}${data.ctpGatewayRegistered?'；CTP 网关注册通过':''}；未登录交易柜台。`);}catch(e){setNativeTest((e as Error).message);}finally{setBridgeBusy(false);}
  };
  return <div className="fd-live-workspace" data-environment="live"><div className="fd-section-intro"><div><span className="fd-eyebrow">EXECUTION CONTROL</span><h2>实盘接入与执行演练</h2><p>人工选择方向，策略产生委托意图；网关核对与风控通过后才能执行。</p></div><span className="fd-tag warning">实盘未解锁</span></div>
    <div className="fd-live-banner"><div><h3>当前连接：{standalone?'浏览器离线演练':'本机离线网关 · SQLite 检查点'}</h3><p>以下资金、报价、合约参数、委托和成交均为演练。真实柜台未连接。未确认订单不会自动重报，重启不会按空仓继续运行。</p></div></div>
    <div className="fd-live-controls"><button className="fd-button" disabled={busy||!!session?.connected} onClick={()=>dispatch({type:'connect'})}>连接演练网关</button><button className="fd-button subtle" disabled={busy||!session?.connected} onClick={()=>dispatch({type:'reconcile'})}>查询并核对全部状态</button><button className="fd-button subtle" disabled={busy||!session} onClick={()=>dispatch({type:'disconnect'})}>模拟断线</button><button className="fd-button subtle" disabled={busy||!session} onClick={()=>dispatch({type:'restart'})}>模拟进程重启</button><button className="fd-button subtle" disabled={busy||!session} onClick={()=>dispatch({type:'pause'})}>停止新增委托</button><button className="fd-button subtle" disabled={busy||!session?.halted} onClick={()=>dispatch({type:'resume'})}>恢复演练</button></div>
    <p className="fd-feedback" role="status">{session?statuses[session.status]:'未建立执行会话'} · {message}</p>
    <div className="fd-metrics">{[['模拟账户余额',session?`¥${session.account.balance.toFixed(2)}`:'—'],['可用 / 在途冻结',funds?`¥${funds.available.toFixed(2)} / ${funds.reserved.toFixed(2)}`:'—'],['模拟持仓手数',session?String(Object.values(session.positions).reduce((n,b)=>n+b.lots,0)):'—'],['演练累计手续费',session?`¥${session.account.fees.toFixed(2)}`:'—']].map(([label,value])=><article className="fd-metric" key={label}><span>{label}</span><strong>{value}</strong></article>)}</div>
    <div className="fd-paper-layout"><section className="fd-card"><div className="fd-card-heading"><h3>方向与演练信号</h3><span className="fd-tag neutral">AU2702 · 具体合约</span></div><div className="fd-live-fields"><label className="fd-field"><span>人工开仓方向</span><select disabled={busy} value={session?.direction??'unset'} onChange={e=>{const direction=e.target.value as 'long'|'short';setSide(direction==='long'?'buy':'sell');void dispatch({type:'setDirection',direction});}}><option value="unset" disabled>请选择做多或做空</option><option value="long">只做多</option><option value="short">只做空</option></select></label><div className="fd-field-pair"><label className="fd-field"><span>委托买卖方向</span><select value={side} disabled={busy} onChange={e=>setSide(e.target.value as ExecutionSide)}><option value="buy">买入</option><option value="sell">卖出</option></select></label><label className="fd-field"><span>开平仓标识</span><select value={offset} disabled={busy} onChange={e=>setOffset(e.target.value as ExecutionOffset)}><option value="open">开仓</option><option value="closeToday">平今仓</option><option value="closeYesterday">平昨仓</option></select></label></div><div className="fd-field-pair"><label className="fd-field"><span>整数手数</span><input type="number" min="1" max="3" value={lots} onChange={e=>setLots(Number(e.target.value))}/></label><label className="fd-field"><span>演练限价 · 最小变动 0.02</span><input type="number" step=".02" value={price} onChange={e=>setPrice(Number(e.target.value))}/></label></div><label className="fd-field"><span>模拟报单结果</span><select disabled={busy} value={outcome} onChange={e=>setOutcome(e.target.value as typeof outcome)}><option value="accepted">明确受理，等待成交</option><option value="rejected">明确拒单</option><option value="timeout">客户端超时，结果未知</option></select></label><div className="fd-live-controls"><button className="fd-button" disabled={busy||session?.status!=='ready'} onClick={()=>submit()}>执行一条示例信号</button><button className="fd-button subtle" disabled={busy||!lastOrder} onClick={()=>submit(lastOrder!.signalId)}>重放上条信号（验证去重）</button><button className="fd-button subtle" disabled={busy||!session} onClick={()=>dispatch({type:'refreshQuote'})}>刷新离线报价</button></div><p className="fd-small">演练参数：每手 1000、保证金 14%、开仓/平今/平昨费各 10 元/手，最大总持仓及在途开仓 3 手；均为示例，不是实际柜台费率。行情超过 30 秒须刷新。换月与主力映射必须由真实合约表确认。</p><button className="fd-button subtle" disabled={busy||session?.status!=='ready'||!report.trades.length} onClick={()=>{const t=report.trades.at(-1)!;void dispatch({type:'submit',signalId:`backtest:${report.source.contract}:${report.config.period}:${t.entryBar}:${t.id}`,side:t.side===1?'buy':'sell',offset:'open',lots:t.lots,price:t.entry,outcome});}}>将当前回测最后一条入场信号送入演练</button><p className="fd-small">这里验证信号到网关的流程，不把历史信号当作实时交易信号。</p></div></section>
      <section className="fd-card"><div className="fd-card-heading"><h3>本地适配器接入状态</h3><span className="fd-tag warning">待配置</span></div><div className="fd-live-fields"><p>候选路径：VeighNa / vn.py + CTP。文华接入须先确认具体产品、许可和开放接口。</p><p className="fd-small">真实接入需要期货公司的接口权限、柜台地址与版本，以及本机保管的认证资料。GitHub 页面不接收这些资料。</p><button className="fd-button subtle" disabled={bridgeBusy} onClick={checkBridge}>{bridgeBusy?'正在运行本机检查…':'检查本地适配器状态'}</button><button className="fd-button subtle" disabled={standalone||bridgeBusy} onClick={verifyNative}>验证 vn.py 原生回测（离线）</button><p className="fd-small" role="status">{nativeTest}</p><p className="fd-small" role="status">{bridgeStatus}</p>{nativeProbe&&<><div className="fd-snapshot-fields fd-native-versions"><span>vn.py 核心<b>{nativeProbe.versions.vnpy??'未安装'}</b></span><span>CTA 回测<b>{nativeProbe.versions.vnpy_ctabacktester??'未安装'}</b></span><span>CTP 网关<b>{nativeProbe.versions.vnpy_ctp??'未安装'}</b></span></div><p className="fd-small">本地行情目录：{nativeProbe.localData.available?'只读连接':'不可用'}。{nativeProbe.localData.bars.map(bar=>`${bar.symbol}.${bar.exchange} ${bar.interval}：${bar.count.toLocaleString('zh-CN')} 根（${bar.start} — ${bar.end}）`).join('；')}。这些本地行情尚未自动并入网页样本。</p></>}<button className="fd-button" disabled>连接与验证账户</button><button className="fd-button" disabled>启动实盘策略</button><p className="fd-small">真实接入前必须完成合约与费率查询、今昨仓转换、订单/成交查询完成确认、行情时段及恢复演练。</p></div></section></div>
    <section className="fd-card"><div className="fd-card-heading"><h3>今昨持仓 · 模拟柜台核对</h3><span className="fd-tag neutral">{session?.reconciled?'已核对':'未核对，不能据此判断空仓'}</span></div><div className="fd-table-scroll"><table className="fd-table"><thead><tr><th>方向</th><th>今仓</th><th>昨仓</th><th>当前会话</th></tr></thead><tbody>{(['long','short'] as const).map(direction=><tr key={direction}><td>{direction==='long'?'多':'空'}</td><td>{session?.positions[`${direction}Today`].lots??'未查询'}</td><td>{session?.positions[`${direction}Yesterday`].lots??'未查询'}</td><td>{session?`恢复代次 ${session.generation}`:'未建立'}</td></tr>)}</tbody></table></div></section>
    <section className="fd-card"><div className="fd-card-heading"><h3>演练委托与成交回报</h3><span className="fd-tag neutral">{session?.orders.length??0} 条</span></div><div className="fd-table-scroll"><table className="fd-table"><thead><tr><th>委托 / 信号</th><th>买卖 / 开平</th><th>数量 / 已成</th><th>状态</th><th>异常与恢复</th><th>模拟柜台回报</th></tr></thead><tbody>{session?.orders.map(order=>{const remote=checkpoint.bundle!.broker.orders.find(o=>o.id===order.id),remaining=remote?remote.lots-remote.filled:0;return <tr key={order.id}><td>{order.id}<small>{order.signalId}</small></td><td>{order.side==='buy'?'买':'卖'} · {order.offset==='open'?'开仓':order.offset==='closeToday'?'平今':'平昨'}</td><td>{order.lots} / {order.filled}</td><td>{orderStatuses[order.status]}</td><td>{order.message||'—'}</td><td><div className="fd-history-actions"><button className="fd-link" disabled={busy||remaining<1||remote?.status==='rejected'||remote?.status==='cancelled'} onClick={()=>dispatch({type:'fill',orderId:order.id,fillId:`SIM-${crypto.randomUUID()}`,lots:1,price:order.price})}>模拟成交 1 手</button><button className="fd-link" disabled={busy||!['working','partial'].includes(order.status)} onClick={()=>dispatch({type:'cancel',orderId:order.id})}>请求撤单</button><button className="fd-link" disabled={busy||remote?.status!=='cancelPending'} onClick={()=>dispatch({type:'cancelAck',orderId:order.id})}>模拟撤单确认</button></div></td></tr>;})}</tbody></table></div>{!session?.orders.length&&<p className="fd-inline-empty">尚无演练委托。连接、核对并选择方向后，可验证部分成交、拒单、超时与恢复。</p>}<div className="fd-table-footer"><button className="fd-link" disabled={busy||!lastFill} onClick={()=>{if(lastFill)void dispatch({type:'fill',orderId:lastFill[1].orderId,fillId:lastFill[0],lots:lastFill[1].lots,price:lastFill[1].price});}}>重复最后一条成交回报（验证不重复记仓）</button></div></section>
    <section className="fd-card"><div className="fd-card-heading"><h3>执行事件日志</h3><span className="fd-tag neutral">检查点版本 {checkpoint.revision}</span></div><ol className="fd-execution-log">{checkpoint.journal.slice(0,30).map((event,i)=><li key={i}><time>{new Date(event.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</time><b>{event.action}</b><span>{event.reason}</span></li>)}</ol></section>
  </div>;
}
