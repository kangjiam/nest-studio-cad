import {useEffect,useState,useMemo,useRef,type ReactNode} from 'react';
import {CadButton,CadIcon,CadGroup,CadTitle,cadAction,useCadActions} from './Cad';
import {pathData} from '../geometry/path';
import Modal from '../components/Modal';
import {algorithms} from '../algorithms';
import {bounds} from '../geometry/normalize';
import {documentPlacements} from '../geometry/placements';
import {validate,netArea} from '../geometry/validate';
import {partLabel} from '../labels';
import {cadSheetLength} from '../components/cadSheet';
import type {Document,Result,Validation} from '../model';
import type {DisplayUnit} from '../units';
import {PrintReport,type ReportView} from './PrintReport';
import {SheetDrawing} from './SheetDrawing';

type SheetProps={
  report?:ReportView;
  active:boolean;doc:Document;result?:Result;running:boolean;locked:boolean;canEdit:boolean;
  length:(mm:number)=>string;unit:DisplayUnit;selected:string[];filter:string;onFilter:(value:string)=>void;
  commands:Record<string,()=>void>;
  material:ReactNode;advanced:ReactNode;algorithm:ReactNode;buttons:ReactNode;
  parts:ReactNode;selection:ReactNode;canvas:ReactNode;status:ReactNode;metrics:ReactNode;
  output:ReactNode;warnings:ReactNode;previous:ReactNode;drawing:boolean;
};
type View='drawing'|'parts'|'summary';
type Popup='output'|'view'|'verify'|undefined;
const command=(detail:string)=>window.dispatchEvent(new CustomEvent('cad-canvas',{detail}));
const nav:Record<View,string>={parts:'零件视图',drawing:'排样方案 01',summary:'用料明细'};
const tabIcons={parts:'sheet',drawing:'fit',summary:'chart'};

type SheetSource=Pick<SheetProps,'doc'|'unit'|'length'|'result'|'running'>;

function useSheetInfo({doc,unit,length,result,running}:SheetSource,check?:Validation){
  const total=doc.parts.reduce((n,part)=>n+(part.quantity||0),0);
  const count=useMemo(()=>{
    const map=new Map<string,number>();
    for(const copy of result?.placements??documentPlacements(doc))map.set(copy.partId,(map.get(copy.partId)??0)+1);
    return map;
  },[doc,result]);
  const placed=[...count.values()].reduce((sum,n)=>sum+n,0);
  const used=useMemo(()=>cadSheetLength(doc,result),[doc,result]);
  const width=doc.settings.materialWidthMm;
  const area=useMemo(()=>doc.parts.reduce((sum,part)=>sum+netArea(part)*part.quantity,0),[doc.parts]);
  const ratio=used&&width>0?area/(width*used)*100:undefined;
  const fmt=(v?:number)=>v!==undefined&&Number.isFinite(v)?length(v)+' '+unit:'—';
  const algo=algorithms[doc.settings.algorithm??'sparrow'];
  const passed=result?.validation.status==='passed'||check?.status==='passed';
  const stats:[string,string][]=[
    ['材料类型','矩形板材'],['材料幅宽',fmt(width)],['零件间距',fmt(doc.settings.clearanceMm)],
    ['排样算法',algo],['零件种类',doc.parts.length+' 种'],[result?'已排数量':'画布数量',placed+' 件'],
    [result?'用料长度':'手排长度',fmt(used)],[result||passed?'材料利用率':'预估利用率',ratio!==undefined&&ratio<=100&&Number.isFinite(ratio)?ratio.toFixed(2)+'%':'—'],
    ['未排数量',Math.max(0,total-placed)+' 件']
  ];
  const shapeTable=<table className="cad-report-table">
    <thead><tr><th>序号</th><th>零件名称</th><th>尺寸（{unit}）</th><th>画布数量</th><th>需求数量</th></tr></thead>
    <tbody>{doc.parts.map((part,i)=>{
      const [x,y,x1,y1]=bounds(part.outer);
      return <tr key={part.id}><td>{i+1}</td><td><svg width="52" height="32" viewBox={[x,-y1,x1-x,y1-y].join(' ')} aria-hidden="true"><path d={pathData([part.outer,...part.holes])} transform="scale(1 -1)" fillRule="evenodd" fill="var(--accent)"/></svg>{partLabel(part)}</td><td>{length(x1-x)} × {length(y1-y)}</td><td>{count.get(part.id)??0}</td><td>{part.quantity}</td></tr>;
    })}</tbody>
  </table>;
  return {doc,result,running,check,total,placed,used,width,algo,passed,fmt,stats,shapeTable,unit,ratio,count};
}

