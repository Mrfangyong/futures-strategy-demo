/** Deterministic OFFLINE gateway rehearsal. This module has no network client. */
export type ExecutionOffset='open'|'closeToday'|'closeYesterday';
export type ExecutionSide='buy'|'sell';
export type ExecutionStatus='submitting'|'working'|'partial'|'filled'|'cancelPending'|'cancelled'|'rejected'|'unknown';
type Bucket={lots:number;average:number};
export type ExecutionPositions={longToday:Bucket;longYesterday:Bucket;shortToday:Bucket;shortYesterday:Bucket};
export type ExecutionOrder={id:string;signalId:string;contract:string;side:ExecutionSide;offset:ExecutionOffset;lots:number;price:number;filled:number;status:ExecutionStatus;message:string};
export type ExecutionAccount={balance:number;fees:number;realized:number};
export type ExecutionRules={contract:string;exchange:'SHFE';tick:number;multiplier:number;margin:number;openFee:number;closeTodayFee:number;closeYesterdayFee:number;maxLots:number};
export type ExecutionSession={
  schema:1;mode:'offline';generation:number;connected:boolean;reconciled:boolean;halted:boolean;
  direction:'unset'|'long'|'short';
  status:'disconnected'|'reconciling'|'ready'|'paused'|'halted';reason:string;rules:ExecutionRules;
  account:ExecutionAccount;positions:ExecutionPositions;orders:ExecutionOrder[];fills:Record<string,{orderId:string;lots:number;price:number}>;
  quote:{price:number;at:number;marketOpen:boolean;lower:number;upper:number};nextOrder:number;
};
type Broker={account:ExecutionAccount;positions:ExecutionPositions;orders:ExecutionOrder[];fills:ExecutionSession['fills']};
export type ExecutionBundle={schema:1;session:ExecutionSession;broker:Broker};
export type ExecutionAction=
  |{type:'setDirection';direction:'long'|'short'}
  |{type:'connect'|'disconnect'|'restart'|'reconcile'|'refreshQuote'|'pause'|'resume'}
  |{type:'submit';signalId:string;side:ExecutionSide;offset:ExecutionOffset;lots:number;price:number;outcome?:'accepted'|'rejected'|'timeout'}
  |{type:'fill';orderId:string;fillId:string;lots:number;price:number}
  |{type:'cancel'|'cancelAck';orderId:string};
