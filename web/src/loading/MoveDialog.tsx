import {useEffect,useMemo,useRef,useState,type KeyboardEvent} from 'react';
import Modal from '../components/Modal';
import {CadIcon} from '../cad/Cad';
import {directions} from './directions';
import {kg,m3,metrics,sizeText,volume} from './model';
import {anchorsOf,checkLocks,finishPlan,lockCount,mmAxes,movement,newPlacement,park,
  samePosition,setLock,type Axis,type Point3} from './manualPlan';
import {cargoColor} from './render';
import {changeZoom} from './Scene';
import {checkLoadPlan,placedAxes} from './validate';
import {home,useMoveStage,type Focus} from './useMoveStage';
import type {SearchProgress} from './repack';
import type {Layout} from './Report';
import type {LoadPlan,Placement} from './solver';
import type {Preview} from './snap';
import './move.css';

type Props={layout:Layout;index:number;initialPick?:number;apply:(plan:LoadPlan,box:number)=>void;onClose:()=>void};
type Snapshot={plan:LoadPlan;box:number};
const empty:Placement[]=[];
const cameras=[['立体',home.yaw,home.pitch],['俯视',0,Math.PI/2],['正视',0,0],['侧视',Math.PI/2,0]] as const;
const number=(n:number)=>String(n+1).padStart(2,'0');
const coords=(p?:Point3)=>({x:String(p?.x??0),y:String(p?.y??0),z:String(p?.z??0)});
const countLeft=(plan:LoadPlan)=>plan.unplaced.reduce((n,v)=>n+v,0);

