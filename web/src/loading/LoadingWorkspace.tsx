import {nativeEnabled,localWorker} from '../nativeClient';
import {memo,useEffect,useMemo,useRef,useState} from 'react';
import {useDismissibleMenu} from '../components/useDismissibleMenu';
import {color,Icon} from '../linear/Icon';
import {saveFile} from '../linear/ImportDialog';
import {LoadHelp,LoadImport} from './Dialogs';
import {SketchEditor} from '../sketch/SketchEditor';
import {cargoTableCsv,type CargoRow} from './csv';
import {checkLoadPlan} from './validate';
import {PlanningTools,PriorityDialog,DiagnosisDialog,comparison,type Notice,type ToolDialog} from './PlanningTools';
import type {SearchProgress} from './repack';
import {MoveDialog} from './MoveDialog';
import {LoadComparison} from './compare/LoadComparison';
import {contest,title,eligible,type Contest,type Row} from './compare/contest';
import {blankPlan,checkLocks,editPreservingLocks,lockCount,pinned,setLock,type EditJob} from './manualPlan';
import type {LoadPlan} from './solver';
import {SpaceDialog} from './SpaceDialog';
import {ManualRotation} from './ManualRotation';
import {withRotation} from './orientation';
import {decode,editCargo,emptyDraft,encode,example,names,newCargo,presets,readInput,storageKey,
  type BinFields,type Draft,type EditField,type Job} from './model';
import {Report,LoadPrint} from './Report';
import {useReport} from '../cad/PrintReport';
import {CadIcon,useCadDesktop} from '../cad/Cad';
import './loading.css';
import {CadLoading,FootprintIcon} from './CadLoading';

function initial():{job:Job;auto:boolean;warning?:string}{
  try{
    const saved=localStorage.getItem(storageKey);
    if(saved)return {job:decode(saved,true),auto:false};
  }catch{
    return {job:{draft:example()},auto:true,warning:'无法读取上次装载单，已载入示例。可从文件打开备份。'};
  }
  return {job:{draft:example()},auto:true};
}
const sides=[['length','长度'],['width','宽度'],['height','高度']] as const;
function NumberField({title,label,value,onEdit,optional=false,weight=false,max=100000}:{
  title:string;label:string;value:string;onEdit:(v:string)=>void;optional?:boolean;weight?:boolean;max?:number
}){
  return <label>{label}<input type="number" inputMode={weight?'decimal':'numeric'} aria-label={title}
    min={weight?(optional?0.001:0):1} max={max} required={!optional} step={weight?0.001:1}
    placeholder={optional?'不限':'—'} value={value} onChange={e=>onEdit(e.target.value)}/></label>;
}

type ItemProps={row:CargoRow;index:number;bin:BinFields;mini?:boolean;onTurn:(turn:number)=>void;
  change:(field:EditField,value:string|boolean)=>void};
