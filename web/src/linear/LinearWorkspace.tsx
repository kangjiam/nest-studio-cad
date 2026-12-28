import {nativeEnabled,localWorker} from '../nativeClient';
import {memo,useEffect,useMemo,useRef,useState} from 'react';
import {useDismissibleMenu} from '../components/useDismissibleMenu';
import {color,Icon} from './Icon';
import {Help,ImportDialog,saveFile} from './ImportDialog';
import {checkPlan,names,decode,emptyDraft,encode,example,readInput,storageKey,
  type Draft,type Job,type Part,type Stock} from './model';
import {partTableCsv} from './csv';
import {LinearPrint,Results} from './Results';
import {useReport} from '../cad/PrintReport';
import {cutColor} from './CadCutChart';
import './linear.css';
import {CadIcon,useCadDesktop} from '../cad/Cad';
import {CadLinear} from './CadLinear';

function initial():{job:Job;auto:boolean;warning?:string}{
  try{
    const saved=localStorage.getItem(storageKey);
    if(saved)return {job:decode(saved,true),auto:false};
  }catch{
    return {job:{draft:example()},auto:true,warning:'无法读取上次下料单，已载入示例。可从文件打开备份。'};
  }
  return {job:{draft:example()},auto:true};
}

function NumberField({title,value,onEdit,optional=false,integer=false,zero=false}:{
  title:string;value:string;onEdit:(value:string)=>void;optional?:boolean;integer?:boolean;zero?:boolean
}){
  return <input type="number" inputMode={integer?'numeric':'decimal'} aria-label={title} title={title}
    min={zero?0:integer?1:0.001} max={1000000} required={!optional}
    step={integer?1:0.001} placeholder={optional?'不限':'—'} value={value}
    onChange={e=>onEdit(e.target.value)}/>;
}

