import {nativeEnabled,localWorker} from '../nativeClient';
import {memo,useEffect,useMemo,useRef,useState} from 'react';
import {algorithms,type Algorithm} from '../algorithms';
import {CadIcon,useCadDesktop} from '../cad/Cad';
import {cadDefs} from '../cad/icons';
import {pathData} from '../geometry/path';
import {worldParts} from '../geometry/validate';
import type {Document,Result} from '../model';
import {displayLength,unitScale,type DisplayUnit} from '../units';
import {areaOf,efficiency,eligible,visibleLayout,initialRows,rankRows,rankOf,type Batch,type Row,type Update} from './model';
import './compare.css';

const labels={waiting:'加载中',running:'排样中',checking:'校验中',complete:'完成',limit:'达到时限',
  failed:'无有效方案',cancelled:'已停止',stopped:'已停止',skipped:'未运行'};
const activeRow=(row:Row)=>row.status==='running'||row.status==='checking';

const dimension=(mm:number,unit:DisplayUnit)=>(mm/unitScale(unit)).toLocaleString('zh-CN',{
  minimumFractionDigits:2,maximumFractionDigits:unit==='in'?4:2,
});

// All six viewports fit the longest sheet. The leading edge and drawing scale
// stay aligned even when the other five solutions use less material.
const Layout=memo(function Layout({doc,result,scale,unit}:{doc:Document;result:Result;scale:number;unit:DisplayUnit}){
  const width=doc.settings.materialWidthMm;
  const paths=useMemo(()=>worldParts(doc,result).map(({outer,holes},i)=>
    <path key={i} fillRule="evenodd" d={pathData([outer,...holes])} vectorEffect="non-scaling-stroke"/>),[doc,result]);
  const used=result.usedLengthMm;
  return <span className="cmp-paper">
    <span className="cmp-extent" style={{width:'min(100cqw, '+100*scale/width+'cqh)',aspectRatio:scale+' / '+width}}>
      <span className="cmp-stock" style={{width:100*used/scale+'%'}}>
        <svg role="img" aria-label="排样效果图" viewBox={'0 0 '+used+' '+width} preserveAspectRatio="none">
          <rect width={used} height={width} vectorEffect="non-scaling-stroke"/>
          <g transform={'translate(0 '+width+') scale(1 -1)'}>{paths}</g>
        </svg>
        <span className="cmp-dim cmp-dim-x" aria-hidden="true"><span>{dimension(used,unit)}</span></span>
        <span className="cmp-dim cmp-dim-y" aria-hidden="true"><span>{dimension(width,unit)}</span></span>
        <span className="cmp-origin" aria-hidden="true"><span>X</span><span>Y</span></span>
      </span>
    </span>
  </span>;
});

function Setting({icon,label,value}:{icon:string;label:string;value:string}){
  return <div><CadIcon name={icon} size={26}/><span>{label}</span><b>{value}</b></div>;
}