const copy=<T>(value:T):T=>JSON.parse(JSON.stringify(value));
const emptyPositions=():ExecutionPositions=>({longToday:{lots:0,average:0},longYesterday:{lots:0,average:0},shortToday:{lots:0,average:0},shortYesterday:{lots:0,average:0}});
const active=(o:ExecutionOrder)=>!['filled','cancelled','rejected'].includes(o.status);
const bucketFor=(order:ExecutionOrder):keyof ExecutionPositions=>`${order.offset==='open'?(order.side==='buy'?'long':'short'):(order.side==='buy'?'short':'long')}${order.offset==='closeYesterday'?'Yesterday':'Today'}` as keyof ExecutionPositions;
const lotsOf=(p:ExecutionPositions)=>Object.values(p).reduce((sum,b)=>sum+b.lots,0);
export function newExecutionBundle(now=Date.now()):ExecutionBundle{
  const account={balance:1000000,fees:0,realized:0},positions=emptyPositions();
  return {schema:1,session:{schema:1,mode:'offline',direction:'unset',generation:0,connected:false,reconciled:false,halted:false,status:'disconnected',reason:'未连接离线演练网关',rules:{contract:'AU2702',exchange:'SHFE',tick:.02,multiplier:1000,margin:.14,openFee:10,closeTodayFee:10,closeYesterdayFee:10,maxLots:3},account:copy(account),positions:copy(positions),orders:[],fills:{},quote:{price:880,at:now,marketOpen:true,lower:800,upper:1000},nextOrder:1},broker:{account,positions,orders:[],fills:{}}};
}
export function executionFunds(session:ExecutionSession){
  const r=session.rules;
  const occupied=Object.values(session.positions).reduce((sum,b)=>sum+b.lots*b.average*r.multiplier*r.margin,0);
  const reserved=session.orders.filter(o=>active(o)&&o.offset==='open').reduce((sum,o)=>sum+(o.lots-o.filled)*(o.price*r.multiplier*r.margin+r.openFee),0);
  return {occupied,reserved,available:session.account.balance-occupied-reserved};
}
export function validateExecutionBundle(value:unknown):ExecutionBundle{
  if(!value||typeof value!=='object')throw Error('执行检查点格式错误，原记录未覆盖');
  const b=value as ExecutionBundle,s=b.session,r=s?.rules;
  if(b.schema!==1||s?.schema!==1||s.mode!=='offline'||!r||r.contract!=='AU2702'||r.exchange!=='SHFE'||!b.broker)throw Error('执行检查点版本或网关模式不匹配，原记录未覆盖');
  if(!['unset','long','short'].includes(s.direction)||!['disconnected','reconciling','ready','paused','halted'].includes(s.status)||!Number.isInteger(s.generation)||s.generation<0||!Number.isInteger(s.nextOrder)||s.nextOrder<1)throw Error('执行状态损坏，原记录未覆盖');
  if(![s.connected,s.reconciled,s.halted,s.quote?.marketOpen].every(v=>typeof v==='boolean')||![r.tick,r.multiplier,r.margin,r.openFee,r.closeTodayFee,r.closeYesterdayFee,r.maxLots,s.quote?.price,s.quote?.at,s.quote?.lower,s.quote?.upper].every(Number.isFinite)||r.tick<=0||r.multiplier<=0||r.margin<=0||r.margin>1||r.openFee<0||r.closeTodayFee<0||r.closeYesterdayFee<0||!Number.isInteger(r.maxLots)||r.maxLots<1)throw Error('执行规则损坏，原记录未覆盖');
  for(const state of [s,b.broker]){
    if(!state.account||![state.account.balance,state.account.fees,state.account.realized].every(Number.isFinite)||!state.positions||Object.keys(state.positions).sort().join()!=='longToday,longYesterday,shortToday,shortYesterday')throw Error('账户或持仓检查点损坏');
    for(const bucket of Object.values(state.positions))if(!Number.isInteger(bucket.lots)||bucket.lots<0||!Number.isFinite(bucket.average)||bucket.average<0)throw Error('持仓检查点损坏');
    if(!Array.isArray(state.orders)||state.orders.length>500||new Set(state.orders.map(o=>o.id)).size!==state.orders.length||!state.fills||typeof state.fills!=='object'||Array.isArray(state.fills))throw Error('委托检查点损坏');
    for(const o of state.orders)if(!/^OFFLINE-\d+$/.test(o.id)||typeof o.signalId!=='string'||o.signalId.length>100||o.contract!==r.contract||!['buy','sell'].includes(o.side)||!['open','closeToday','closeYesterday'].includes(o.offset)||!Number.isInteger(o.lots)||o.lots<1||!Number.isInteger(o.filled)||o.filled<0||o.filled>o.lots||!Number.isFinite(o.price)||o.price<=0||!['submitting','working','partial','filled','cancelPending','cancelled','rejected','unknown'].includes(o.status))throw Error('委托检查点损坏');
    if(Object.keys(state.fills).length>10000)throw Error('成交检查点过大，原记录未覆盖');
    for(const [id,f] of Object.entries(state.fills))if(!id||id.length>120||!state.orders.some(o=>o.id===f.orderId)||!Number.isInteger(f.lots)||f.lots<1||!Number.isFinite(f.price)||f.price<=0)throw Error('成交检查点损坏');
  }
  if(s.orders.some(o=>Number(o.id.slice(8))>=s.nextOrder))throw Error('委托编号检查点损坏');
  return copy(b);
}
function markRecovery(s:ExecutionSession,reason:string){s.connected=false;s.reconciled=false;s.status=s.halted?'halted':'disconnected';s.reason=reason;for(const order of s.orders)if(active(order))order.status='unknown';}
export function recoverExecutionBundle(value:unknown){const bundle=validateExecutionBundle(value);markRecovery(bundle.session,'重启后须重新连接并核对资金、持仓、委托与成交，未按空仓恢复');return bundle;}
function applyFill(state:Pick<ExecutionSession,'positions'|'account'|'orders'|'fills'>,rules:ExecutionRules,event:{orderId:string;fillId:string;lots:number;price:number}){
  const prior=Object.hasOwn(state.fills,event.fillId)?state.fills[event.fillId]:undefined;
  if(prior){if(prior.orderId!==event.orderId||prior.lots!==event.lots||prior.price!==event.price)throw Error('同一成交编号的回报内容冲突，需要人工核对');return;}
  const order=state.orders.find(o=>o.id===event.orderId);if(!order)throw Error('未知委托的成交回报，需要人工核对');
  if(order.status==='rejected'||!Number.isInteger(event.lots)||event.lots<1||event.lots+order.filled>order.lots||!Number.isFinite(event.price)||event.price<=0||Math.abs(event.price/rules.tick-Math.round(event.price/rules.tick))>1e-6)throw Error('成交数量、价格或委托状态无效');
  const bucket=state.positions[bucketFor(order)];
  let gross=0;
  if(order.offset==='open'){bucket.average=(bucket.average*bucket.lots+event.price*event.lots)/(bucket.lots+event.lots);bucket.lots+=event.lots;}
  else{if(bucket.lots<event.lots)throw Error('平仓数量超过对应今昨仓，需要重新查询');gross=(event.price-bucket.average)*(order.side==='sell'?1:-1)*rules.multiplier*event.lots;bucket.lots-=event.lots;if(!bucket.lots)bucket.average=0;}
  const fee=event.lots*(order.offset==='open'?rules.openFee:order.offset==='closeToday'?rules.closeTodayFee:rules.closeYesterdayFee);
  state.account.balance+=gross-fee;state.account.fees+=fee;state.account.realized+=gross;order.filled+=event.lots;
  if(order.filled===order.lots)order.status='filled';else if(order.status!=='cancelled'&&order.status!=='cancelPending')order.status='partial';
  state.fills[event.fillId]={orderId:order.id,lots:event.lots,price:event.price};
}
export function executionAction(value:ExecutionBundle,action:ExecutionAction,now=Date.now()):ExecutionBundle{
  const b=validateExecutionBundle(value),s=b.session;
  switch(action.type){
    case 'setDirection':if(!['long','short'].includes(action.direction))throw Error('请选择人工做多或做空方向');s.direction=action.direction;s.reason='已更新人工开仓方向；原持仓与保护性平仓不自动改变';break;
    case 'connect':s.connected=true;s.reconciled=false;s.generation++;s.status='reconciling';s.reason='离线网关已连接，等待完整查询结果';break;
    case 'disconnect':markRecovery(s,'连接中断，停止新增委托，保留持仓与委托检查点');break;
    case 'restart':return recoverExecutionBundle(b);
    case 'refreshQuote':s.quote.at=now;s.reason='已刷新离线演练报价（非真实行情）';break;
    case 'reconcile':{
      if(!s.connected)throw Error('先连接网关，再查询核对');
      // This is a complete MOCK response. A real adapter must supply explicit
      // end-of-query watermarks, never infer completeness from an empty cache.
      const missing=s.orders.filter(active).some(o=>!b.broker.orders.some(remote=>remote.id===o.id));
      if(missing){s.status='paused';s.reconciled=false;s.reason='存在结果未知且柜台未确认的委托，禁止重报';break;}
      s.account=copy(b.broker.account);s.positions=copy(b.broker.positions);s.orders=copy(b.broker.orders);s.fills=copy(b.broker.fills);
      s.reconciled=true;s.quote.at=now;s.status=s.halted?'halted':'ready';s.reason='模拟柜台资金、今昨持仓、委托、成交已核对完成';break;
    }
    case 'pause':s.halted=true;s.status='halted';s.reason='已停止新增委托，成交回报仍继续处理';break;
    case 'resume':if(!s.connected||!s.reconciled||s.orders.some(o=>o.status==='unknown'))throw Error('连接与核对完成后才能恢复');s.halted=false;s.status='ready';s.reason='已恢复离线演练';break;
    case 'submit':{
      if(typeof action.signalId!=='string'||!action.signalId||action.signalId.length>100)throw Error('信号编号无效');
      if(s.orders.some(o=>o.signalId===action.signalId)){s.reason='重复信号已拦截，没有产生第二笔委托';break;}
      if(s.status!=='ready'||!s.connected||!s.reconciled||s.halted)throw Error('网关未就绪、尚未核对或已经停止，禁止新增委托');
      if(now-s.quote.at>30000||now<s.quote.at||!s.quote.marketOpen)throw Error('行情过期或交易时段未确认，禁止报单');
      if(!['buy','sell'].includes(action.side)||!['open','closeToday','closeYesterday'].includes(action.offset)||!Number.isInteger(action.lots)||action.lots<1||!Number.isFinite(action.price)||action.price<=0||Math.abs(action.price/s.rules.tick-Math.round(action.price/s.rules.tick))>1e-6||action.price<s.quote.lower||action.price>s.quote.upper)throw Error('请检查整数手数、最小价位和价格限制');
      if(s.orders.length>=500)throw Error('演练记录已达上限，未覆盖原有委托');
      const draft:ExecutionOrder={id:`OFFLINE-${s.nextOrder}`,contract:s.rules.contract,signalId:action.signalId,side:action.side,offset:action.offset,lots:action.lots,price:action.price,filled:0,status:'submitting',message:''};
      if(action.offset==='open'){
        if(s.direction==='unset'||action.side!==(s.direction==='long'?'buy':'sell'))throw Error('开仓信号与人工方向不一致，或尚未选择方向');
        const pending=s.orders.filter(o=>active(o)&&o.offset==='open').reduce((sum,o)=>sum+o.lots-o.filled,0);
        if(lotsOf(s.positions)+pending+action.lots>s.rules.maxLots)throw Error('持仓加在途开仓超过演练最大手数');
        if(action.lots*(action.price*s.rules.multiplier*s.rules.margin+s.rules.openFee)>executionFunds(s).available)throw Error('可用资金不足（已计入在途委托冻结）');
      }else{
        const bucket=bucketFor(draft),frozen=s.orders.filter(o=>active(o)&&o.offset!=='open'&&bucketFor(o)===bucket).reduce((sum,o)=>sum+o.lots-o.filled,0);
        if(s.positions[bucket].lots-frozen<action.lots)throw Error('对应今昨仓可平数量不足（已扣除在途平仓）');
      }
      s.nextOrder++;s.orders.push(draft);
      const remote=copy(draft);remote.status=action.outcome==='rejected'?'rejected':'working';remote.message=action.outcome==='rejected'?'模拟柜台明确拒单，不自动重试':'';b.broker.orders.push(remote);
      if(action.outcome==='timeout'){draft.status='unknown';draft.message='模拟已报入柜台但客户端超时；未重试';s.status='paused';s.reconciled=false;s.reason='报单结果未知，先查询委托和成交，禁止盲目重报';}
      else{Object.assign(draft,remote);s.reason=remote.status==='rejected'?'模拟拒单已记录；该信号不自动重报':'模拟委托已受理，等待成交回报';}
      break;
    }
    case 'fill':{
      if(!/^[A-Za-z0-9][A-Za-z0-9:_.-]{0,119}$/.test(action.fillId)||!Number.isFinite(action.price))throw Error('成交回报格式错误');
      applyFill(b.broker,s.rules,action);
      if(s.connected&&s.reconciled)applyFill(s,s.rules,action);
      s.reason=s.connected&&s.reconciled?'成交回报已入账，重复成交编号不会重复计入':'模拟柜台已成交；本地待完整查询核对';break;
    }
    case 'cancel':{
      if(!s.connected)throw Error('连接中断，撤单结果无法确认');
      const order=s.orders.find(o=>o.id===action.orderId),remote=b.broker.orders.find(o=>o.id===action.orderId);
      if(!order||!remote||!active(order)||order.status==='unknown')throw Error('委托不在可撤状态，先查询核对');
      order.status='cancelPending';remote.status='cancelPending';s.reason='撤单请求已发送，收到确认前仍冻结剩余数量';break;
    }
    case 'cancelAck':{
      const remote=b.broker.orders.find(o=>o.id===action.orderId);if(!remote||remote.status!=='cancelPending')throw Error('没有待确认的撤单');
      remote.status='cancelled';const local=s.orders.find(o=>o.id===action.orderId);if(s.connected&&local&&local.status!=='filled')local.status='cancelled';s.reason='模拟撤单确认已收到，已成交部分保留';break;
    }
    default:throw Error('不支持的执行操作');
  }
  return validateExecutionBundle(b);
}
