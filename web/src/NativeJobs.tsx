import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import Modal from './components/Modal';
import {CadIcon} from './cad/Cad';
import {algorithms,type Algorithm} from './algorithms';
import {title,type Method} from './loading/compare/contest';
import {encode as encodeLinear,decode as decodeLinear} from './linear/model';
import {encode as encodeLoad,decode as decodeLoad} from './loading/model';
import type {LinearPlan} from './linear/solver';
import type {LoadPlan} from './loading/solver';
import {exportProject,importProject} from './import/project';
import type {Document as Sheet,Result} from './model';
import {active,chooseNative,getTask,listTasks,message,nativeEnabled,taskAction,
  type Summary,type Engine,type Task} from './nativeClient';
import './nativeJobs.css';

export type Restore={mode:'1d'|'3d';text:string}|{mode:'2d';document:Sheet;result:Result};
type Props={locked:boolean;open:(value:Restore)=>void};
const labels={
  queued:'排队中',starting:'准备中',running:'计算中',complete:'已完成',stopped:'已停止',failed:'未完成',limit:'已达时限'
};
function engineName(row:Engine){
  if(row.engine==='linear')return '一维下料';
  if(row.engine==='load')return '三维装载';
  if(row.engine in algorithms)return algorithms[row.engine as Algorithm];
  return title(row.engine as Method);
}
function description(row:Engine){
  if(row.result)return '用料 '+row.result.usedLengthMm.toFixed(2)+' mm';
  if(row.entry)return '装入 '+row.entry.score.count+' 件 · '+row.entry.score.bins+' 箱';
  if(row.output){
    const p=row.output.plan;
    return ('bars' in p?'使用 '+p.bars.length+' 根':'使用 '+p.bins.length+' 箱')+' · 未完成 '+p.unplaced.reduce((x,y)=>x+y,0)+' 件';
  }
  return row.reason||row.phase||'—';
}
function restore(task:Task,row:Engine):{name:string;text:string;value:Restore}{
  const req=task.request;
  if(req.kind==='linear'){
    const text=encodeLinear({draft:req.draft,plan:row.output!.plan as LinearPlan});
    decodeLinear(text);
    return {text,name:'一维下料单.json',value:{mode:'1d',text}};
  }
  if(req.kind==='load'||req.kind==='load-compare'){
    const text=encodeLoad({draft:req.draft,plan:(row.entry??row.output)!.plan as LoadPlan});
    decodeLoad(text);
    return {text,name:'三维装载单.json',value:{mode:'3d',text}};
  }
  const result=row.result!;
  const doc={...req.doc,settings:{...req.doc.settings,algorithm:row.engine as Algorithm},placements:result.placements};
  const text=exportProject(doc,req.revision,result);
  const checked=importProject(text);
  if(!checked.result)throw Error(checked.warnings?.join(' ')||'方案未通过校验。');
  return {text,name:'二维排样.sparrow-project.json',value:{mode:'2d',document:checked.document,result:checked.result}};
}
const formatTime=new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});