function SheetPrint({data,view}:{data:ReturnType<typeof useSheetInfo>;view:ReportView}){
  const {doc,result,running,check,placed,used,width,algo,passed,fmt,stats,shapeTable}=data;
  return <PrintReport view={view} title="二维排样报告" project={doc.name}
    excel={{mode:'sheet',doc,result,used,unit:data.unit,ratio:data.ratio,count:data.count,algo,passed,checked:!!check,running}}
    meta={<><span>{result?'算法排样':'手动排布'}</span>
      <span>{passed?'几何校验通过':check?'未通过几何校验':'待校验'}</span>
      <span>排样算法 {algo}</span><span>材料类型 矩形板材</span><span>零件间距 {fmt(doc.settings.clearanceMm)}</span>
      {running&&<span>正在搜索，数据可能变化</span>}</>}
    metrics={[stats[7],stats[1],stats[6],stats[4],stats[5],stats[8]]}>
    {used!==undefined&&used>0&&placed>0&&<>
      <h3>排样图</h3>
      <SheetDrawing doc={doc} result={result} used={used} horizontal={fmt(used)} vertical={fmt(width)}/>
    </>}
    <h3>用料明细</h3>
    {shapeTable}
  </PrintReport>;
}

export function CompactSheetPrint(p:SheetSource & {view:ReportView}){
  const data=useSheetInfo(p);
  return <SheetPrint view={p.view} data={data}/>;
}