function ItemRow({row,index,open,toggle,change,remove,onTurn,bin}:ItemProps&{open:boolean;toggle:()=>void;remove:()=>void}){
  const n=index+1;
  return <div className={'load-item'+(open?' expanded':'')}>
    <div className="load-item-head">
      <button className="load-expand" onClick={toggle} aria-expanded={open}>
        {row.footprint?<FootprintIcon points={row.footprint} fill={color(index)} size={23}/>:<i className="lc-dot" style={{background:color(index)}}/>}
        <strong>{row.priority?'★ ':''}{row.name.trim()||'货物 '+n}</strong>
        <small>{row.length||'—'} × {row.width||'—'} × {row.height||'—'}</small>
        <span>× {row.quantity||'—'}</span><Icon name="down" size={14}/>
      </button>
      <button className="lc-plain lc-remove" aria-label={'删除货物 '+n} title="删除货物" onClick={remove}><Icon name="trash" size={15}/></button>
    </div>
    {open&&<ItemFields row={row} index={index} change={change} onTurn={onTurn} bin={bin} mini/>}
  </div>;
}
function ItemFields({row,index,change,onTurn,bin,mini}:ItemProps){
  const n=index+1;
  return <div className="load-edit">
      {row.footprint&&<p className="load-outline-note">异形底面 · {row.footprint.length} 个顶点。修改长宽会沿对应方向缩放底面。</p>}
      <div className="load-fields">
        <label className="wide">货物名称<input aria-label={'货物名称 '+n} value={row.name} maxLength={60}
          placeholder={'货物 '+n} onChange={e=>change('name',e.target.value)}/></label>
        <NumberField label="数量" title={'货物数量 '+n} max={1000} value={row.quantity} onEdit={v=>change('quantity',v)}/>
      </div>
      <div className="load-fields">{sides.map(([key,label])=>
        <NumberField key={key} label={label[0]+' (mm)'} title={'货物'+label+' '+n}
          value={row[key]} onEdit={v=>change(key,v)}/>)}</div>
      <div className="load-fields">
        <NumberField label="单重 (kg)" title={'货物单重 '+n} value={row.weight} weight max={1000000} onEdit={v=>change('weight',v)}/>
        <label className="wide">旋转方式<select aria-label={'货物旋转 '+n} value={row.rotation} onChange={e=>change('rotation',e.target.value)}>
          <option value="fixed">固定方向</option><option value="upright">仅水平旋转</option><option value="free">任意直角旋转</option>
          {row.footprint&&<option value="manual">手动旋转</option>}
        </select></label>
      </div>
      {row.footprint&&<ManualRotation row={row} onTurn={onTurn} bin={bin} mini={mini}/>}
      <label className="load-check load-priority"><input type="checkbox" aria-label={'优先装载 '+n} checked={!!row.priority}
        onChange={e=>change('priority',e.target.checked)}/>优先装载</label>
      <label className="load-check"><input type="checkbox" aria-label={'允许顶面堆叠 '+n} checked={row.stackable}
        onChange={e=>change('stackable',e.target.checked)}/>允许顶面堆叠</label>
    </div>;
}