export function NativeJobs({locked,open}:Props){
  const [shown,show]=useState(false),[native,setNative]=useState(nativeEnabled);
  const [items,setItems]=useState<Summary[]>([]),[id,select]=useState('');
  const [task,setTask]=useState<Task>(),[error,setError]=useState(''),[connection,setConnection]=useState('');
  const [pending,setPending]=useState<{label:string;confirm:string;action:()=>void}>();
  const [refresh,reload]=useState(0);
  const activeId=items.find(s=>s.id===id)?.id??items[0]?.id;
  const selected=items.find(s=>s.id===activeId);
  const count=items.filter(active).length;
  const timer=useRef<number>(0);
  useEffect(()=>{
    let closed=false,sequence=0;
    async function load(){
      const n=++sequence;
      window.clearTimeout(timer.current);
      try{
        const result=await listTasks();
        if(!closed&&n===sequence){setItems(result);setConnection('');}
      }catch(e){if(!closed)setConnection(message(e));}
      if(!closed&&n===sequence)timer.current=window.setTimeout(load,shown?900:document.hidden?12000:4000);
    }
    void load();
    window.addEventListener('nest-jobs-changed',load);
    return ()=>{closed=true;window.clearTimeout(timer.current);window.removeEventListener('nest-jobs-changed',load);};
  },[shown,refresh]);
  useEffect(()=>{
    if(!shown||!activeId)return;
    let live=true;
    void getTask(activeId).then(data=>{if(live)setTask(data);}).catch(e=>{if(live)setError(message(e));});
    return ()=>{live=false;};
  },[activeId,selected?.rev,shown,refresh]);
  function close(){
    setPending(undefined);show(false);setTask(undefined);setError('');
  }
  async function act(action:'stop'|'delete'){
    if(!selected)return;
    try{
      await taskAction(selected.id,action);
      if(action==='delete'){setTask(undefined);select('');}
      setError('');reload(n=>n+1);
    }catch(e){setError(message(e));}
  }
  function use(row:Engine,download:boolean){
    if(!task)return;
    try{
      const result=restore(task,row);
      if(download){
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob([result.text],{type:'application/json'}));
        link.download=result.name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);
        return;
      }
      const apply=()=>{open(result.value);close();};
      if(result.value.mode==='2d')apply();
      else setPending({label:'打开后会替换此工作区的当前清单和方案，可在工作区撤销。',confirm:'打开方案',action:apply});
    }catch(e){setError(message(e));}
  }
  const current=task&&task.id===activeId?task:undefined;
  return <>
    <button className="cad-download native-jobs-trigger" onClick={()=>show(true)}
      title={(native?'本机后台计算':'浏览器计算')+' · 查看、停止或恢复本机任务'} aria-label="本机任务">
      <CadIcon name="properties" size={16}/><span>本机任务</span>{count>0&&<b>{count}</b>}
    </button>
    {shown&&createPortal(<Modal kind="jobs" title="本机任务" onClose={close}>
      <div className="native-jobs">
        <div className="nj-toolbar">
          <label>新任务的计算方式
            <select value={native?'native':'browser'} onChange={e=>{
              const on=e.target.value==='native';chooseNative(on);setNative(on);
            }}>
              <option value="native">本机后台计算</option><option value="browser">浏览器计算</option>
            </select>
          </label>
          <button onClick={()=>{setError('');reload(n=>n+1);}}>刷新</button>
        </div>
        <p className="nj-help">{native?'关闭网页后任务继续运行。重新打开本目录的服务，即可查看保存在 jobs 文件夹中的方案。':
          '新任务将在此标签页内计算，关闭网页会结束计算。已提交的本机任务不受影响。'}</p>
        {(error||connection)&&<p className="nj-error" role="alert">{error||connection}</p>}
        {!items.length?<div className="nj-empty"><CadIcon name="folder" size={35}/>
          <strong>暂无本机任务</strong><span>在工作区开始下料、排样、装载或一键对比后，可在这里查看结果。</span>
        </div>:<div className="nj-grid">
          <div className="nj-list" aria-label="任务列表">
            {items.map(s=><button key={s.id} type="button" aria-pressed={s.id===activeId} onClick={()=>{
              setError('');select(s.id);setPending(undefined);
            }}>
              <strong>{s.title}</strong>
              <span>{formatTime.format(s.created)} · {labels[s.state]}</span>
            </button>)}
          </div>
          <section>
            <div className="nj-heading"><strong>{selected?.title}</strong>
              {selected&&<button className="nj-action" onClick={()=>active(selected)?
                setPending({label:'停止此任务并保留已得到的方案？',confirm:'停止任务',action:()=>void act('stop')}):
                setPending({label:'删除本机保存的输入和全部方案？此操作无法撤销。',confirm:'删除记录',action:()=>void act('delete')})}>
                {active(selected)?'停止任务':'删除记录'}</button>}
            </div>
            {current?.rows.map(row=><div className="nj-result" key={row.engine}>
              <div><strong>{engineName(row)}</strong>
                <span>{labels[row.state]} · {row.elapsed.toFixed(2)} 秒</span>
                <span>{description(row)}</span></div>
              {(row.output||row.result||row.entry)&&<div className="nj-actions">
                <button onClick={()=>use(row,true)}>保存项目</button>
                <button className="nj-open primary" disabled={locked||!!pending} onClick={()=>use(row,false)}>打开方案</button>
              </div>}
            </div>)}
            {locked&&<p className="nj-help">工作区正在计算，完成或停止后即可打开其他方案。</p>}
          </section>
        </div>}
        {pending&&<div className="nj-confirm" role="alert"><span>{pending.label}</span>
          <button onClick={()=>setPending(undefined)}>取消</button>
          <button className="nj-open primary" onClick={()=>{setPending(undefined);pending.action();}}>{pending.confirm}</button>
        </div>}
      </div>
    </Modal>,document.querySelector('.app')!)}
  </>;
}