export function LockIcon({open=false}:{open?:boolean}){
  return <svg className="mv-lock" width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
    <path d={open?'M5.5 8V5a3.5 3.5 0 0 1 7 0':'M5.5 8V5a3.5 3.5 0 0 1 7 0v3'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
    <rect x="3" y="7" width="12" height="9" rx="1" fill={open?'#dadfe7':'#ffd06e'} stroke={open?'#57687f':'#845400'}/>
    <path d="M9 10v3" stroke="#4d4333" strokeWidth="1.8" strokeLinecap="round"/>
  </svg>;
}

export function MoveDialog({layout,index,initialPick,apply,onClose}:Props){
  const {input,labels,plan:original}=layout,{bin,items}=input;
  const [snapshot,setSnapshot]=useState<Snapshot>({plan:original,box:index});
  const {box,plan}=snapshot,load=plan.bins[box]??empty;
  const picked=initialPick===undefined?undefined:load[initialPick];
  const [selected,select]=useState<Focus|undefined>(picked?{p:picked,index:initialPick!}:undefined);
  const [fields,setFields]=useState(()=>coords(picked));
  const [shelf,setShelf]=useState(!picked&&!!countLeft(plan));
  const [snap,setSnap]=useState(true),[settle,setSettle]=useState(true);
  const [note,setNote]=useState(''),[error,setError]=useState('');
  const [progress,setProgress]=useState<SearchProgress>();
  const worker=useRef<Worker|undefined>(undefined);
  const past=useRef<Snapshot[]>([]),future=useRef<Snapshot[]>([]);
  const list=useRef<HTMLDivElement>(null);
  const busy=!!progress;
  const anchors=useMemo(()=>anchorsOf(load),[load]);
  const fixed=useMemo(()=>new Set(anchors),[anchors]);
  const current=selected?.index??-1;
  const waiting=!!selected&&current<0;
  const part=selected?.p,locked=!!part?.locked;
  const motion=useMemo(()=>movement(input,plan,box,current),[input,plan,box,current]);
  const stat=useMemo(()=>metrics(input,load),[input,load]);
  const missing=useMemo(()=>countLeft(plan),[plan]);
  const locks=useMemo(()=>lockCount(plan),[plan]);
  const pending=useMemo(()=>plan.unplaced.flatMap((n,i)=>n?[i]:[]).sort((a,b)=>
    Number(!!items[b].priority)-Number(!!items[a].priority)||Number(!!items[b].footprint)-Number(!!items[a].footprint)),[plan,items]);
  const standby=useMemo(()=>pending.map(i=>newPlacement(input,i)),[pending,input]);
  const options=useMemo(()=>part?directions(items[part.item],bin):[],[part?.item,items,bin]);
  const staged=useMemo(():Preview|undefined=>{
    if(!part||locked)return;
    if(mmAxes.some(a=>fields[a].trim()===''||!Number.isSafeInteger(Number(fields[a]))))
      return {p:part,issue:{message:'请填写整数毫米坐标。'},hint:''};
    const p={...part,x:+fields.x,y:+fields.y,z:+fields.z};
    if(!waiting&&samePosition(p,part))return;
    return {p,issue:motion.issue(p),hint:'坐标预览'};
  },[part,fields,motion,locked,waiting]);
  function message(text:string){setNote('');setError(text);}
  function info(text:string){setError('');setNote(text);}
  function choose(focus?:Focus){
    select(focus);setFields(coords(focus?.p));info('');
    if(focus)setShelf(focus.index<0);
  }
  function record(next:LoadPlan,focus?:Focus){
    past.current.push(snapshot);
    if(past.current.length>60)past.current.shift();
    future.current=[];
    setSnapshot({plan:next,box:Math.min(box,next.bins.length)});
    choose(focus);
  }
  function restore(redo=false){
    if(busy)return;
    const next=(redo?future:past).current.pop();
    if(!next)return;
    (redo?past:future).current.push(snapshot);
    setSnapshot(next);choose();setShelf(!next.plan.bins[next.box]?.length);
    info(redo?'已重做调整。':'已撤销调整。');
  }
  function drop(p:Placement,i:number){
    try{
      const m=i===current?motion:movement(input,plan,box,i);
      if(m.start&&samePosition(m.start,p)){choose({index:i,p:m.start});return;}
      const result=m.commit(p);
      record(result.plan,{index:result.index,p});
      info((i<0?'已放入':'已移动')+'「'+labels[p.item]+'」 · X '+p.x+'　Y '+p.y+'　Z '+p.z+' mm');
    }catch(e){message((e as Error).message);}
  }
  const stage=useMoveStage({input,plan,box,load,selected,staged,snap,settle,busy,choose,message,drop,
    invalid:(p,why)=>{setFields(coords(p));message(why);}});
  const {active,view,setView,moving}=stage;
  const boxCount=Math.max(plan.bins.length,box+1);
  const canAdd=plan.bins.length>0&&plan.bins.length<(bin.limit??Infinity)&&boxCount===plan.bins.length&&!!missing;
  const show=active?.p??part;
  function switchBox(b:number){
    setSnapshot({plan,box:b});choose();setShelf(!!missing||!plan.bins[b]?.length);setView(home);
  }
  function lock(){
    if(!part||waiting)return;
    const next=setLock(plan,box,current,!locked);
    record(next,{p:next.bins[box][current],index:current});
    info(locked?'已解除位置锁定。':'已锁定箱号、坐标和朝向。重排时会保留下方的支撑货物。');
  }
  function parkCargo(all=false){
    try{
      const result=park(input,plan,box,all?undefined:current);
      record(result);setShelf(true);
      info('已将 '+(countLeft(result)-missing)+' 件移回待装区。需求数量不变，可撤销。');
    }catch(e){message((e as Error).message);}
  }
  function confirm(){
    try{apply(finishPlan(input,plan),box);}
    catch(e){message((e as Error).message);}
  }
  useEffect(()=>()=>{worker.current?.terminate();},[]);
  function stop(){
    worker.current?.terminate();worker.current=undefined;setProgress(undefined);
  }
  function local(){
    if(busy){stop();info('已停止重排，保留当前调整。');return;}
    info('');
    try{
      const w=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'});
      worker.current=w;
      setProgress({phase:'正在准备局部重排',attempts:0,count:load.length,bins:1,preferred:0});
      w.onerror=()=>{if(worker.current===w){stop();message('无法完成局部重排，现有操作已保留。');}};
      w.onmessage=({data})=>{
        if(worker.current!==w)return;
        if(data.progress){setProgress(data.progress);return;}
        stop();
        try{
          if(data.error)throw Error(data.error);
          const result:LoadPlan=data.plan;
          checkLocks(plan,result);
          checkLoadPlan(input,{...result,bins:result.bins.filter(b=>b.length)});
          if(data.improved){
            record(result);setShelf(false);
            info('局部重排完成 · 本箱 '+load.length+' → '+(result.bins[box]?.length??0)+' 件　待装 '+countLeft(result)+' 件　锁定位置保持不变。');
          }else info('未找到更优排列，已保留当前箱的方案。');
        }catch(e){message((e as Error).message);}
      };
      w.postMessage({action:'local',input,plan,box});
    }catch{stop();message('无法启动局部重排。');}
  }
  useEffect(()=>{
    if(!shelf&&current>=0&&!moving){
      const row=list.current?.querySelector('button[aria-pressed=true]');
      if(row&&list.current){
        const a=row.getBoundingClientRect(),b=list.current.getBoundingClientRect();
        if(a.top<b.top||a.bottom>b.bottom)list.current.scrollTop+=a.top-b.top;
      }
    }
  },[shelf,current,moving]);

  function edit(a:Axis,value:string){
    setFields(old=>({...old,[a]:value}));
    info('');
  }
  function onKey(e:KeyboardEvent){
    if(busy||moving)return;
    if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){
      e.preventDefault();e.stopPropagation();restore(e.shiftKey||e.key.toLowerCase()==='y');return;
    }
    if(e.key==='Enter'&&staged&&!staged.issue&&['INPUT','CANVAS'].includes((e.target as Element).tagName)){
      e.preventDefault();drop(staged.p,current);return;
    }
    if(!part||locked||e.target!==stage.canvas.current)return;
    const delta=e.shiftKey?10:1;
    if(e.key.startsWith('Arrow')){
      e.preventDefault();
      const move=stage.keyDelta(e.key==='ArrowLeft'?-delta:e.key==='ArrowRight'?delta:0,
        e.key==='ArrowDown'?-delta:e.key==='ArrowUp'?delta:0);
      for(const a of mmAxes)if(move[a])edit(a,String((+fields[a]||0)+move[a]!));
    }
  }
  function cancel(){
    if(busy){stop();info('已停止重排。');return;}
    if(moving){stage.cancel();return;}
    if(staged){choose();return;}
    onClose();
  }
  const uiBlocked=busy||moving;
  const canRun=!!(missing||load.length>anchors.length);
  // Keep the thousand-row list stable while only the drag preview changes.
  const placedRows=useMemo(()=>shelf?null:load.map((p,i)=><button key={i} aria-pressed={!waiting&&i===current} disabled={uiBlocked}
              onClick={()=>choose({p,index:i})} title={labels[p.item]+' · '+sizeText(p)+' mm'}>
              <i style={{background:cargoColor(p.item)}}/><span>{number(i)}　{labels[p.item]}
                <small>X {p.x}　Y {p.y}　Z {p.z} mm</small></span>
              {p.locked?<LockIcon/>:fixed.has(p)?<small>承托</small>:null}
            </button>),
    [shelf,load,current,waiting,uiBlocked,labels,fixed]);
  const level=show?.z;
  const chosenPose=part?options.findIndex(s=>s.turn===part.turn&&s.length===part.length&&s.width===part.width&&s.height===part.height):-1;
  return <Modal kind="arrange" title="手动调整与局部重排" onClose={cancel}>
    <div className="mv-shell" onKeyDown={onKey}>
      <div className="mv-top">
        <div className="mv-set">
          <CadIcon name="container" size={20}/>
          <select aria-label="调整箱号" disabled={uiBlocked} value={box} onChange={e=>switchBox(+e.target.value)}>
            {Array.from({length:boxCount},(_,i)=><option key={i} value={i}>第 {i+1} 箱 / 共 {boxCount} 箱</option>)}
          </select>
          {canAdd&&<button onClick={()=>switchBox(boxCount)} disabled={uiBlocked} title="使用下一个可用空箱">＋ 新箱</button>}
        </div>
        <div className="mv-number"><span>本箱 <b>{load.length} 件</b></span><span>利用率 <b>{stat.utilization}</b></span>
          <span>剩余载重 <b>{bin.capacity===null?'不限':kg(bin.capacity-stat.weight)+' kg'}</b></span>
          <span>剩余容积 <b>{m3(volume(bin)-stat.space)} m³</b></span></div>
        <div className="mv-set">
          <button disabled={uiBlocked||!past.current.length} title="撤销上一步 Ctrl+Z" onClick={()=>restore()}><CadIcon name="undo" size={16}/>撤销</button>
          <button disabled={uiBlocked||!future.current.length} title="重做上一步 Ctrl+Y" onClick={()=>restore(true)}><CadIcon name="redo" size={16}/>重做</button>
        </div>
      </div>
      <div className="mv-grid">
        <div className="mv-board">
          <div className="mv-toolbar">
            <div className="mv-set" role="group" aria-label="手动调整视角">
              {cameras.map(([name,yaw,pitch])=><button key={name} aria-pressed={view.yaw===yaw&&view.pitch===pitch}
                onClick={()=>setView({...home,yaw,pitch})}>{name}</button>)}
              <button aria-label="缩小调整视图" onClick={()=>setView(changeZoom(view,.8))}>−</button>
              <button aria-label="放大调整视图" onClick={()=>setView(changeZoom(view,1.25))}>＋</button>
              <button aria-label="重置调整视图" title="重置视图" onClick={()=>setView(home)}><CadIcon name="fit" size={16}/></button>
            </div>
            <div className="mv-options">
              <label><input type="checkbox" checked={snap} onChange={e=>setSnap(e.target.checked)}/>自动吸附</label>
              <label title="在立体和俯视图中寻找可用支撑面"><input type="checkbox" disabled={!snap} checked={settle}
                onChange={e=>setSettle(e.target.checked)}/>自动落位</label>
            </div>
          </div>
          <div className="mv-stage">
            <canvas ref={stage.canvas} tabIndex={0} role="img" aria-label="货物调整画布，拖动货物，右键旋转，方向键微调"
              className={moving?'moving':waiting?'placing':''} {...stage.events}
              onPointerDown={e=>stage.begin(e)} onContextMenu={e=>e.preventDefault()}/>
            <div className="mv-mode">
              {Math.sin(view.pitch)>.12?'XY 平移':Math.abs(Math.cos(view.yaw))>=Math.abs(Math.sin(view.yaw))?'XZ 调高':'YZ 调高'}
            </div>
            {active&&<div className={'mv-float'+(active.issue?' bad':'')}>{active.issue?'禁止放置':'可放置'}　X {active.p.x}　Y {active.p.y}　Z {active.p.z} mm</div>}
          </div>
          <div className="mv-status" role="status" data-state={progress?'busy':active?.issue||error?'bad':active?'ok':''}>
            {progress?<><progress aria-label="局部重排进度"/>{progress.phase}　尝试 {progress.attempts.toLocaleString('zh-CN')} 次 · 当前最佳 {progress.count} 件</>:
             active?.issue?.message||error||active?.hint||note||
             (part?'已选择「'+labels[part.item]+'」 · '+(locked?'位置已锁定':'可拖动或输入坐标'):'拖动画布中的货物，也可以从待装清单拖入。')}
          </div>
          <div className="mv-tip">
            <span>左键拖动货物　右键旋转　滚轮缩放　Shift 拖动平移　Alt 临时关闭吸附</span>
            <span>{sizeText(bin)} mm</span>
          </div>
        </div>


        <div className="mv-side">
          <div className="mv-tabs">
            <button aria-pressed={!shelf} onClick={()=>{setShelf(false);choose();}} disabled={uiBlocked}>箱内货物 ({load.length})</button>
            <button aria-pressed={shelf} onClick={()=>{setShelf(true);choose();}} disabled={uiBlocked}>待装货物 ({missing})</button>
          </div>
          <div className="mv-rows" ref={list} role="group" aria-label={shelf?'待装货物列表':'已装货物列表'}>
            {shelf?pending.map((i,n)=>{
              const p=waiting&&part?.item===i?part:standby[n];
              function take(){
                if(p)choose({p,index:-1});
                else{choose();message('此货物按允许的方向无法放入当前容器。');}
              }
              return <button key={i} aria-pressed={waiting&&part?.item===i} disabled={busy}
                title={p?'拖入箱体，或点击后输入坐标':'允许的方向均超出箱体尺寸'}
                {...stage.events} onPointerDown={e=>{if(p)stage.begin(e,p);else take();}} onClick={e=>{if(!e.detail)take();}}>
                <i style={{background:cargoColor(i)}}/><span>{items[i].priority?'★ ':''}{labels[i]}
                  <small>{p?sizeText(p)+' mm':'尺寸或方向超限'}</small></span>
                <b>× {plan.unplaced[i]}</b>
              </button>;
            }):placedRows}
            {shelf&&!missing&&<p>已全部装入。可把箱内未锁定的货物暂存到此处，再安排新位置。</p>}
            {!shelf&&!load.length&&<p>当前箱为空，请选择「待装货物」。</p>}
          </div>
          <div className="mv-batch">
            <button disabled={uiBlocked||load.length===anchors.length} onClick={()=>parkCargo(true)}
              title="把本箱可移动的货物暂存到待装区，保留锁定件及其支撑">暂存未锁定件</button>
            <button disabled={uiBlocked||!load.some(p=>p.locked)} onClick={()=>{record(setLock(plan,box,-1,false));info('已解除本箱的全部位置锁定。');}}>
              <LockIcon open/>解锁本箱</button>
          </div>
          <div className="mv-editor">
            <div className="mv-title"><strong>{part?labels[part.item]:'单件位置'}</strong>
              <span>{!part?'mm':waiting?'待放入':locked?'位置已锁定':'箱内第 '+(current+1)+' 件'}</span>
            </div>
            {!part?<div className="mv-empty">
              <p>在图中或清单里选择一件货物，调整坐标或锁定位置。</p>
              <p>需要腾出空间时，点「暂存未锁定件」。摆好重点货物并锁定后，点「局部重排」。</p>
            </div>:<>
              <div className="mv-spec">{sizeText(part)} mm　·　{kg(items[part.item].weight)} kg</div>
              {waiting&&options.length>1?<select aria-label="待装朝向" value={chosenPose} disabled={uiBlocked}
                onChange={e=>{
                  const {x,y,z,item}=part;
                  select({index:-1,p:{x,y,z,item,...options[+e.target.value]}});
                  info('');
                }}>{options.map((q,i)=><option key={i} value={i}>{placedAxes(items[part.item],q)} · {sizeText(q)}</option>)}</select>:
                <small>{items[part.item].rotation==='manual'?'手动方向　':'朝向　'}{placedAxes(items[part.item],part)}</small>}
              <div className="mv-fields">{mmAxes.map(a=><label key={a}>{a.toUpperCase()} (mm)
                <input aria-label={'位置 '+a.toUpperCase()} type="number" min={0} step={1} disabled={locked||uiBlocked}
                  value={moving&&show?show[a]:fields[a]} onChange={e=>edit(a,e.target.value)}/>
              </label>)}</div>
              {!locked&&<div className="mv-nudge">
                <button disabled={uiBlocked} onClick={()=>{setFields(coords());info('');}}>原点</button>
                <button disabled={uiBlocked} onClick={()=>edit('z','0')}>箱底</button>
                <select aria-label="选择支撑高度" disabled={uiBlocked} value={motion.levels.includes(level??-1)?level:''}
                  onChange={e=>edit('z',e.target.value)}>
                  <option value="" disabled>选高度</option>
                  {motion.levels.filter(z=>z+part.height<=bin.height).map(z=>
                    <option key={z} value={z}>Z {z} mm</option>)}
                </select>
              </div>}
              <div className="mv-commit">
                {waiting||staged?<>
                  <button disabled={uiBlocked} onClick={()=>choose(waiting?undefined:selected)}>取消预览</button>
                  <button className="primary" disabled={!staged||!!staged.issue||uiBlocked}
                    onClick={()=>staged&&drop(staged.p,current)}>{waiting?'放入箱内':'应用坐标'}</button>
                </>:<>
                  <button disabled={uiBlocked||locked} onClick={()=>parkCargo()}>移回待装</button>
                  <button className={locked?'':'primary'} disabled={uiBlocked} onClick={lock}><LockIcon open={locked}/>{locked?'解除锁定':'锁定位置'}</button>
                </>}
              </div>
            </>}
          </div>
        </div>
      </div>
      <div className="mv-actions">
        <span><LockIcon/>已锁定 {locks} 件 <small> · 仅重排当前箱和待装货物</small></span>
        <div className="mv-set">
          <button className="mv-run" onClick={local} disabled={!busy&&(!!staged||!canRun||moving)}>
            <CadIcon name={busy?'stop':'refresh'} size={17}/>{busy?'停止重排':'局部重排'}</button>
          <button onClick={onClose} disabled={uiBlocked}>取消</button>
          <button className="primary" disabled={uiBlocked||!!staged||plan===original} onClick={confirm}>应用方案</button>
        </div>
      </div>
    </div>
  </Modal>;
}

