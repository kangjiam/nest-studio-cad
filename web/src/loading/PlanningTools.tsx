import {useEffect,useMemo,useState} from 'react';
import Modal from '../components/Modal';
import {CadIcon} from '../cad/Cad';
import {diagnose,finding,rooms,type Probe} from './diagnosis';
import {kg,m3,metrics,names,rate,sizeText,volume,type Draft} from './model';
import {lockCount} from './manualPlan';
import {rotationLabel} from './orientation';
import {cargoColor} from './render';
import type {Layout} from './Report';
import type {SearchProgress} from './repack';
import type {LoadInput,LoadPlan} from './solver';
import './planning.css';

export type ToolDialog='priority'|'vacancy'|'shortfall'|'arrange';
export type Notice={text:string;undo?:boolean;undoLabel?:string;details?:string};
type Actions={compare:()=>void;warning?:string;unlock:()=>void;draft:Draft;layout?:Layout;busy:boolean;global:boolean;progress?:SearchProgress;notice?:Notice;
  open:(name:ToolDialog)=>void;local:boolean;adjust:()=>void;run:()=>void;undo:()=>void;dismiss:()=>void};

function Star(){
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20">
    <path fill="#f5b53c" stroke="#9f6914" strokeLinejoin="round" d="m10 1.4 2.65 5.55 6.1.8-4.47 4.3 1.1 6.1L10 15.2l-5.38 2.95 1.1-6.1-4.47-4.3 6.1-.8z"/>
  </svg>;
}

export function comparison(input:LoadInput,previous:LoadPlan|undefined,next:LoadPlan,attempts:number,improved:boolean):Notice{
  const stats=(p:LoadPlan)=>{
    const a=metrics(input,p.bins.flat());
    const height=p.bins.reduce((n,box)=>n+Math.max(...box.map(c=>c.z+c.height)),0);
    return {count:a.count,bins:p.bins.length,pct:rate(a.space,volume(input.bin)*p.bins.length),height,
      priority:input.items.reduce((n,c,i)=>n+(c.priority?c.quantity-p.unplaced[i]:0),0)};
  };
  const b=stats(next),a=previous&&stats(previous);
  const changes=a?[
    ...(a.priority!==b.priority?['优先件 '+a.priority+' → '+b.priority]:[]),
    '已装 '+a.count+' → '+b.count+' 件','用箱 '+a.bins+' → '+b.bins+' 箱',
    '利用率 '+a.pct+' → '+b.pct,...(a.height!==b.height?['装载高度合计 '+a.height+' → '+b.height+' mm']:[]),
  ]:['已装 '+b.count+' 件','用箱 '+b.bins+' 箱','利用率 '+b.pct];
  return {undo:!!a&&improved,text:a&&!improved?'本次未找到更优方案，已保留当前排列。':'全局重排完成',
    details:(a&&!improved?'':changes.join('　')+'　')+'尝试 '+attempts.toLocaleString('zh-CN')+' 次'};
}