function Page({active,running,incoming}:{active:boolean;running:boolean;incoming?:{text:string}}){
  const desktop=useCadDesktop();
  const [start]=useState(initial);
  const explicit=useRef(false);
  const restored=useRef<{text:string}|undefined>(undefined);
  useEffect(()=>{
    if(!incoming||restored.current===incoming)return;
    restored.current=incoming;
    try{apply(decode(incoming.text));setExpanded(0);}
    catch(e){setError((e as Error).message);}
  },[incoming]);
  const [job,setJob]=useState<EditJob>(start.job),{draft}=job;
  const [mode,setMode]=useState<'run'|'repack'|'local'|undefined>(start.auto?'run':undefined);
  const busy=!!mode;
  const [progress,setProgress]=useState<SearchProgress>();
  const [notice,setNotice]=useState<Notice>();
  const [analysisBin,setAnalysisBin]=useState(0);
  const [focusBin,setFocusBin]=useState(0);
  const [manualPick,setManualPick]=useState<number>();
  const [comparisonBatch,setComparisonBatch]=useState<Contest>();
  const [comparisonSeconds,setComparisonSeconds]=useState(10);
  const [saved,setSaved]=useState(false);
  const [error,setError]=useState(start.warning??'');
  const [dialog,setDialog]=useState<'help'|'import'|'draw'|ToolDialog>();
  const [expanded,setExpanded]=useState(()=>desktop&&JSON.stringify(start.job.draft)===JSON.stringify(example())?-1:0);
  const fileMenu=useRef<HTMLDetailsElement>(null),fileInput=useRef<HTMLInputElement>(null);
  const editor=useRef<HTMLDivElement>(null),report=useRef<HTMLDivElement>(null);
  const past=useRef<EditJob[]>([]),future=useRef<EditJob[]>([]);
  const editKey=useRef('');
  const edited=useRef(false);
  useDismissibleMenu(fileMenu);

  const validation=useMemo(()=>{
    if(job.hold)return {error:job.hold.warning};
    try{return {input:readInput(draft)};}
    catch(e){return {error:(e as Error).message};}
  },[draft,job.hold]);
  const isExample=JSON.stringify(draft)===JSON.stringify(example());
  useEffect(()=>{
    if(start.warning&&!edited.current||job.hold)return;
    try{localStorage.setItem(storageKey,encode(job));setSaved(true);}
    catch{setSaved(false);}
  },[job,start]);
  useEffect(()=>{
    if(!mode||!validation.input)return;
    const input=validation.input;
    let worker:Worker|undefined;
    let live=true;
    const fail=(reason:string)=>{if(live){setMode(undefined);setProgress(undefined);setError(reason);}};
    try{
      worker=explicit.current&&nativeEnabled()?localWorker('load',draft):new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
      worker.onerror=e=>fail(e.message||'装载计算进程异常，请检查参数后重试。');
      worker.onmessage=({data})=>{
        if(!live)return;
        if(data.error){fail(data.error);return;}
        if(data.progress){setProgress(data.progress);return;}
        try{
          checkLoadPlan(input,data.plan);
          if(job.plan)checkLocks(job.plan,data.plan);
          if(mode!=='run'||pinned(job.plan)){
            if(!job.plan||data.improved){
              apply({draft,plan:data.plan});
              if(mode==='local')setFocusBin(analysisBin);
            }
            const result=comparison(input,job.plan,data.plan,data.attempts,data.improved);
            if(data.improved&&mode==='local')result.text='局部重排完成';
            if(pinned(job.plan))result.details=(result.details??'')+'　保留 '+lockCount(job.plan!)+' 件锁定货物';
            setNotice(result);
          }else setJob(current=>current.draft===draft?{draft,plan:data.plan}:current);
          setMode(undefined);setProgress(undefined);
        }catch(e){fail('装载方案未通过校验。'+(e as Error).message);}
      };
      worker.postMessage(mode==='local'?{action:mode,input,plan:job.plan,box:analysisBin}:
        mode==='repack'||pinned(job.plan)?{action:'repack',input,plan:job.plan}:{action:mode,input});
    }catch{fail('无法启动装载计算进程，请刷新页面后重试。');}
    return ()=>{live=false;worker?.terminate();};
  },[mode,draft,validation,job,analysisBin]);

  function replace(next:EditJob,run=false){
    editKey.current='';edited.current=true;
    setFocusBin(0);explicit.current=false;setJob(next);setMode(run?'run':undefined);setError('');setProgress(undefined);setNotice(undefined);
  }
  function apply(next:EditJob,key='',run=false){
    if(!key||key!==editKey.current){
      past.current.push(job);
      if(past.current.length>60)past.current.shift();
    }
    future.current=[];
    replace(next,run);editKey.current=key;
  }
  function restore(redo:boolean){
    const next=(redo?future:past).current.pop();
    if(!next)return;
    (redo?past:future).current.push(job);replace(next);
    setExpanded(i=>Math.min(i,next.draft.items.length-1));
  }
  function update(changes:Partial<Draft>,key='',replaceList=false){
    const next=editPreservingLocks(job,{...draft,...changes},replaceList);
    apply(next,key);
    const previous=job.plan??job.hold?.plan;
    if(next.plan&&previous&&next.plan.bins.flat().length<previous.bins.flat().length)
      setNotice({text:'已保留锁定件和支撑',details:'请重新计算其余货物。'});
  }
  function setBin(field:keyof BinFields,v:string){update({bin:{...draft.bin,[field]:v}},field);}
  function changeItem(i:number,field:EditField,value:string|boolean){
    if(field==='priority'){prioritize(draft.items.map((s,j)=>i===j?!!value:!!s.priority),false);return;}
    update({items:draft.items.map((p,j)=>i===j?editCargo(p,field,value):p)},field==='rotation'?'':'item'+i+field);
  }
  function turnItem(i:number,turn:number){
    update({items:draft.items.map((p,j)=>i===j?withRotation(p,'manual',turn):p)});
  }
  async function addSketch(row:CargoRow){
    if(draft.items.length>=100)throw Error('每单最多 100 种货物。');
    // Accept a new drawing even if the container or another row is unfinished.
    const {items:[item]}=readInput({...emptyDraft(),items:[row]});
    const other=draft.items.reduce((sum,p)=>sum+(Number(p.quantity)>0?Number(p.quantity):0),0);
    if(item.quantity+other>1000)throw Error('添加后超过每单 1,000 件的上限，请减少数量。');
    update({items:[...draft.items,row]});
    expand(draft.items.length);
  }
  function expand(i:number){
    setExpanded(i);
    requestAnimationFrame(()=>{
      const row=editor.current?.querySelector('.load-item.expanded');
      row?.scrollIntoView({block:'nearest'});
    });
  }
  function prioritize(flags:boolean[],repack:boolean){
    setDialog(undefined);
    const changed=flags.some((v,i)=>v!==!!draft.items[i].priority);
    if(changed){
      // Priority changes the objective only. Keep the valid arrangement
      // visible, and use it as the baseline for a later rearrangement.
      const items=draft.items.map((s,i)=>editCargo(s,'priority',flags[i]));
      apply({...job,draft:{...draft,items}});
      if(!repack&&job.plan)setNotice({text:'优先装载设置已保存',details:'重新计算或全局重排后生效。'});
    }
    if(repack)calculate('repack');
  }
  function run(){calculate('run');}
  function calculate(action:'run'|'repack'|'local'){
    if(busy){
      if(mode==='repack'||mode==='local'||pinned(job.plan))setNotice({text:job.plan?'已停止重排，保留当前方案。':'已停止重排。'});
      setMode(undefined);setProgress(undefined);return;
    }
    if(validation.error){
      setError(validation.error);
      const match=validation.error.match(/第 (\d+) 种货物/);
      if(match)expand(Number(match[1])-1);
      return;
    }
    explicit.current=true;setMode(action);setError('');setNotice(undefined);setProgress(undefined);
    if(matchMedia('(max-width:849px)').matches)report.current?.scrollIntoView({block:'start'});
  }
  function save(){
    if(validation.error){setError(validation.error);return;}
    saveFile('三维装载单.json',encode(job));
  }
  async function open(file:File){
    try{
      if(file.size>4*1024*1024)throw Error('装载单不能超过 4 MB。');
      apply(decode(await file.text()));setExpanded(0);
    }catch(e){setError((e as Error).message);}
  }
  const total=draft.items.reduce((s,p)=>s+Number(p.quantity),0);
  const preset=presets.findIndex(p=>sides.every(([key])=>p[key]===draft.bin[key]));
  const printing=useReport(active&&!!job.plan);
  const layout=job.plan&&validation.input?{input:validation.input,plan:job.plan,labels:names(draft)}:undefined;
  const openSpace=(index:number)=>{setAnalysisBin(index);setDialog('vacancy');};
  const close=()=>setDialog(undefined);
  const inspect=()=>setDialog('shortfall');
  const reflow=()=>{close();calculate('repack');};
  function openMove(index:number,pick?:number){
    if(busy)return;
    if(!validation.input){setError(validation.error??'请先填写货物。');return;}
    setManualPick(pick);setAnalysisBin(index);setDialog('arrange');
  }
  function commitPlan(plan:LoadPlan,index:number){
    apply({draft,plan});setFocusBin(index);close();
    setNotice({text:'手动调整已应用',details:'已锁定 '+lockCount(plan)+' 件，可撤销本次调整。'});
  }
  function quickLock(box:number,index:number){
    if(!job.plan||busy)return;
    const value=!job.plan.bins[box][index].locked;
    const plan=setLock(job.plan,box,index,value);
    apply({draft,plan});setFocusBin(box);
    setNotice({text:value?'位置和朝向已锁定':'已解除位置锁定',details:'第 '+(box+1)+' 箱 · 已锁定 '+lockCount(plan)+' 件'});
  }
  function startComparison(){
    if(busy)return;
    if(!validation.input){setError(validation.error??'请先填写货物。');return;}
    try{
      setComparisonBatch(contest(validation.input,job.plan,comparisonSeconds));
      setError('');
    }catch(e){setError((e as Error).message);}
  }
  function acceptComparison(row:Row){
    if(!eligible(row)||!validation.input||comparisonBatch?.input!==validation.input)
      throw Error('装载参数已更改，请重新对比。');
    const {plan,score}=row.entry;
    checkLoadPlan(validation.input,plan);
    if(job.plan)checkLocks(job.plan,plan);
    apply({draft,plan});
    setComparisonBatch(undefined);
    setNotice({text:'已采用 '+title(row.id)+' 装载方案',details:'已装 '+score.count+' / '+total+' 件 · 使用 '+score.bins+' 箱',
      undo:true,undoLabel:'撤销采用'});
  }
  const tools=(index:number)=><PlanningTools compare={startComparison} {...{draft,layout,busy,notice,progress}}
    warning={job.hold?.warning} unlock={()=>apply({draft})} global={mode==='repack'}
    local={mode==='local'} adjust={()=>{setAnalysisBin(index);calculate('local');}}
    open={kind=>kind==='vacancy'?openSpace(index):kind==='arrange'?openMove(index):setDialog(kind)}
    run={reflow} undo={()=>restore(false)} dismiss={()=>setNotice(undefined)}/>;
  const actions={
    new:()=>{apply({draft:emptyDraft()});setExpanded(0);},
    open:()=>fileInput.current?.click(),save,
    undo:()=>restore(false),redo:()=>restore(true),help:()=>setDialog('help'),
    example:()=>{apply({draft:example()},'',true);setExpanded(desktop?-1:0);},
    importItems:()=>setDialog('import'),
    draw:()=>setDialog('draw'),
    add:()=>{if(draft.items.length<100){update({items:[...draft.items,newCargo()]});expand(draft.items.length);}},
    remove:(i:number)=>{update({items:draft.items.filter((_,n)=>n!==i)});setExpanded(expanded>i?expanded-1:expanded===i?-1:expanded);},
  };
  return <><main className={'loading'+(desktop?' cad-page':'')} aria-labelledby="loading-heading" hidden={!active}
    onBlurCapture={()=>{editKey.current='';}}
    onKeyDown={e=>{
      if(dialog||comparisonBatch||e.nativeEvent.isComposing)return;
      if((e.ctrlKey||e.metaKey)&&['y','z'].includes(e.key.toLowerCase())){
        e.preventDefault();restore(e.shiftKey||e.key.toLowerCase()==='y');
      }
    }}>
    <input hidden type="file" accept=".json" ref={fileInput} onChange={e=>{
      if(e.target.files?.[0])void open(e.target.files[0]);e.target.value='';
    }}/>
    {printing.view&&layout&&<LoadPrint view={printing.view} layout={layout} project={isExample?'设备配件装箱':undefined}/>}
    {desktop?<CadLoading savingPaused={!!job.hold} {...{focusBin,quickLock,openMove}} tools={tools} inspect={inspect} preview={printing.open} {...{active,running,saved,error,busy,draft,layout,isExample,actions,update,setBin,
      run,expanded,expand,editor,preset,total}} canUndo={!!past.current.length} canRedo={!!future.current.length}
      fields={i=><ItemFields row={draft.items[i]} index={i} bin={draft.bin} onTurn={turn=>turnItem(i,turn)}
        change={(field,v)=>changeItem(i,field,v)}/>}/>:
    <><aside className="lc-sidebar" aria-label="装载参数">
      <div className="lc-top">
        <h1 id="loading-heading">三维装载</h1>
        {isExample&&<span className="lc-sample">示例</span>}
        <details ref={fileMenu} className="lc-files">
          <summary><Icon name="folder"/>文件<Icon name="down" size={13}/></summary>
          <div onClick={()=>{fileMenu.current!.open=false;}}>
            <button onClick={actions.new}><CadIcon name="new" size={17}/>新建装载单</button>
            <button onClick={actions.open}><CadIcon name="open" size={17}/>打开装载单</button>
            <button onClick={save}><CadIcon name="save" size={17}/>保存装载单</button>
            <button disabled={!draft.items.length} onClick={()=>saveFile('货物表.csv',cargoTableCsv(draft.items))}><CadIcon name="export" size={17}/>导出货物表</button>
            <button onClick={actions.example}><CadIcon name="folder" size={17}/>载入示例</button>
          </div>
        </details>
        <button className="lc-plain" title="三维装载说明" aria-label="三维装载说明" onClick={()=>setDialog('help')}><Icon name="help" size={18}/></button>
      </div>
      <div className="lc-editor" ref={editor}>
        <section>
          <div className="lc-heading"><h2>容器内尺寸 <small>mm</small></h2>
            <select className="load-preset" aria-label="容器尺寸预设" value={preset} onChange={e=>{
              const p=presets[Number(e.target.value)];
              if(p)update({bin:{...draft.bin,length:p.length,width:p.width,height:p.height}});
              else update({bin:{...draft.bin,length:'',width:'',height:''}});
            }}>
              <option value={-1}>自定义尺寸</option>
              {presets.map((p,i)=><option value={i} key={i}>{p.name} · {p.length} × {p.width} × {p.height}</option>)}
            </select>
          </div>
          <div className="load-fields">{sides.map(([key,label])=>
            <NumberField key={key} title={'容器'+label} label={label} value={draft.bin[key]} onEdit={v=>setBin(key,v)}/>)}</div>
          <div className="load-fields two">
            <NumberField title="最大载重" label="单箱最大载重 (kg)" weight optional max={1e9} value={draft.bin.capacity} onEdit={v=>setBin('capacity',v)}/>
            <NumberField title="容器数量" label="容器数量" optional max={1000} value={draft.bin.limit} onEdit={v=>setBin('limit',v)}/>
          </div>
          <label className="lc-goal">装载目标<select value={draft.goal} onChange={e=>update({goal:e.target.value as Draft['goal']})}>
            <option value="count">优先装入更多件数</option><option value="volume">优先装入更大体积</option>
          </select></label>
        </section>
        <section>
          <div className="lc-heading load-heading"><h2>货物清单 <small>{draft.items.length} 种 · {total>=0&&total<=1000&&Number.isInteger(total)?total:'—'} 件</small></h2>
            <div className="lc-row-actions">
              <button className="lc-link" onClick={()=>setDialog('import')}><Icon name="import"/>导入货物</button>
              <button className="lc-link" disabled={busy||draft.items.length>=100} onClick={actions.draw}><CadIcon name="draw" size={16}/>绘制货物</button>
              <button className="lc-link" disabled={draft.items.length>=100} onClick={actions.add}><Icon name="plus"/>添加货物</button>
            </div>
          </div>
          {draft.items.map((row,i)=><ItemRow key={i} row={row} index={i} open={expanded===i} bin={draft.bin}
            onTurn={turn=>turnItem(i,turn)}
            toggle={()=>expand(expanded===i?-1:i)} change={(field,v)=>changeItem(i,field,v)}
            remove={()=>{update({items:draft.items.filter((_,n)=>n!==i)});setExpanded(expanded>i?expanded-1:expanded);}}/>)}
          {!draft.items.length&&<p className="muted">添加货物或从 Excel 粘贴货物表。</p>}
        </section>
      </div>
      <div className="lc-actions">
        {active&&running&&<p className="mode-running" role="status">二维排样仍在运行，切回后可查看进度。</p>}
        {error&&<p role="alert" className="lc-error">{error}</p>}
        <div className="lc-row-actions">
          <button aria-label="撤销装载编辑" title="撤销装载编辑" disabled={!past.current.length} onClick={()=>restore(false)}><Icon name="undo"/></button>
          <button aria-label="重做装载编辑" title="重做装载编辑" disabled={!future.current.length} onClick={()=>restore(true)}><Icon name="redo"/></button>
          <button className="load-run" onClick={run}><Icon name={busy?'stop':'play'}/>{busy?'停止计算':'开始装载'}</button>
        </div>
        <small className={saved&&!job.hold?'':'lc-error'}>{job.hold?'位置锁定待确认，已暂停自动保存':saved?'已自动保存到此浏览器':'未自动保存，请使用「文件」另存装载单'}</small>
      </div>
    </aside>
    <div ref={report} className="load-report"><Report focusBin={focusBin} tools={tools} inspect={inspect} layout={layout} active={active} busy={busy} preview={printing.open}/></div></>}
    {dialog==='arrange'&&validation.input&&<MoveDialog
      layout={layout??{input:validation.input,plan:blankPlan(validation.input),labels:names(draft)}}
      index={analysisBin} initialPick={manualPick} onClose={close} apply={commitPlan}/>}
    {dialog==='priority'&&<PriorityDialog draft={draft} layout={layout} onClose={close} apply={prioritize}/>}
    {dialog==='vacancy'&&layout?.plan.bins[analysisBin]&&<SpaceDialog layout={layout} index={analysisBin} onClose={close}/>}
    {dialog==='shortfall'&&layout&&<DiagnosisDialog layout={layout} space={openSpace} onClose={close} run={reflow}
      mark={id=>prioritize(draft.items.map((s,i)=>id===i||!!s.priority),true)}/>}
    {dialog==='draw'&&<SketchEditor mode="3d" onClose={()=>setDialog(undefined)} onAdd={addSketch}/>}
    {dialog==='import'&&<LoadImport current={draft.items} onClose={()=>setDialog(undefined)}
      onApply={items=>{update({items},'',true);setExpanded(0);setDialog(undefined);}}/>}
    {dialog==='help'&&<LoadHelp onClose={()=>setDialog(undefined)}/>}
  </main>
    {comparisonBatch&&<LoadComparison draft={draft} initial={comparisonBatch} onClose={()=>setComparisonBatch(undefined)}
      onApply={acceptComparison} onSeconds={setComparisonSeconds}/>}
  </>;
}

export const LoadingWorkspace=memo(function LoadingWorkspace(props:{active:boolean;running:boolean;incoming?:{text:string}}){
  const [visited,setVisited]=useState(false);
  useEffect(()=>{if(props.active)setVisited(true);},[props.active]);
  return props.active||visited?<Page {...props}/>:null;
});
