import {nativeEnabled,localContest} from '../../nativeClient';
import type {Draft} from '../model';
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {CadIcon,useCadDesktop} from '../../cad/Cad';
import {cadDefs} from '../../cad/icons';
import {useComparisonScreen} from '../../comparison/screen';
import {lockCount,checkLocks} from '../manualPlan';
import {sizeText} from '../model';
import {checkLoadPlan} from '../validate';
import {eligible,initialRows,methods,rank,ranked,running,title,utilization,type Contest,type Method,type Row} from './contest';
import {compare} from './parallel';
import {LoadPreview} from './Preview';
import '../../comparison/compare.css';
import './load-compare.css';

const state={starting:'准备中',running:'装载中',stopped:'已停止',timeout:'达到时限',error:'已中断',complete:'已完成'};
const time=(row:Row)=>row.status==='starting'?'—':(row.elapsed/1000).toFixed(2)+' s';
type Props={draft:Draft;initial:Contest;onClose:()=>void;onApply:(row:Row)=>void;onSeconds:(seconds:number)=>void};

function Setting({label,icon,children}:{label:string;icon:string;children:ReactNode}){
  return <div><CadIcon name={icon} size={25}/><span>{label}</span><b>{children}</b></div>;
}
function Metrics({row,batch,total,apply}:{row:Row;batch:Contest;total:number;apply:()=>void}){
  const s=row.entry?.score;
  const pct=s?utilization(batch.input,s):0;
  return <div className="lc3-metrics">
    <div><small>装载件数</small><strong>{s?s.count:'—'}</strong><span> / {total}</span></div>
    <div className="cmp-util"><small>体积利用率</small><strong>{s?pct.toFixed(2)+'%':'—'}</strong></div>
    <div><small>用箱数量</small><strong>{s?s.bins:'—'}</strong><span> 箱</span></div>
    <button disabled={!eligible(row)} aria-label={'采用 '+title(row.id)} onClick={apply}>采用</button>
    <div aria-hidden="true" className="cmp-meter"><i style={{width:Math.min(100,pct)+'%'}}/></div>
  </div>;
}