export function PlanningTools({draft,layout,busy,global,local,adjust,compare,warning,unlock,progress,notice,open,run,undo,dismiss}:Actions){
  const priority=draft.items.filter(c=>c.priority).length;
  const locks=layout?lockCount(layout.plan):0;
  const missing=layout?.plan.unplaced.reduce((n,k)=>n+k,0)??0;
  return <div className="load-planner">
    <div className="plan-tools" role="group" aria-label="三维装载优化">
      <button disabled={busy||!draft.items.length} onClick={compare} title="同时运行六种装载算法，比较并采用方案">
        <CadIcon name="compare" size={17}/>一键对比
      </button>
      <button disabled={(!global&&busy)||!draft.items.length} onClick={run}
        title={global?'停止搜索并保留当前方案':'重新分配整单货物，比较装载结果并保留较优方案'}>
        <CadIcon name={global?'stop':'refresh'} size={17}/>{global?'停止重排':'全局重排'}
      </button>
      <button disabled={busy||!draft.items.length} onClick={()=>open('arrange')} title="拖动、吸附、锁定单件位置">
        <CadIcon name="move" size={17}/>手动调整{locks>0&&<b className="mv-count" title={'已锁定 '+locks+' 件'} aria-hidden="true">{locks}</b>}
      </button>
      <button disabled={!local&&(busy||!layout)} onClick={adjust} title="保留锁定件和支撑，仅重排当前箱和待装货物">
        <CadIcon name={local?'stop':'sheets'} size={17}/>{local?'停止局部重排':'局部重排'}
      </button>
      <button disabled={!draft.items.length||busy} onClick={()=>open('priority')} title="指定优先装载的货物">
        <Star/>优先装载{priority>0&&<b>{priority}</b>}
      </button>
      <button disabled={!layout?.plan.bins.length||busy} onClick={()=>open('vacancy')} title="查看各箱立体空位和水平剖面">
        <CadIcon name="view3" size={18}/>剩余空间
      </button>
      <button disabled={!missing||busy} onClick={()=>open('shortfall')}
        title={missing?'查看未装载原因和调整建议':'当前没有未装载货物'} className={missing?'plan-alert':''}>
        <CadIcon name="verify" size={17}/>未装诊断{missing>0&&<b>{missing}</b>}
      </button>
    </div>
    {warning?<div className="plan-note mv-guard" role="status">
      <span>{warning}　已暂停自动保存，原存档保持不变。</span>
      <button onClick={undo}>撤销编辑</button><button onClick={unlock}>解锁并继续</button>
    </div>:global||local?<div className="plan-note" role="status">
      <progress aria-label={local?"局部重排进行中":"全局重排进行中"}/>
      <span>{progress?progress.phase+'　尝试 '+progress.attempts.toLocaleString('zh-CN')+' 次　当前最佳 '+progress.count+' 件 / '+progress.bins+' 箱':local?'正在重排当前箱…':'正在对整单货物重新排布…'}</span>
    </div>:notice&&<div className="plan-note" role="status">
      <span><strong>{notice.text}</strong>　{notice.details}</span>
      {notice.undo&&<button onClick={undo}>{notice.undoLabel??'撤销重排'}</button>}
      <button className="plan-dismiss" aria-label="关闭装载提示" onClick={dismiss}>×</button>
    </div>}
  </div>;
}

type PriorityProps={draft:Draft;layout?:Layout;onClose:()=>void;apply:(flags:boolean[],run:boolean)=>void};
export function PriorityDialog({draft,layout,onClose,apply}:PriorityProps){
  const [flags,setFlags]=useState(()=>draft.items.map(s=>!!s.priority));
  const labels=names(draft),n=flags.filter(Boolean).length;
  return <Modal kind="priority" title="指定优先装载" onClose={onClose}>
    <p>勾选需要优先装入的货物。程序先尽量装入更多优先件，再按当前装载目标优化。为满足支撑条件，普通货物可能先放入箱底。</p>
    <div className="plan-overview">
      <strong>已选 {n} / {flags.length} 种</strong>
      {layout?.plan.unplaced.some(Boolean)&&<button onClick={()=>setFlags(flags.map((v,i)=>v||!!layout.plan.unplaced[i]))}>选中未装货物</button>}
      <button onClick={()=>setFlags(flags.map(()=>true))}>全选</button>
      <button disabled={!n} onClick={()=>setFlags(flags.map(()=>false))}>清空选择</button>
    </div>
    <div className="plan-priorities">
      {draft.items.map((s,i)=><label key={i} className={flags[i]?'marked':''}>
        <input type="checkbox" aria-label={'优先 '+labels[i]} checked={flags[i]}
          onChange={()=>setFlags(flags.map((v,j)=>i===j?!v:v))}/>
        <i style={{background:cargoColor(i)}}/>
        <span>{labels[i]}<small>{[s.length,s.width,s.height].map(v=>v||'—').join(' × ')} mm　{rotationLabel(s)}</small></span>
        <span>{s.quantity||'—'} 件{!!layout?.plan.unplaced[i]&&<small>未装 {layout.plan.unplaced[i]} 件</small>}</span>
      </label>)}
    </div>
    <p className="muted">优先设置对同种货物的全部件数生效。容器尺寸、载重、方向锁定和堆叠限制保持不变。只保存设置会保留当前方案，下次计算时生效。</p>
    <div className="modal-actions">
      <button onClick={onClose}>取消</button>
      <button onClick={()=>apply(flags,false)}>保存设置</button>
      <button className="primary" onClick={()=>apply(flags,true)}>应用并全局重排</button>
    </div>
  </Modal>;
}