type Props={screen:{full:boolean;toggle?:()=>void};batch:Batch;open:boolean;unit:DisplayUnit;onClose:()=>void;onApply:(row:Row)=>void;onRepeat:()=>void};
export function Comparison({screen,batch,open,unit,onClose,onApply,onRepeat}:Props){
  const modal=useRef<HTMLDialogElement>(null),queue=useRef<Worker|null>(null),writer=useRef<Worker|null>(null);
  const [rows,setRows]=useState(initialRows),[done,setDone]=useState(false),[stopping,setStopping]=useState(false);
  const [cancelled,setCancelled]=useState(false),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  const [zoom,setZoom]=useState<Algorithm>();
  const desktop=useCadDesktop();
  const {doc,seconds}=batch;
  const {materialWidthMm:width,clearanceMm:gap}=doc.settings;
  const area=useMemo(()=>areaOf(doc),[doc]);
  const length=(mm:number)=>Number((mm/unitScale(unit)).toFixed(unit==='in'?4:2)).toLocaleString('zh-CN',{maximumFractionDigits:4});
  const utilization=(result:Result)=>efficiency(area,width,result);

  useEffect(()=>{
    const dialog=modal.current;
    if(!dialog||!open)return;
    dialog.showModal();
    return ()=>dialog.close();
  },[open]);
  useEffect(()=>{
    if(done||nativeEnabled())return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[done]);
  useEffect(()=>{
    const finish=(cancel:boolean,message='')=>{
      setRows(previous=>previous.map(row=>row.status==='waiting'?{...row,status:'skipped'}:
        activeRow(row)?{...row,status:cancel?'cancelled':'failed',reason:message}:row));
      setCancelled(cancel);setError(message);setDone(true);setStopping(false);
      queue.current?.terminate();queue.current=null;
    };
    try {
      const worker=nativeEnabled()?localWorker('sheet-compare'):new Worker(new URL('./queue.worker.ts',import.meta.url),{type:'module'});
      queue.current=worker;
      worker.onmessage=({data}:MessageEvent<Update>)=>{
        switch(data.type){
          case 'started':setRows(data.rows);break;
          case 'time':setRows(prev=>prev.map(row=>row.status==='running'?
            {...row,elapsed:Math.max(row.elapsed,data.elapsed)}:row));break;
          case 'row':setRows(prev=>prev.map(row=>row.engine===data.row.engine?data.row:row));break;
          case 'done':finish(data.cancelled,data.error);break;
        }
      };
      worker.onerror=e=>{e.preventDefault();finish(false,e.message||'对比任务启动失败，请重新加载。');};
      worker.postMessage({type:'start',batch});
    } catch(e){finish(false,String(e));}
    return ()=>{queue.current?.terminate();writer.current?.terminate();};
  },[batch]);

  function save() {
    setSaving(true);setError('');
    const end=(message='')=>{writer.current?.terminate();writer.current=null;setSaving(false);setError(message);};
    try {
      const worker=new Worker(new URL('./report.worker.ts',import.meta.url),{type:'module'});
      writer.current=worker;
      worker.onerror=e=>{e.preventDefault();end(e.message||'报告导出失败。');};
      worker.onmessage=({data})=>{
        if(data.error)return end(data.error);
        const link=document.createElement('a');
        link.download=doc.name.replace(/[\\/:*?"<>|]/g,'-')+'-comparison.zip';
        link.href=URL.createObjectURL(new Blob([data.archive],{type:'application/zip'}));
        link.click();setTimeout(()=>URL.revokeObjectURL(link.href),15000);end();
      };
      worker.postMessage({batch,rows});
    } catch(e){end(String(e));}
  }

  if(!open)return null;
  const ranked=rankRows(rows),best=ranked[0],visible=rows.filter(visibleLayout);
  const scale=visible.length?Math.max(...visible.map(row=>row.result.usedLengthMm)):1;
  const elapsed=Math.max(...rows.map(row=>row.elapsed));
  const running=rows.filter(row=>row.status==='running').length;
  const finished=rows.filter(row=>!activeRow(row)&&row.status!=='waiting').length;
  const sorted=done?[...ranked,...rows.filter(row=>!eligible(row))]:rows;
  const total=doc.parts.reduce((n,p)=>n+p.quantity,0);
  const preview=visible.find(row=>row.engine===zoom);
  const lead=ranked.filter(r=>rankOf(r,ranked)===1);
  const summary=best?(lead.length>1?lead.length+' 种算法并列最短':algorithms[best.engine]+' 用料最短')
    +' · '+length(best.result.usedLengthMm)+' '+unit+' · '+utilization(best.result).toFixed(2)+'%':
    cancelled?'当前画布保持不变。':'没有合格的排样方案，请检查参数或延长时限。';
  const status=stopping?'正在停止':running?'并行排样 · '+visible.length+' / 6 已出图':
    rows.some(activeRow)?'正在校验最终方案':'正在加载六种算法，完成后统一计时';
  return <dialog className={'comparison'+(!done?' cmp-live':'')} aria-labelledby="compare-title" lang="zh-CN" ref={modal}
    onCancel={e=>{e.preventDefault();if(preview)setZoom(undefined);else if(done&&!saving)onClose();}}>
    {!desktop&&<span className="cad-defs" aria-hidden="true" dangerouslySetInnerHTML={{__html:cadDefs}}/>}
    <div className="cmp-head">
      <div className="cmp-title">
        <span className="cad-brand cmp-brand"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <rect width="20" height="20" rx="1.5" fill="white"/><path d="M3 16V4h3l8 8V4h3v12h-3L6 8v8Z" fill="#21549a"/><path d="M8 4h4v4zM8 12v4h4z" fill="#269d91"/>
        </svg>Nest Studio</span>
        <h2 id="compare-title">六算法对比</h2><span className="cmp-project" title={doc.name}>{doc.name}</span>
        <strong>{done?ranked.length+' / 6 合格':finished+' / 6 完成'}</strong>
      {screen.toggle&&<button className="cmp-screen" onClick={screen.toggle}
        aria-label={screen.full?'退出全屏':'进入全屏'} title={screen.full?'退出全屏':'进入全屏'}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
          <path d={screen.full?'M9 3v6H3M15 3v6h6M3 15h6v6M21 15h-6v6':'M3 9V3h6M15 3h6v6M3 15v6h6M15 21h6v-6'}/>
        </svg>
      </button>}
      </div>
      <div className="cmp-settings">
        <Setting icon="library" label="零件总数" value={total+' 件'}/>
        <Setting icon="sheets" label="材料幅宽" value={displayLength(width,unit)+' '+unit}/>
        <Setting icon="dims" label="零件间距" value={displayLength(gap,unit)+' '+unit}/>
        <Setting icon="chart" label="每种算法时限" value={seconds+' 秒'+(doc.settings.timeLimitSeconds===null?'（自动）':'')}/>
      </div>
      <div className="cmp-progress" role="status">
        {done&&best&&<CadIcon name="check" size={18}/>}
        <span>{done?<>{cancelled?'已停止 · ':''}{summary}</>:status}</span>
        {!done&&<strong>{elapsed.toFixed(1)} / {seconds} s</strong>}
        {!done&&<progress aria-label="排样时间" max={seconds} value={elapsed}/>}
      </div>
    </div>
    {preview?<div className="cmp-detail">
      <div><button onClick={()=>setZoom(undefined)}>← 返回对比</button><strong>{algorithms[preview.engine]}</strong>
        <span>{labels[preview.status]}　{preview.elapsed.toFixed(2)} s</span></div>
      <div className="cmp-enlarged"><Layout doc={doc} result={preview.result} scale={preview.result.usedLengthMm} unit={unit}/></div>
      <p>材料利用率 <b>{utilization(preview.result).toFixed(2)}%</b>　用料长度 <b>{length(preview.result.usedLengthMm)} {unit}</b></p>
    </div>:<div className="cmp-scroll">
      {sorted.map(row=>{
        const name=algorithms[row.engine],result=visibleLayout(row)?row.result:undefined;
        const rank=done?rankOf(row,ranked):0;
        return <section key={row.engine} aria-label={name} data-engine={row.engine} data-state={row.status}
          className={'cmp-row'+(rank===1?' cmp-best':'')+(activeRow(row)?' cmp-active':'')}>
          <div className="cmp-card-head">
            <div className="cmp-name">
              {done?<i aria-label={rank?'第 '+rank+' 名':'无排名'}>{rank||'–'}</i>:<CadIcon name="fit" size={17}/>}
              <strong title={name}>{name}</strong>
            </div>
            <div className="cmp-state">
              <span>{labels[row.status]}</span>
              <span className="cmp-time" title="实际用时">{row.status==='waiting'||row.status==='skipped'?'—':row.elapsed.toFixed(2)+' s'}</span>
            </div>
          </div>
          <div className="cmp-visual">
            {result?<button className="cmp-image" aria-label={'放大 '+name} title="放大排样图" onClick={()=>setZoom(row.engine)}>
              <Layout doc={doc} result={result} scale={scale} unit={unit}/>
            </button>:<div className="cmp-empty" title={row.reason}>{row.reason||(activeRow(row)?'等待首个合格方案…':labels[row.status])}</div>}
          </div>
          <div className="cmp-metrics">
            <div className={result?'cmp-util':'cmp-pending'}>
              <small>材料利用率</small><strong>{result?utilization(result).toFixed(2)+'%':'—'}</strong>
            </div>
            <div className={result?'cmp-length':'cmp-pending'}>
              <small>用料长度</small><strong>{result?length(result.usedLengthMm):'—'}</strong>{result&&<small> {unit}</small>}
            </div>
            {result&&done&&<div className="cmp-action"><button className={rank===1?'primary':''}
              disabled={saving} aria-label={'应用 '+name} onClick={()=>onApply(row)}>应用</button></div>}
            {result&&<div aria-hidden="true" className="cmp-meter"><i style={{width:Math.min(100,utilization(result))+'%'}}/></div>}
          </div>
        </section>;
      })}
    </div>}
    {error&&<p className="cmp-error" role="alert">{error}</p>}
    <div className="cmp-foot">
      <p><CadIcon name={preview?'zoom':'compare'} size={20}/>{preview?'点击「返回对比」可查看全部算法。':done?'同一比例显示，按用料从短到长排列。点击排样图可放大。':'同一比例实时显示最佳合格方案。点击排样图可放大，停止后保留已出图的方案。'}</p>
      {done?<><button disabled={saving} onClick={onRepeat}><CadIcon name="refresh" size={17}/>重新对比</button>
        <button className="cmp-download primary" disabled={saving} onClick={save}><CadIcon name="export" size={19}/>{saving?'导出中…':'导出对比 ZIP'}</button>
        <button disabled={saving} onClick={onClose}>关闭</button></>:
        <button className="cmp-stop" disabled={stopping} onClick={()=>{setStopping(true);queue.current?.postMessage({type:'cancel'});}}>停止对比</button>}
    </div>
  </dialog>;
}