export function LoadComparison({draft,initial,onClose,onApply,onSeconds}:Props){
  const [batch,setBatch]=useState(initial),[limit,setLimit]=useState(String(initial.seconds));
  const [rows,setRows]=useState(initialRows),[error,setError]=useState('');
  const [indices,setIndices]=useState<Partial<Record<Method,number>>>({});
  const [zoom,setZoom]=useState<Method>();
  const modal=useRef<HTMLDialogElement>(null);
  const race=useRef<ReturnType<typeof compare>|undefined>(undefined);
  const screen=useComparisonScreen(true);
  const desktop=useCadDesktop();
  const {input,seconds}=batch;
  const locks=lockCount(batch.initial);
  const total=input.items.reduce((n,c)=>n+c.quantity,0);
  const irregular=input.items.some(c=>c.footprint);
  const busy=rows.some(running),pending=rows.filter(running).length;
  const order=ranked(rows),best=order[0];
  const winners=order.filter(r=>rank(r,order)===1);
  const elapsed=Math.max(...rows.map(r=>r.elapsed));
  const preview=order.find(r=>r.id===zoom);
  const valid=Number.isInteger(+limit)&&+limit>0&&+limit<=120;
  const paused=rows.some(r=>r.status==='stopped');
  const goal=input.goal==='count'?'装入更多件数':'装入更大体积';
  const drawByHeight=best&&winners.length===1&&order.slice(1).some(r=>
    r.entry.score.rank.slice(0,-1).every((v,i)=>v===best.entry.score.rank[i]));
  const summary=best?(winners.length>1?winners.length+' 种并列最佳 · 默认 '+title(best.id):title(best.id)+' 最佳')+
    ' · '+best.entry.score.count+' / '+total+' 件 · '+utilization(input,best.entry.score).toFixed(2)+'%'+
    (drawByHeight?' · 装载总高度更低':''):
    '没有可采用的装载方案，请检查尺寸、方向或时间限制。';
  useLayoutEffect(()=>{
    const el=modal.current!;el.showModal();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    const controller=nativeEnabled()?localContest(batch,draft,setRows):compare(batch,setRows);
    race.current=controller;
    return ()=>{controller.close();race.current=undefined;};
  },[batch]);

  function close(){race.current?.close();onClose();}
  function apply(row:Row){
    if(!eligible(row))return;
    try{
      checkLoadPlan(input,row.entry.plan);
      checkLocks(initial.initial,row.entry.plan);
      onApply(row);
      race.current?.close();
    }catch(e){setError('未能采用该方案。'+(e as Error).message);}
  }
  function repeat(){
    if(!valid){setError('请输入 1 至 120 秒的整数。');return;}
    race.current?.close();
    setIndices({});setZoom(undefined);setRows(initialRows());setError('');
    const seconds=Number(limit);
    onSeconds(seconds);
    setBatch({...initial,seconds});
  }
  const boxFor=(r:Row)=>Math.min(indices[r.id]??0,(r.entry?.plan.bins.length??1)-1);
  function boxes(r:Row){
    const bins=r.entry?.plan.bins;
    if(!bins||bins.length<2)return null;
    return <select className="lc3-box" aria-label={title(r.id)+' 对比箱号'} value={boxFor(r)}
      onChange={e=>setIndices({...indices,[r.id]:+e.target.value})}>
      {bins.map((b,i)=><option key={i} value={i}>第 {i+1} 箱 · {b.length} 件</option>)}
    </select>;
  }
  const outcome=(r:Row)=>r.reason||(!running(r)&&r.entry?.score.count===0?'未装入货物':
    running(r)?r.status==='starting'?'正在加载算法…':'正在寻找可行方案…':r.status==='timeout'?'时限内未得到有效方案':state[r.status]);
  const sorted=busy?rows:[...order,...rows.filter(r=>!eligible(r))];
  const live=rows.some(r=>r.status==='starting')?'准备六种算法':
    '并行装载 · '+order.length+' / 6 已出图';
  return <dialog ref={modal} className={'comparison lc3'+(busy?' cmp-live':'')} aria-labelledby="lc3-title" lang="zh-CN"
    onCancel={e=>{e.preventDefault();if(zoom)setZoom(undefined);else if(busy)race.current?.stop();else close();}}>
    {!desktop&&<span className="cad-defs" aria-hidden="true" dangerouslySetInnerHTML={{__html:cadDefs}}/>}
    <div className="cmp-head">
      <div className="cmp-title">
        <span className="cad-brand cmp-brand"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <rect width="20" height="20" rx="1.5" fill="white"/><path d="M3 16V4h3l8 8V4h3v12h-3L6 8v8Z" fill="#21549a"/><path d="M8 4h4v4zM8 12v4h4z" fill="#269d91"/>
        </svg>Nest Studio</span>
        <h2 id="lc3-title">三维装载 · 六算法对比</h2>
        <span className="cmp-project">{input.items.length} 种货物　·　{input.bin.limit===null?'箱数不限':'最多 '+input.bin.limit+' 箱'}　·　{input.bin.capacity===null?'载重不限':'单箱 '+input.bin.capacity/1000+' kg'}{locks?'　·　锁定 '+locks+' 件':''}</span>
        <strong>{busy?(6-pending)+' / 6 完成':order.length+' / 6 可采用'}</strong>
        {screen.toggle&&<button className="cmp-screen" onClick={screen.toggle}
          aria-label={screen.full?'退出全屏':'进入全屏'} title={screen.full?'退出全屏':'进入全屏'}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
            <path d={screen.full?'M9 3v6H3M15 3v6h6M3 15h6v6M21 15h-6v6':'M3 9V3h6M15 3h6v6M3 15v6h6M15 21h6v-6'}/>
          </svg>
        </button>}
      </div>
      <div className="cmp-settings">
        <Setting icon="carton" label="货物总数">{total} 件</Setting>
        <Setting icon="container" label="箱体内尺寸">{sizeText(input.bin)} mm</Setting>
        <Setting icon="sheets" label="装载目标">{goal}</Setting>
        <Setting icon="chart" label="每种算法时限">{busy?seconds:
          <input type="number" step="1" min="1" max="120" aria-label="每种算法时限（秒）" value={limit}
            aria-invalid={!valid} onChange={e=>{setLimit(e.target.value);setError('');}}
            onKeyDown={e=>{if(e.key==='Enter')repeat();}}/>} 秒</Setting>
      </div>
      <div className="cmp-progress" role="status">
        {!busy&&best&&<CadIcon name="check" size={18}/>}
        <span>{busy?live:(paused?'已停止 · ':'')+summary}</span>
        {busy&&<><strong>{(elapsed/1000).toFixed(1)} / {seconds} s</strong>
          <progress aria-label="对比时间" max={seconds*1000} value={elapsed}/></>}
      </div>
    </div>
    {preview?<section className="cmp-detail" aria-label="放大查看装载方案">
      <div>
        <button onClick={()=>setZoom(undefined)}>← 返回对比</button>
        <strong>{title(preview.id)}</strong>{boxes(preview)}
        <span>{state[preview.status]}　计算时间 {time(preview)}</span>
      </div>
      <div className="cmp-enlarged">
        <LoadPreview input={input} load={preview.entry.plan.bins[boxFor(preview)]} name={title(preview.id)} large/>
      </div>
      <Metrics row={preview} batch={batch} total={total} apply={()=>apply(preview)}/>
    </section>:<div className="cmp-scroll">
      {sorted.map(row=>{
        const method=methods.find(m=>m.id===row.id)!,name=method.name;
        const place=rank(row,order);
        const status=state[row.status];
        return <section key={row.id} aria-label={name} data-engine={row.id} data-state={row.status}
          className={'cmp-row'+(place===1&&!busy?' cmp-best':'')+(running(row)?' cmp-active':'')}>
          <div className="cmp-card-head">
            <div className="cmp-name">
              {busy?<CadIcon name="view3" size={17}/>:<i aria-label={place?'第 '+place+' 名':'无排名'}>{place||'–'}</i>}
              <strong title={name+' · '+method.detail}><span className="lc3-long">{name}</span><span className="lc3-short">{method.short}</span></strong>
            </div>
            <div className="cmp-state" title={row.reason??method.detail}>
              <span>{status}</span>
              <span className="cmp-time" aria-label={'计算时间 '+time(row)} title="计算时间"><em>用时 </em>{time(row)}</span>
            </div>
          </div>
          <div className="cmp-visual">
            {eligible(row)?<>
              <button className="cmp-image" aria-label={'放大 '+name} title="放大装载图" onClick={()=>setZoom(row.id)}>
                <LoadPreview input={input} load={row.entry.plan.bins[boxFor(row)]} name={name}/>
                <span className="lc3-expand"><CadIcon name="zoom" size={16}/></span>
              </button>
              {boxes(row)}
            </>:<div className="cmp-empty">{outcome(row)}</div>}
            {irregular&&<small className="lc3-shape">{row.id==='nest'?'轮廓搜索':'外接框搜索'}</small>}
          </div>
          <Metrics row={row} batch={batch} total={total} apply={()=>apply(row)}/>
        </section>;
      })}
    </div>}
    {(error||!busy&&!valid)&&<p className="cmp-error" role="alert">{error||'每种算法的时限须为 1 至 120 秒的整数。'}</p>}
    <div className="cmp-foot">
      <p><CadIcon name={preview?'zoom':'compare'} size={20}/>{preview?'拖动旋转，滚轮缩放，双击重置。':
        irregular?'按实际轮廓计算体积并校验。点击装载图可放大。':
        '优先装载指定货物，再按装载目标和用箱数排名。点击装载图可放大。'}</p>
      {busy?<button className="cmp-stop" onClick={()=>race.current?.stop()}>停止对比</button>:
        <button disabled={!valid} onClick={repeat}><CadIcon name="refresh" size={17}/>重新对比</button>}
      <button className="primary lc3-best" disabled={!best} onClick={()=>best&&apply(best)}
        title={best?(busy?'停止对比并采用当前最佳方案':'采用最佳方案')+' · '+title(best.id):'等待合格方案'}>
        <CadIcon name="check" size={18}/>采用最佳方案
      </button>
      <button onClick={close} title="关闭对比，保留原装载方案">关闭</button>
    </div>
  </dialog>;
}