function Diagnosis({layout,id,space}:{layout:Layout;id:number;space:(index:number)=>void}){
  const {input,plan,labels}=layout;
  const stats=useMemo(()=>rooms(input,plan),[input,plan]);
  const check=useMemo(()=>diagnose(input,plan,id,stats),[input,plan,id,stats]);
  const [probe,setProbe]=useState<Probe>();
  const [error,setError]=useState('');
  const item=input.items[id];
  useEffect(()=>{
    if(check.reasons.length)return;
    let worker:Worker;
    try{
      worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
      worker.onmessage=({data})=>{if(data.error)setError(data.error);else setProbe(data.test);};
      worker.onerror=()=>setError('位置检查进程异常，请稍后重试。');
      worker.postMessage({action:'diagnose',input,plan,id});
    }catch{setError('无法启动位置检查。');return;}
    return ()=>worker.terminate();
  },[input,plan,id,check]);
  const causes=probe?[finding(probe,check.pose)]:check.reasons;
  return <div className="diag-detail">
    <div className="diag-title"><strong>{labels[id]}</strong>{item.priority&&<span>★ 优先</span>}
      <b>未装 {plan.unplaced[id]} / {item.quantity} 件</b></div>
    <div className="diag-info">{item.rotation==='manual'?'锁定尺寸':'原始尺寸'} {sizeText(check.pose)} mm　·　{kg(item.weight)} kg　·　{m3(check.volume)} m³ / 件
      <br/>{rotationLabel(item)}　·　{item.stackable?'允许顶面堆叠':'禁止顶面堆叠'}</div>
    {causes.map(reason=><div className="diag-cause" key={reason.code}>
      <strong>{reason.title}</strong>
      <p>{reason.info}</p><p>{reason.action}</p>
    </div>)}
    {error?<p className="lc-error">{error}</p>:!causes.length?<p role="status">正在按实际轮廓检查候选位置…</p>:
      probe&&<div className="diag-tested">
        <b>已检查 {probe.checked.toLocaleString('zh-CN')} 个位置</b>
        <div><span>碰撞 {probe.collision.toLocaleString('zh-CN')}</span>
          <span>支撑不足 {probe.support.toLocaleString('zh-CN')}</span><span>禁叠 {probe.blocked.toLocaleString('zh-CN')}</span>
          {probe.uncertain>0&&<span>未判定 {probe.uncertain}</span>}</div>
        <small>{probe.capped?'已达到本轮检查上限。':''}仅检查当前排列下的候选位置，重新分配货物可能得到不同结果。</small>
      </div>}
    <div className="diag-cap">
      <strong>容器使用　{stats.length} / {input.bin.limit??'不限'} 箱</strong>
      <span>{!check.canOpen?'已达箱数上限':'可增加用箱'}</span>
    </div>
    {!!stats.length&&<div className="diag-bins">
      {stats.map(s=><button key={s.index} onClick={()=>space(s.index)} title="查看此箱剩余空间">
        <b>{s.index+1} 号箱</b>
        <span className={item.weight>s.mass?'low':''}>余重 {Number.isFinite(s.mass)?kg(s.mass)+' kg':'不限'}</span>
        <span className={check.volume*(1-1e-11)>s.space?'low':''}>余量 {m3(s.space)} m³</span>
        <span>空间 ›</span>
      </button>)}
    </div>}
  </div>;
}

export function DiagnosisDialog({layout,onClose,space,run,mark}:{layout:Layout;onClose:()=>void;
  space:(index:number)=>void;run:()=>void;mark:(id:number)=>void}){
  const {input,plan,labels}=layout;
  const missing=plan.unplaced.flatMap((n,i)=>n?[i]:[]);
  const [id,setId]=useState(missing[0]);
  return <Modal kind="shortfall" title="未装载原因诊断" onClose={onClose}>
    <div className="diag-heading"><strong>{missing.length} 种货物 · {plan.unplaced.reduce((n,i)=>n+i,0)} 件未装载</strong>
      <span>箱内尺寸 {sizeText(input.bin)} mm</span></div>
    <div className="diag-board">
      <div role="group" aria-label="选择未装货物" className="diag-list">
        {missing.map(i=><button key={i} aria-pressed={id===i} onClick={()=>setId(i)}>
          <i style={{background:cargoColor(i)}}/><span>{labels[i]}</span><b>× {plan.unplaced[i]}</b>
        </button>)}
      </div>
      <Diagnosis key={id} layout={layout} id={id} space={space}/>
    </div>
    <div className="modal-actions">
      <button onClick={onClose}>关闭</button>
      {!input.items[id].priority&&<button onClick={()=>mark(id)}>设为优先并重排</button>}
      <button className="primary" onClick={run}>全局重排</button>
    </div>
  </Modal>;
}