function LinearPage({active,running,incoming}:{active:boolean;running:boolean;incoming?:{text:string}}){
  const desktop=useCadDesktop();
  const [start]=useState(initial);
  const explicit=useRef(false);
  const restored=useRef<{text:string}|undefined>(undefined);
  useEffect(()=>{
    if(!incoming||restored.current===incoming)return;
    restored.current=incoming;
    try{apply(decode(incoming.text));}
    catch(e){setError((e as Error).message);}
  },[incoming]);
  const [job,setJob]=useState(start.job),{draft}=job;
  const [busy,setBusy]=useState(start.auto);
  const [saved,setSaved]=useState(false);
  const [error,setError]=useState(start.warning??'');
  const [dialog,setDialog]=useState<'help'|'parts'>();
  const [isExample,setIsExample]=useState(()=>JSON.stringify(draft)===JSON.stringify(example()));
  const fileMenu=useRef<HTMLDetailsElement>(null),projectInput=useRef<HTMLInputElement>(null);
  const editor=useRef<HTMLDivElement>(null),report=useRef<HTMLDivElement>(null);
  const past=useRef<Job[]>([]),future=useRef<Job[]>([]);
  const editKey=useRef('');
  const wasEdited=useRef(false);
  useDismissibleMenu(fileMenu);
  const printing=useReport(active&&!!job.plan);
  const validation=useMemo(()=>{
    try{return {input:readInput(draft)};}
    catch(e){return {error:(e as Error).message};}
  },[draft]);

  useEffect(()=>{
    if(start.warning&&!wasEdited.current)return;
    try{localStorage.setItem(storageKey,encode(job));setSaved(true);}
    catch{setSaved(false);}
  },[job,start]);

  useEffect(()=>{
    if(!busy||!validation.input)return;
    const input=validation.input;
    let worker:Worker|undefined;
    let live=true;
    function fail(reason:string) {
      if(!live)return;
      setBusy(false);setError(reason);
    }
    try{
      worker=explicit.current&&nativeEnabled()?localWorker('linear',draft):new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
      worker.onerror=e=>fail(e.message||'计算进程未启动，请刷新页面后重试。');
      worker.onmessage=({data})=>{
        if(!live)return;
        if(data.error){fail(data.error);return;}
        try{
          checkPlan(input,data.plan);
          setJob(current=>current.draft===draft?{draft,plan:data.plan}:current);
          setBusy(false);
        }catch{fail('下料方案校验失败，请调整参数后重试。');}
      };
      worker.postMessage(input);
    }catch{fail('无法启动计算进程，请刷新页面后重试。');}
    return ()=>{live=false;worker?.terminate();};
  },[busy,draft,validation]);

  function apply(next:Job,key='',run=false){
    if(!key||key!==editKey.current){
      past.current.push(job);
      if(past.current.length>60)past.current.shift();
    }
    future.current=[];
    replace(next,run);
    editKey.current=key;
  }
  function replace(next:Job,run=false){
    editKey.current='';
    wasEdited.current=true;
    setIsExample(JSON.stringify(next.draft)===JSON.stringify(example()));
    explicit.current=false;setJob(next);setError('');setBusy(run);
  }
  function update(fields:Partial<Draft>,key=''){apply({draft:{...draft,...fields}},key);}
  function restore(redo:boolean){
    const next=(redo?future:past).current.pop();
    if(!next)return;
    (redo?past:future).current.push(job);replace(next);
  }
  function run(){
    if(busy){setBusy(false);return;}
    if(validation.error){setError(validation.error);return;}
    explicit.current=true;setBusy(true);setError('');
    report.current?.querySelector('.lc-result-body')?.scrollTo(0,0);
    if(matchMedia('(max-width: 849px)').matches)report.current?.scrollIntoView({block:'start'});
  }
  function add(kind:'stock'|'part'){
    if(kind==='stock')update({stocks:[...draft.stocks,{length:'',quantity:''}]});
    else update({parts:[...draft.parts,{name:'',length:'',quantity:'1'}]});
    requestAnimationFrame(()=>{
      const row=editor.current?.querySelector('.lc-'+kind+'-row:last-of-type');
      const field=row?.querySelector<HTMLInputElement>('input[type=number]');
      field?.focus();field?.scrollIntoView({block:'nearest'});
    });
  }
  function changePart(i:number,field:keyof Part,value:string){
    update({parts:draft.parts.map((p,j)=>i===j?{...p,[field]:value}:p)},'p'+i+field);
  }
  function changeStock(i:number,field:keyof Stock,value:string){
    update({stocks:draft.stocks.map((s,j)=>i===j?{...s,[field]:value}:s)},'s'+i+field);
  }
  async function open(file:File) {
    try{
      if(file.size>2*1024*1024)throw Error('下料单文件不能超过 2 MB。');
      const next=decode(await file.text());
      apply(next);
    }catch(e){setError((e as Error).message);}
  }
  function save(){
    if(validation.error){setError(validation.error);return;}
    saveFile('一维下料单.json',encode(job));
  }
  const total=draft.parts.reduce((n,p)=>n+Number(p.quantity),0);
  const files=<>
    <details ref={fileMenu} className="lc-files">
      <summary title="文件"><Icon name="folder"/>{!desktop&&'文件'}<Icon name="down" size={13}/></summary>
      <div onClick={()=>{fileMenu.current!.open=false;}}>
        <button onClick={()=>apply({draft:emptyDraft()})}><CadIcon name="new" size={17}/>新建下料单</button>
        <button onClick={()=>projectInput.current?.click()}><CadIcon name="open" size={17}/>打开下料单</button>
        <button onClick={save}><CadIcon name="save" size={17}/>保存下料单</button>
        <button disabled={!draft.parts.length} onClick={()=>saveFile('零件表.csv',partTableCsv(draft.parts))}><CadIcon name="export" size={17}/>导出零件表</button>
        <button onClick={()=>apply({draft:example()},'',true)}><CadIcon name="folder" size={17}/>载入示例</button>
      </div>
    </details>
    <input hidden type="file" accept=".json" ref={projectInput} onChange={e=>{
      if(e.target.files?.[0])void open(e.target.files[0]);e.target.value='';
    }}/>
  </>;
  return <main className={desktop?'linear cad-page':'linear'} aria-labelledby="linear-heading" hidden={!active}
    onBlurCapture={()=>{editKey.current='';}}
    onKeyDown={e=>{
      if(dialog||e.nativeEvent.isComposing||(e.target as HTMLElement).closest('dialog'))return;
      if((e.ctrlKey||e.metaKey)&&['y','z'].includes(e.key.toLowerCase())){
        e.preventDefault();restore(e.shiftKey||e.key.toLowerCase()==='y');
      }
    }}>
    {printing.view&&job.plan&&validation.input&&<LinearPrint view={printing.view} project={isExample?'铝型材框架':undefined}
      layout={{input:validation.input,plan:job.plan,labels:names(draft),palette:cutColor}}/>}
    {desktop?<CadLinear preview={printing.open} {...{active,running,job,busy,saved,error,isExample,update,changePart,changeStock,restore,run,add,files,save}}
        input={validation.input} canUndo={!!past.current.length} canRedo={!!future.current.length}
        create={()=>apply({draft:emptyDraft()})} open={()=>projectInput.current?.click()}
        file={()=>fileMenu.current?.querySelector('summary')?.click()} help={()=>setDialog('help')}
        importParts={()=>setDialog('parts')}/>:<>
    <aside className="lc-sidebar" aria-label="下料参数">
      <div className="lc-top">
        <h1 id="linear-heading">一维下料</h1>
        {isExample&&<span className="lc-sample">示例</span>}
        {files}
        <button className="lc-plain" title="一维下料说明" aria-label="一维下料说明" onClick={()=>setDialog('help')}><Icon name="help" size={18}/></button>
      </div>
      <div className="lc-editor" ref={editor}>
        <section>
          <div className="lc-heading"><h2>原料规格</h2>
            <button disabled={draft.stocks.length>=20} className="lc-link" onClick={()=>add('stock')}><Icon name="plus"/>添加原料</button></div>
          <div className="lc-stock-grid lc-labels"><span>原料长度 (mm)</span><span>可用根数</span></div>
          {draft.stocks.map((s,i)=><div key={i} className="lc-stock-grid lc-stock-row">
            <NumberField title={'原料长度 '+(i+1)} value={s.length} onEdit={v=>changeStock(i,'length',v)}/>
            <NumberField title={'原料数量 '+(i+1)} value={s.quantity} optional integer onEdit={v=>changeStock(i,'quantity',v)}/>
            <button className="lc-plain lc-remove" aria-label={'删除原料 '+(i+1)} title="删除原料" disabled={draft.stocks.length===1}
              onClick={()=>update({stocks:draft.stocks.filter((_,j)=>i!==j)})}><Icon name="trash"/></button>
          </div>)}
        </section>
        <section>
          <div className="lc-heading"><h2>切割参数 <small>mm</small></h2></div>
          <div className="lc-params">
            {([['kerf','锯缝宽度'],['trimStart','料头预留'],['trimEnd','料尾预留']] as const).map(([key,label])=>
              <label key={key}>{label}<NumberField title={label} value={draft[key]} zero onEdit={v=>update({[key]:v},key)}/></label>)}
          </div>
          <label className="lc-goal">下料目标
            <select value={draft.goal} onChange={e=>update({goal:e.target.value as Draft['goal']})}>
              <option value="length">用料总长最短</option>
              <option value="bars">用料根数最少</option>
            </select>
          </label>
        </section>
        <section>
          <div className="lc-heading"><h2>零件清单 <small>{draft.parts.length} 种 · {Number.isInteger(total)&&total>=0&&total<=5000?total:'—'} 件</small></h2>
            <button className="lc-link" onClick={()=>setDialog('parts')}><Icon name="import"/>导入零件</button></div>
          <div className="lc-part-grid lc-labels"><span>零件名称</span><span>长度 (mm)</span><span>数量</span></div>
          {draft.parts.map((p,i)=><div className="lc-part-grid lc-part-row" key={i}>
            <div className="lc-name"><i className="lc-dot" style={{background:color(i)}}/>
              <input aria-label={'零件名称 '+(i+1)} title={p.name} maxLength={60} placeholder={'零件 '+(i+1)} value={p.name}
                onChange={e=>changePart(i,'name',e.target.value)}/></div>
            <NumberField title={'零件长度 '+(i+1)} value={p.length} onEdit={v=>changePart(i,'length',v)}/>
            <NumberField title={'零件数量 '+(i+1)} value={p.quantity} integer onEdit={v=>changePart(i,'quantity',v)}/>
            <button className="lc-plain lc-remove" aria-label={'删除零件 '+(i+1)} title="删除零件"
              onClick={()=>update({parts:draft.parts.filter((_,j)=>i!==j)})}><Icon name="cross"/></button>
          </div>)}
          <button className="lc-add" disabled={draft.parts.length>=200} onClick={()=>add('part')}><Icon name="plus"/>添加零件</button>
        </section>
      </div>
      <div className="lc-actions">
        {active&&running&&<p className="mode-running" role="status">二维排样仍在运行，切回后可查看进度。</p>}
        {error&&<p role="alert" className="lc-error">{error}</p>}
        <div className="lc-row-actions">
          <button aria-label="撤销下料编辑" title="撤销下料编辑" disabled={!past.current.length} onClick={()=>restore(false)}><Icon name="undo"/></button>
          <button aria-label="重做下料编辑" title="重做下料编辑" disabled={!future.current.length} onClick={()=>restore(true)}><Icon name="redo"/></button>
          <button className="lc-run" onClick={run}><Icon name={busy?'stop':'play'}/>{busy?'停止计算':'开始下料'}</button>
        </div>
        <small className={saved?'':'lc-error'}>{saved?'已自动保存到此浏览器':'未自动保存，请使用「文件」另存下料单'}</small>
      </div>
    </aside>
    <div ref={report} className="lc-report">
      <Results job={job} input={validation.input} busy={busy} save={saveFile} preview={printing.open}/>
    </div>
    </>}
    {dialog==='parts'&&<ImportDialog current={draft.parts} onClose={()=>setDialog(undefined)}
      onApply={parts=>{update({parts});setDialog(undefined);}}/>}
    {dialog==='help'&&<Help onClose={()=>setDialog(undefined)}/>}
  </main>;
}

// Preserve an in-progress cut list when navigating away. Never start work for a 2D-only session.
export const LinearWorkspace=memo(function LinearWorkspace(props:{active:boolean;running:boolean;incoming?:{text:string}}){
  const [visited,setVisited]=useState(false);
  useEffect(()=>{if(props.active)setVisited(true);},[props.active]);
  return props.active||visited?<LinearPage {...props}/>:null;
});