export function SheetCad(p:SheetProps){
  const {doc,unit,result,locked,canEdit}=p;
  const [view,setView]=useState<View>('drawing'),[popup,setPopup]=useState<Popup>();
  const [check,setCheck]=useState<Validation>();
  const [state,setState]=useState({zoom:100,snap:false,grid:false,outline:false});
  const [tree,setTree]=useState(true),[props,setProps]=useState(true);
  const list=useRef<HTMLSelectElement>(null);
  const [search,setSearch]=useState(false);
  const [left,setLeft]=useState(true),[right,setRight]=useState(true);
  const [query,setQuery]=useState('');
  useEffect(()=>{
    const listen=(e:Event)=>setState((e as CustomEvent<typeof state>).detail);
    window.addEventListener('cad-canvas-state',listen);
    return ()=>window.removeEventListener('cad-canvas-state',listen);
  },[]);
  useEffect(()=>{setCheck(undefined);},[doc,result]);
  useEffect(()=>{if(p.running||p.drawing)setView('drawing');},[p.running,p.drawing]);
  useEffect(()=>{if(p.selection)setRight(true);},[p.selected]);
  useEffect(()=>{if(!p.active){setPopup(undefined);}},[p.active]);
  const data=useSheetInfo(p,check);
  const {total,placed,used,width,passed,fmt,stats,shapeTable}=data;
  function verify(){
    if(!used){setCheck({status:'failed',errors:['请将零件放入材料幅宽范围内，并检查材料参数。'],maxBoundaryViolationMm:null,overlapAreaMm2:null,minClearanceMm:null});}
    else{
      const candidate:Result=result??{placements:documentPlacements(doc),usedLengthMm:used,documentRevision:0,solverRevision:'manual',elapsedSeconds:0,seed:'',validation:{status:'pending',errors:[],overlapAreaMm2:null,minClearanceMm:null,maxBoundaryViolationMm:null}};
      setCheck(validate(doc,candidate,undefined,result?undefined:doc.settings.clearanceMm));
    }
    setPopup('verify');
  }
  function canvas(id:string) {
    if(view==='drawing')command(id);
    else{setView('drawing');requestAnimationFrame(()=>requestAnimationFrame(()=>command(id)));}
  }
  function items(){setRight(true);setView('parts');requestAnimationFrame(()=>list.current?.focus());}
  function material(){document.querySelector<HTMLInputElement>('.cad-material input')?.focus();}
  function move(){
    setRight(true);setView('drawing');
    requestAnimationFrame(()=>document.querySelector<HTMLInputElement>('.cad-right .size-controls input')?.focus());
  }
  useCadActions(p.active,{...p.commands,items,material,view:()=>setPopup('view'),output:()=>setPopup('output')});
  const summary=<div className="cad-summary"><h2>{doc.name} · 用料明细</h2>
    <p>{result?'算法排样': '手动排布'}　{passed?'几何校验通过':check?'未通过几何校验':'待校验'}　{p.running?'正在搜索，数据可能变化':''}</p>
    <div className="cad-stat-grid">{stats.map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>{shapeTable}</div>;
  return <>
    <div className="cad-ribbon">
      <CadGroup title="零件管理">
        <CadButton icon="import" disabled={locked} onClick={p.commands.import} title="支持 SVG、DXF 及实例 JSON">导入零件</CadButton>
        <div className="cad-pair">
          <CadButton small icon="draw" disabled={locked||p.drawing} title="用鼠标绘制不规则轮廓和内孔" onClick={p.commands.sketch}>自由绘制</CadButton>
          <CadButton small icon="size" disabled={locked} onClick={p.commands.draw}>绘制零件</CadButton>
        </div>
        <CadButton icon="library" disabled={locked} onClick={p.commands.library}>零件库</CadButton>
      </CadGroup>
      <CadGroup title="材料参数" className="cad-material">
        <CadButton icon="sheets" className="cad-material-btn" onClick={material}>材料设置</CadButton>
        <div className="cad-pair">{p.material}</div>
      </CadGroup>
      <CadGroup title="自动排样" className="cad-auto">
        <div className="cad-pair">{p.algorithm}</div>{p.buttons}
      </CadGroup>
      <CadGroup title="零件编辑" className="cad-edits">
        <CadButton icon="move" disabled={!canEdit} onClick={move}>移动</CadButton>
        <CadButton icon="rotate" disabled={!canEdit} title="切换到下一个允许的方向 (R)" aria-label="旋转所选副本" onClick={p.commands.rotate}>旋转</CadButton>
        <div className="cad-pair">
          <CadButton small icon="clone" disabled={!canEdit} onClick={p.commands.copy}>复制</CadButton>
          <CadButton small icon="remove" disabled={!canEdit} onClick={p.commands.remove}>删除</CadButton>
        </div>
      </CadGroup>
      <CadGroup title="视图控制">
        <CadButton icon="fit" onClick={()=>canvas('fit')}>适应窗口</CadButton>
        <CadButton icon="zoom" drop onClick={()=>setPopup('view')}>缩放</CadButton>
        <div className="cad-pair">
          <CadButton small icon="grid" aria-pressed={state.grid} onClick={()=>canvas('grid')}>{state.grid?'隐藏网格':'显示网格'}</CadButton>
          <CadButton small icon="snap" aria-pressed={state.snap} onClick={()=>canvas('snap')}>{state.snap?'关闭吸附':'开启吸附'}</CadButton>
        </div>
      </CadGroup>
      <CadGroup title="检查与输出">
        <CadButton icon="verify" disabled={locked||!total||p.drawing} onClick={verify}>几何校验</CadButton>
        <CadButton icon="report" title="打印预览" onClick={p.commands.print}>排样报告</CadButton>
        <CadButton icon="export" drop onClick={()=>setPopup('output')}>导出图纸</CadButton>
      </CadGroup>
    </div>
    {p.warnings}
    <div className="cad-body">
      {left&&<aside className="cad-left">
        <CadTitle action={<button aria-label="隐藏项目面板" onClick={()=>setLeft(false)}><CadIcon name="close" size={16}/></button>}>项目管理</CadTitle>
        <div className="cad-treebar">
          {['new','open','save','folder','fit'].map((name,i)=><button key={name} title={['新建空白项目','打开项目文件','下载项目副本','浏览示例项目','适应画布'][i]} disabled={i!==4&&locked} onClick={()=>i===4?canvas('fit'):cadAction(i===3?'examples':name)}><CadIcon name={name} size={17}/></button>)}
        </div>
        <div className="cad-tree">
          <button className="cad-root" onClick={()=>setTree(!tree)} aria-expanded={tree}><span>{tree?'▾':'▸'}</span><CadIcon name="folder" size={17}/><b>{doc.name}</b></button>
          {tree&&<>
            <button onClick={()=>setView('parts')} className={view==='parts'?'active':''}><CadIcon name="library" size={16}/>零件清单 ({doc.parts.length})</button>
            <button onClick={material}><CadIcon name="sheets" size={16}/>材料 (1)</button>
            <button className="child" onClick={material}><CadIcon name="fit" size={16}/>矩形板材 01</button>
            <button onClick={()=>setView('summary')} className={view==='summary'?'active':''}><CadIcon name="chart" size={16}/>排样结果</button>
            <button className={'child '+(view==='drawing'?'active':'')} aria-label="打开排样方案 01" onClick={()=>setView('drawing')}><CadIcon name="fit" size={16}/>排样方案 01</button>
          </>}
          {p.previous}
        </div>
        <div className="cad-advanced">{p.advanced}</div>
        <CadTitle action={<button title={props?'收起属性':'展开属性'} onClick={()=>setProps(!props)}>{props?'−':'＋'}</button>}>方案属性</CadTitle>
        {props&&<div className="cad-props">{stats.map(([k,v],i)=><Prop key={k} name={k} value={v} index={i}/>)}</div>}
      </aside>}
      <section className="cad-center">
        <div className="cad-drawing" hidden={view!=='drawing'}>{p.canvas}</div>
        {view==='parts'&&<div className="cad-summary"><h2>零件视图</h2>{shapeTable}</div>}
        {view==='summary'&&summary}
        <div className="cad-tabs">
          {!left&&<button onClick={()=>setLeft(true)} title="显示项目面板">项目 ›</button>}
          {(Object.keys(nav) as View[]).map(key=><button key={key} className={view===key?'active':''} onClick={()=>setView(key)}><CadIcon name={tabIcons[key]} size={16}/>{nav[key]}</button>)}
          <span>{fmt(used)} × {fmt(width)}</span>
          {!right&&<button onClick={()=>setRight(true)} title="显示零件清单">‹ 零件</button>}
        </div>
      </section>
      <aside className="cad-right" id="parts-settings" hidden={!right}>
        <CadTitle action={<button aria-label="隐藏零件清单" onClick={()=>setRight(false)}><CadIcon name="close" size={16}/></button>}>零件清单</CadTitle>
        <div className="cad-filter">
          {search?<input autoFocus type="search" placeholder="搜索零件名称" aria-label="搜索零件名称" value={query} onChange={e=>{setQuery(e.target.value);p.onFilter('q'+e.target.value);}}/>:
          <select aria-label="筛选零件" ref={list} value={p.filter} onChange={e=>p.onFilter(e.target.value)}><option value="">全部零件</option><option value="chosen">已选零件</option><option value="used">有需求的零件</option><option value="zero">数量为零</option></select>}
          <button aria-label={search?'关闭搜索':'搜索零件'} onClick={()=>{setSearch(!search);p.onFilter('');setQuery('');}}><CadIcon name={search?'close':'zoom'} size={19}/></button>
        </div>
        <div className="cad-parts-head"><span>图形</span><span>名称 / 尺寸</span><span>数量</span></div>
        {p.parts}
        {p.selection}
        <div className="cad-count"><span>{result?'已排':'画布'} {placed} 件</span><span>共 {doc.parts.length} 种，{total} 件</span></div>
      </aside>
    </div>
    <footer className="cad-status statusbar">
      {p.status}
      {!result&&!p.running&&used&&passed?<div className="metrics cad-preview-values">
        <span>画布 <strong>{placed} / {total} 件</strong></span>
        <span>{stats[7][0]} <strong>{stats[7][1]}</strong></span>
        <span>手排长度 <strong>{fmt(used)}</strong></span>
      </div>:p.metrics}
      {popup!=='output'&&p.output}
      <div className="cad-zoom">
        <button onClick={()=>cadAction('preferences')} title="显示单位与偏好设置">{unit}</button>
        <button onClick={()=>canvas('settings')} title="吸附设置"><CadIcon name="snap" size={16}/></button>
        <button onClick={()=>canvas('outline')} title="切换轮廓显示" aria-pressed={state.outline}><CadIcon name="profile" size={16}/></button>
        <button onClick={()=>canvas('out')} aria-label="缩小">−</button>
        <button onClick={()=>canvas('fit')} title="适应窗口">{state.zoom}%</button>
        <button onClick={()=>canvas('in')} aria-label="放大">＋</button>
      </div>
    </footer>
    {p.report&&<SheetPrint data={data} view={p.report}/>}
    {popup&&<Modal kind={popup} title={{output:'导出图纸',view:'视图控制',verify:'几何校验'}[popup]} onClose={()=>setPopup(undefined)}>
      {popup==='output'&&<>{p.output}<p className="muted">下载当前图纸，或从标题栏导出可继续编辑的项目。</p></>}
      {popup==='verify'&&check&&<><h3 data-status={check.status}>{check.status==='passed'?'几何校验通过':'未通过几何校验'}</h3>
        {check.errors.map((line,i)=><p key={i}>{line}</p>)}{check.minClearanceMm!==null&&<p>最小间距 {fmt(check.minClearanceMm)}</p>}
        <p>最大越界距离 {fmt(check.maxBoundaryViolationMm??undefined)}</p></>}
      {popup==='view'&&<div className="cad-view">
        {['fit','in','out','settings','outline'].map((name,i)=><button key={name} onClick={()=>{setPopup(undefined);requestAnimationFrame(()=>canvas(name));}}><CadIcon name={['fit','zoom','zoom','snap','profile'][i]} size={18}/>{['适应窗口','放大一级','缩小一级','吸附设置',state.outline?'填充显示':'轮廓显示'][i]}</button>)}
        <button onClick={()=>setLeft(!left)}><CadIcon name="properties" size={18}/>{left?'隐藏':'显示'}项目面板</button><button onClick={()=>setRight(!right)}><CadIcon name="list" size={18}/>{right?'隐藏':'显示'}零件清单</button>
      </div>}
      <div className="modal-actions"><button onClick={()=>setPopup(undefined)}>关闭</button></div>
    </Modal>}
  </>;
}
function Prop({name,value,index}:{name:string,value:string,index:number}){
  return <>{(index===0||index===3)&&<h3><CadIcon name="collapse" size={13}/>{index===0?'材料信息':'排样结果'}</h3>}<div><span>{name}</span><span title={value}>{index===7?<b>{value}</b>:value}</span></div></>;
}
