import {useEffect,useState,useMemo,useRef,type ReactNode,type RefObject} from 'react';
import {CadButton,CadGroup,CadIcon,CadTitle,useCadActions} from '../cad/Cad';
import Modal from '../components/Modal';
import {useDismissibleMenu} from '../components/useDismissibleMenu';
import {saveFile} from '../linear/ImportDialog';
import {Icon} from '../linear/Icon';
import {Detail,Missing,Summary,type Layout} from './Report';
import {Scene,changeZoom} from './Scene';
import {ManualBatch,ManualScene} from './ManualRotation';
import {rotationLabel,withRotation} from './orientation';
import {cargoColor,cadOrbit,tint,type Camera} from './render';
import {cargoTableCsv,loadListCsv,type CargoRow} from './csv';
import {presets,example,rate,volume,m3,kg,metrics,sizeText,type BinFields,type Draft} from './model';
import type {Placement} from './solver';
import './cad-loading.css';

type Props={
  focusBin:number;quickLock:(box:number,i:number)=>void;openMove:(box:number,i:number)=>void;
  inspect:()=>void;preview:()=>void;tools:(index:number)=>ReactNode;
  active:boolean;running:boolean;busy:boolean;saved:boolean;savingPaused:boolean;error:string;isExample:boolean;
  draft:Draft;layout?:Layout;total:number;preset:number;
  actions:Record<'new'|'open'|'save'|'help'|'importItems'|'add'|'draw'|'undo'|'redo'|'example',()=>void>&{remove:(i:number)=>void};
  canUndo:boolean;canRedo:boolean;run:()=>void;
  expanded:number;expand:(n:number)=>void;editor:RefObject<HTMLDivElement|null>;
  update:(change:Partial<Draft>,key?:string)=>void;
  setBin:(field:keyof BinFields,value:string)=>void;
  fields:(index:number)=>ReactNode;
};
type Tab='items'|'chart'|'detail'|'summary';
type Panel='preset'|'rotate'|'stack'|'output'|'zoom'|'views';
const axes=[['立体',cadOrbit.yaw,cadOrbit.pitch],['俯视',0,Math.PI/2],['正视',0,0],['侧视',Math.PI/2,0]] as const;
const number=(x:number,d=2)=>x.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:Math.max(3,d)});
const id=(n:number)=>String(n+1).padStart(2,'0');
const rotations={upright:'仅水平旋转',fixed:'固定方向',free:'任意直角旋转'};
const titles:Record<Panel,string>={preset:'容器尺寸预设',rotate:'旋转方式',stack:'允许顶面堆叠',output:'报表与输出',zoom:'视图缩放',views:'立体视图'};

export function FootprintIcon({points,fill,size=46}:{points:[number,number][];fill:string;size?:number}){
  const length=Math.max(...points.map(p=>p[0])),width=Math.max(...points.map(p=>p[1]));
  const edge=Math.max(length,width)*.035;
  return <svg aria-hidden="true" className="load-footprint" viewBox={[-edge,-edge,length+2*edge,width+2*edge].join(' ')}
    width={size} height={size} stroke={tint(fill,-.45)} strokeWidth={edge*.7} strokeLinejoin="round">
    <polygon points={points.map(([x,y])=>[x,width-y]).join(' ')} fill={fill}/>
  </svg>;
}

function CargoIcon({i,row}:{i:number;row:CargoRow}){
  const base=cargoColor(i),largest=Math.max(+row.length,+row.width,+row.height,1);
  if(row.footprint)return <FootprintIcon points={row.footprint} fill={base}/>;
  const a=.355*Math.max(+row.length,largest*.13),b=.182*Math.max(+row.width,largest*.13),
    d=.043*Math.max(+row.length,largest*.13),e=.077*Math.max(+row.width,largest*.13),f=.297*Math.max(+row.height,largest*.13);
  return <svg aria-hidden="true" viewBox={[-1,-1,a+b+2,d+e+f+2].join(' ')} width="46" height="45" stroke={tint(base,-.48)} strokeWidth={largest*.003}>
    <polygon fill={base} points={[[0,e+f],[a,e+d+f],[a,e+d],[0,e]].join(' ')}/>
    <polygon fill={tint(base,-.34)} points={[[a,e+d+f],[a+b,d+f],[a+b,d],[a,e+d]].join(' ')}/>
    <polygon fill={tint(base,.4)} points={[[0,e],[a,e+d],[a+b,d],[b,0]].join(' ')}/>
    <polyline points={[[0,e],[a,e+d],[a+b,d]].join(' ')} fill="none" stroke="#fff" opacity=".84"/>
  </svg>;
}

function Boxes({p,search,setSearch,side,setSide}:{p:Props;search:boolean;setSearch:(v:boolean)=>void;side:boolean;setSide:(v:boolean)=>void}){
  const {draft,expanded,expand,fields,editor,total,actions,layout}=p;
  const [filter,setFilter]=useState('all'),[query,setQuery]=useState('');
  const plan=layout?.plan;
  useEffect(()=>{if(!plan)setFilter('all');},[plan]);
  useEffect(()=>{if(expanded>=0){setQuery('');setFilter('all');}},[expanded]);
  const visible=draft.items.flatMap((row,i)=>{
    const missing=plan?.unplaced[i]||0;
    if((filter==='priority'&&!row.priority)||(filter==='missing'&&!missing)||(filter==='done'&&(!plan||missing))||
      (search&&query.trim()&&!(row.name+' '+id(i)).toLowerCase().includes(query.trim().toLowerCase())))return [];
    return [i];
  });
  return <aside className={'cad-right load-parts'+(side?'':' load-fold')} aria-label="货物与数量">
    <CadTitle action={<button title={side?'收起货物清单':'展开货物清单'} onClick={()=>setSide(!side)}><CadIcon name={side?'close':'pin'} size={15}/></button>}>货物清单</CadTitle>
    {side&&<>
      <div className="load-filter">
        {search?<input type="search" autoFocus placeholder="名称或序号" aria-label="搜索货物" value={query} onChange={e=>setQuery(e.target.value)}/>:
          <select value={filter} aria-label="筛选货物" onChange={e=>setFilter(e.target.value)}>
            <option value="all">全部货物</option>
            <option value="done" disabled={!plan}>已全部装载</option>
            <option value="priority">优先装载的货物</option>
            <option value="missing" disabled={!plan}>有未装载货物</option>
          </select>}
        <button title={search?'退出搜索':'搜索货物'} onClick={()=>{setSearch(!search);setFilter('all');setQuery('');}}>
          <CadIcon name={search?'close':'zoom'} size={18}/>
        </button>
      </div>
      <div className="load-columns"><span>图形</span><span>名称 / 尺寸</span><span>已装 / 需求</span></div>
      <div ref={editor} className="lc-editor">
        {visible.map(i=>{
          const row=draft.items[i],missing=plan?.unplaced[i],name=row.name.trim()||'货物 '+(i+1);
          return <div className={'load-item'+(expanded===i?' expanded':'')+(plan?(missing?' partial':' done'):'')} key={i}>
            <button className="load-row" onClick={()=>expand(i===expanded?-1:i)} aria-expanded={expanded===i}
              title={name+(row.priority?' · 优先装载':'')+(row.footprint?' · 异形底面':'')+' · 单击编辑货物参数'}>
              <CargoIcon row={row} i={i}/>
              <span><b>{id(i)}</b> <strong>{row.priority&&<em className="plan-star" title="优先装载">★</em>}{name}</strong>
                <small>{[row.length,row.width,row.height].map(n=>n||'—').join(' × ')}</small>
              </span>
              <span>{missing==null?'—':+row.quantity-missing} / {row.quantity||'—'}</span>
            </button>
            {expanded===i&&<div className="load-fields-box">{fields(i)}
              <button className="lc-remove" aria-label={'删除货物 '+(i+1)} onClick={()=>actions.remove(i)}><Icon name="trash" size={14}/>删除货物</button></div>}
          </div>;
        })}
        {!visible.length&&<p className="muted">{draft.items.length?'没有匹配的货物。':'添加货物或从 Excel 粘贴货物表。'}</p>}
      </div>
      <div className="load-foot">
        <span>{!plan?'待装载':plan.unplaced.some(Boolean)?'部分未装载':'已全部装载'}</span>
        <span>共 {draft.items.length} 种，{Number.isInteger(total)&&total<=1000?total:'—'} 件</span>
      </div>
    </>}
  </aside>;
}

function Manifest({p,edit}:{p:Props;edit:(i:number)=>void}){
  return <div className="load-list load-manifest">
    <h2>货物清单</h2>
    <p className="muted">点击名称编辑货物。尺寸单位为 mm，重量单位为 kg。</p>
    <div className="lc-scroll"><table className="lc-table">
      <thead><tr>{['序号','货物名称','尺寸','需求','已装载','单重','旋转方式','顶面堆叠','操作'].map(col=><th key={col}>{col}</th>)}</tr></thead>
      <tbody>{p.draft.items.map((r,i)=>
        <tr key={i}><td>{id(i)}</td><td><button className="lc-link" onClick={()=>edit(i)}>
          {r.footprint?<FootprintIcon points={r.footprint} fill={cargoColor(i)} size={25}/>:<i className="lc-dot" style={{background:cargoColor(i)}}/>}{r.priority?'★ ':''}{r.name.trim()||'货物 '+(i+1)}</button></td>
          <td>{[r.length,r.width,r.height].map(n=>n||'—').join(' × ')}</td><td>{r.quantity}</td>
          <td>{p.layout?Number(r.quantity)-p.layout.plan.unplaced[i]:'—'}</td><td>{r.weight}</td>
          <td>{rotationLabel(r)}</td><td>{r.stackable?'允许':'不允许'}</td>
          <td><button className="lc-plain" onClick={()=>p.actions.remove(i)} aria-label={'从表格删除货物 '+(i+1)}><Icon name="trash"/></button></td>
        </tr>)}</tbody>
    </table></div>
    <button onClick={p.actions.add} disabled={p.draft.items.length>=100}><Icon name="plus"/>新增一行</button>
  </div>;
}

function BinNumber({field,title,label,unit='mm',p}:{field:keyof BinFields;title:string;label:string;unit?:string;p:Props}){
  const weight=field==='capacity',limit=field==='limit',optional=weight||limit;
  return <label>{label}<input type="number" aria-label={title} step={weight?0.001:1}
    min={weight?0.001:1} max={weight?1e9:limit?1000:100000} inputMode={weight?'decimal':'numeric'}
    required={!optional} value={p.draft.bin[field]} placeholder={optional?'不限':'—'}
    onChange={e=>p.setBin(field,e.target.value)}/><em>{unit}</em></label>;
}

export function CadLoading(p:Props){
  const {active,running,busy,saved,error,isExample,draft,layout,preset,run,update,actions,expanded,total}=p;
  const {bin,items}=draft,plan=layout?.plan;
  const [tab,setTab]=useState<Tab>('chart'),[panel,setPanel]=useState<Panel>();
  const [tree,setTree]=useState(true),[properties,setProperties]=useState(true),[side,setSide]=useState(true),[search,setSearch]=useState(false);
  const [treeOpen,setTreeOpen]=useState(true),[binsOpen,setBinsOpen]=useState(true),[plansOpen,setPlansOpen]=useState(true);
  const [infoOpen,setInfoOpen]=useState(true),[resultOpen,setResultOpen]=useState(true);
  const [index,setIndex]=useState(0),[target,setTarget]=useState(-1);
  const [view,setView]=useState<Camera>(cadOrbit),[dims,setDims]=useState(true);
  const [flags,setFlags]=useState({grid:true,axes:true,markers:true});
  const [picked,setPicked]=useState<Placement>();
  const fileMenu=useRef<HTMLDetailsElement>(null);
  useDismissibleMenu(fileMenu);
  const title=isExample?'设备配件装箱':'三维装载单';
  useEffect(()=>{
    if(active)window.dispatchEvent(new CustomEvent('cad-job-title',{detail:title}));
  },[active,title]);
  useEffect(()=>{if(!active){setPanel(undefined);if(fileMenu.current)fileMenu.current.open=false;}},[active]);
  useEffect(()=>{if(expanded>=0){setSide(true);setSearch(false);}},[expanded,items.length]);
  useEffect(()=>{setIndex(p.focusBin);setView(cadOrbit);setPicked(undefined);if(plan)setTab('chart');},[plan,p.focusBin]);
  const manualTurn=items[expanded]?.manualTurn;
  useEffect(()=>{
    if(!plan&&manualTurn!==undefined)setTab('chart');
  },[expanded,manualTurn,plan]);
  useEffect(()=>{if(error)setSide(true);},[error]);
  const bins=plan?.bins||[],current=Math.max(0,Math.min(index,bins.length-1));
  const boxes=bins[current];
  const type=presets[preset]?.name||'自定义';
  const all=useMemo(()=>layout&&metrics(layout.input,layout.plan.bins.flat()),[layout]);
  const complete=all&&all.count===total;
  const pct=all&&layout?rate(all.space,volume(layout.input.bin)*bins.length):'—';
  const actual=boxes&&layout?metrics(layout.input,boxes):undefined;
  const remaining=actual&&layout?.input.bin.capacity!=null?number((layout.input.bin.capacity-actual.weight)/1000)+' kg':!bin.capacity?'不限':'—';
  const status=busy?'装载计算中…':!plan?'等待计算':complete?'装载完成':'部分货物未装载';
  const drawOptions=useMemo(()=>({...flags,upright:items.map(r=>r.rotation==='manual'?r.manualTurn!<4:r.rotation!=='free')}),[flags,items]);
  function show(which:Panel){setTarget(expanded<items.length?expanded:-1);setPanel(which);}
  const close=()=>setPanel(undefined);
  const canRun=!!items.length&&!busy;
  function exportList(){if(layout)saveFile('三维装载清单.csv',loadListCsv(layout.input,layout.plan,layout.labels));}
  function exportItems(){if(items.length)saveFile('货物表.csv',cargoTableCsv(items));}
  function printAll(){if(layout){close();p.preview();}else show('output');}
  function choose(i:number){setIndex(i);setPicked(undefined);setView(cadOrbit);}
  function edit(i:number){setSide(true);setSearch(false);p.expand(i);}
  function rotate(k:number){
    const [,yaw,pitch]=axes[k];
    setView({...cadOrbit,yaw,pitch});setTab('chart');close();
  }
  function zoom(factor:number){setView(old=>changeZoom(old,factor));setTab('chart');}
  function zoomAt(slider:HTMLButtonElement,x:number){
    const r=slider.getBoundingClientRect();
    const v=Math.max(0,Math.min(1,(x-r.left)/r.width));
    setView(old=>({...old,zoom:Math.pow(10,(v-.4)*1.15)}));setTab('chart');
  }
  function changeAll(changes:Partial<CargoRow>){
    update({items:items.map((r,i)=>{
      if(target!==-1&&target!==i)return r;
      if(!changes.rotation)return {...r,...changes};
      if(changes.rotation==='manual'&&!r.footprint)return r;
      return withRotation(r,changes.rotation,changes.manualTurn);
    })});close();
    if(changes.rotation==='manual'){
      const selected=target>=0?target:items.findIndex(r=>r.footprint);
      if(selected>=0){edit(selected);setTab('chart');}
    }
  }
  function selectPreset(i:number){
    const q=presets[i];
    update({bin:{...bin,length:q?.length||'',width:q?.width||'',height:q?.height||''}});close();
  }
  useCadActions(active,{
    file:()=>fileMenu.current?.querySelector('summary')?.click(),
    new:actions.new,open:actions.open,save:actions.save,undo:actions.undo,redo:actions.redo,help:actions.help,
    items:()=>{setSide(true);setTab('items');},material:()=>show('preset'),view:()=>show('views'),output:()=>show('output'),print:printAll,
  });
  const tabs=[['items','properties','货物清单'],['chart','view3','装载方案 '+id(current)],['detail','list','装载明细'],['summary','chart','用箱汇总']] as const;
  const cameras=axes.map(([label,yaw,pitch],i)=><button key={label} aria-pressed={view.yaw===yaw&&view.pitch===pitch} onClick={()=>rotate(i)}>{label}</button>);
  const sums=[
    ['用箱数量',plan?bins.length+' 箱':'—'],['已装数量',all?all.count+' / '+total+' 件':'—'],
    ['货物总重',all?number(all.weight/1000)+' kg':'—'],['已装体积',all?m3(all.space)+' m³':'—'],
    ['体积利用率',pct],['剩余载重',remaining],
  ];
  const controls=items.length<100;
  const irregular=items.filter((row,i)=>row.footprint&&(target===-1||target===i));
  return <>
    <div className="cad-ribbon" aria-label="装载参数">
      <CadGroup title="货物管理" className="load-item-tools">
        <CadButton icon="import" onClick={actions.importItems}>导入货物</CadButton>
        <CadButton icon="draw" onClick={actions.draw} disabled={!controls||busy}>绘制货物</CadButton>
        <CadButton icon="addBox" onClick={actions.add} disabled={!controls}>添加货物</CadButton>
        <CadButton icon="template" onClick={()=>saveFile('货物模板.csv',cargoTableCsv(example().items.slice(0,2),true))}>下载模板</CadButton>
      </CadGroup>
      <CadGroup title="容器设置" className="load-bin-fields">
        <CadButton icon="container" drop onClick={()=>show('preset')}>容器预设</CadButton>
        <div className="cad-pair">
          <BinNumber field="length" label="内长" title="容器长度" p={p}/>
          <BinNumber field="width" label="内宽" title="容器宽度" p={p}/>
        </div>
        <div className="cad-pair">
          <BinNumber field="height" label="内高" title="容器高度" p={p}/>
          <BinNumber field="limit" label="数量" title="容器数量" unit="箱" p={p}/>
        </div>
      </CadGroup>
      <CadGroup title="装载参数" className="load-params">
        <div className="cad-pair">
          <BinNumber field="capacity" label="最大载重" title="最大载重" unit="kg" p={p}/>
          <label>装载目标<select value={draft.goal} onChange={e=>update({goal:e.target.value as Draft['goal']})}>
            <option value="count">优先装入更多件数</option><option value="volume">优先装入更大体积</option>
          </select></label>
        </div>
        <CadButton icon="rotate" drop disabled={!items.length} onClick={()=>show('rotate')}>旋转方式</CadButton>
        <CadButton icon="sheets" drop disabled={!items.length} onClick={()=>show('stack')}>允许堆叠</CadButton>
      </CadGroup>
      <CadGroup title="三维装载" headingId="loading-heading">
        <CadButton icon="playLoad" className="load-start" disabled={busy} onClick={run}>开始装载</CadButton>
        <CadButton icon="stop" disabled={!busy} onClick={run} aria-label="停止计算">停止</CadButton>
        <CadButton icon="carton" disabled={!plan} onClick={()=>setTab('summary')}>用箱汇总</CadButton>
      </CadGroup>
      <CadGroup title="视图控制">
        <CadButton icon="view3" drop disabled={!boxes} onClick={()=>show('views')}>立体视图</CadButton>
        <CadButton icon="zoom" drop disabled={!boxes} onClick={()=>show('zoom')}>缩放</CadButton>
        <div className="cad-pair">
          <CadButton icon="fit" small disabled={!boxes} onClick={()=>rotate(0)}>重置视图</CadButton>
          <CadButton icon="dims" small aria-pressed={dims} onClick={()=>setDims(!dims)}>尺寸标注</CadButton>
        </div>
      </CadGroup>
      <CadGroup title="报表与输出">
        <CadButton icon="list" disabled={!plan} onClick={()=>setTab('detail')}>装载明细</CadButton>
        <CadButton icon="print" title="打印预览" disabled={!plan} onClick={printAll}>打印</CadButton>
        <CadButton icon="export" disabled={!plan} onClick={exportList}>导出清单</CadButton>
      </CadGroup>
    </div>
    <div className="cad-body load-results">
      <aside className="cad-left">
        <CadTitle action={<button title={tree?'收起项目管理':'展开项目管理'} onClick={()=>setTree(!tree)}><CadIcon name={tree?'close':'pin'} size={15}/></button>}>项目管理</CadTitle>
        <div className="load-quick">
          <button aria-label="新建项目" title="新建装载单" onClick={actions.new}><CadIcon name="new" size={17}/></button>
          <details className="lc-files" ref={fileMenu}>
            <summary title="文件" aria-label="装载文件菜单"><CadIcon name="open" size={18}/></summary>
            <div onClick={()=>{if(fileMenu.current)fileMenu.current.open=false;}}>
              <button onClick={actions.new}><CadIcon name="new" size={17}/>新建装载单</button>
              <button onClick={actions.open}><CadIcon name="open" size={17}/>打开装载单</button>
              <button onClick={actions.save}><CadIcon name="save" size={17}/>保存装载单</button>
              <button disabled={!items.length} onClick={exportItems}><CadIcon name="export" size={17}/>导出货物表</button>
              <button onClick={actions.example}><CadIcon name="folder" size={17}/>载入示例</button>
              <button onClick={actions.help}><CadIcon name="report" size={17}/>三维装载说明</button>
              <small>{p.savingPaused?'位置锁定待确认，已暂停自动保存':saved?'已自动保存到此浏览器':'未自动保存'}</small>
            </div>
          </details>
          <button aria-label="保存项目" title="保存装载单" onClick={actions.save}><CadIcon name="save" size={17}/></button>
          <button title="撤销装载编辑" disabled={!p.canUndo} onClick={actions.undo}><Icon name="undo"/></button>
          <button title="重做装载编辑" disabled={!p.canRedo} onClick={actions.redo}><Icon name="redo"/></button>
          <button title="重新计算" disabled={!canRun} onClick={run}><CadIcon name="refresh" size={16}/></button>
          <button title="查找货物" onClick={()=>{setSide(true);setSearch(true);}}><CadIcon name="zoom" size={17}/></button>
        </div>
        {tree&&<div className="load-tree">
          <button className="root" aria-expanded={treeOpen} onClick={()=>setTreeOpen(!treeOpen)}><CadIcon name="folder" size={17}/>{title}</button>
          {treeOpen&&<div>
            <button onClick={()=>{setTab('items');setSide(true);}}><CadIcon name="carton" size={17}/>货物清单 ({items.length})</button>
            <button aria-expanded={binsOpen} onClick={()=>setBinsOpen(!binsOpen)}><CadIcon name="container" size={17}/>容器 ({bins.length||1})</button>
            {binsOpen&&<div>
              {(bins.length?bins:[[]]).map((_,n)=>
                <button key={n} onClick={()=>{if(!bins.length){show('preset');return;}choose(n);setTab('chart');}}><CadIcon name="container" size={17}/>{type} {id(n)}</button>)}
            </div>}
            <button aria-expanded={plansOpen} onClick={()=>setPlansOpen(!plansOpen)}><CadIcon name="chart" size={17}/>装载结果</button>
            {plansOpen&&<div><button className={tab==='chart'?'chosen':''} onClick={()=>setTab('chart')}>
              <CadIcon name="view3" size={17}/>{plan?'装载方案 '+id(current):'等待计算'}</button></div>}
          </div>}
        </div>}
        <CadTitle action={<button title={properties?'收起方案属性':'展开方案属性'} onClick={()=>setProperties(!properties)}><CadIcon name={properties?'close':'pin'} size={15}/></button>}>方案属性</CadTitle>
        {properties&&<div className="cad-props">
          <h3><button aria-expanded={infoOpen} onClick={()=>setInfoOpen(!infoOpen)}>容器信息</button></h3>
          {infoOpen&&<>
          <div><span>容器类型</span><span>{type}</span></div>
          <div><span>容器容积</span><span>{+bin.length&&+bin.width&&+bin.height?m3(+bin.length*+bin.width*+bin.height)+' m³':'—'}</span></div>
          <div><span>单箱限重</span><span>{bin.capacity?number(+bin.capacity)+' kg':'不限'}</span></div>
          </>}
          <h3><button aria-expanded={resultOpen} onClick={()=>setResultOpen(!resultOpen)}>装载结果</button></h3>
          {resultOpen&&sums.map(([k,v],i)=><div key={k} title={i===5?'当前箱剩余载重':undefined} data-load={['bins','placed','weight','volume','utilization',''][i]||undefined}>
            <span>{k}</span><span>{i===4?<b>{v}</b>:v}</span>
          </div>)}
        </div>}
      </aside>
      <section className="cad-center" aria-label="装载结果">
        {running&&active&&<div className="load-note mode-running" role="status">二维排样仍在运行，切回后可查看进度。</div>}
        {!saved&&!p.savingPaused&&<div className="load-note">未自动保存，请使用「文件」另存装载单。</div>}
        {error&&<div role="alert" className="load-note lc-error">{error}</div>}
        {p.tools(current)}
        {layout&&<Missing {...layout} inspect={busy?undefined:p.inspect}/>}
        {layout?.input.items.some(r=>!r.weight)&&<div className="load-note">单重填 0 的货物未计入总重</div>}
        <div className="load-content">
          {tab==='items'?<Manifest p={p} edit={edit}/>:!layout&&!busy&&items[expanded]?.rotation==='manual'?
            <ManualScene row={items[expanded]} key={expanded} dimensions={dims}/>:!layout?
            <div className="lc-wait" role="status"><CadIcon name="container" size={48}/><h2>{busy?'正在计算装载方案…':'等待计算'}</h2>
              <p>{busy?'可随时停止计算。':'填写容器和货物信息后，点击「开始装载」查看方案。'}</p></div>:
            tab==='summary'?<div className="load-list"><Summary {...layout} palette={cargoColor}/></div>:
            !boxes?<div className="lc-wait"><h2>当前方案没有装入货物</h2><p>请检查容器内尺寸、限重和货物的旋转限制。</p></div>:
            <>
              <div className="load-camera">
                {bins.length>1&&<button aria-label="上一箱" disabled={current===0} onClick={()=>choose(current-1)}>‹</button>}
                <label title={actual?actual.count+' 件 · '+kg(actual.weight)+' kg · '+actual.utilization:''}><CadIcon name="container" size={18}/>
                  <select aria-label="当前箱号" value={current} onChange={e=>choose(+e.target.value)}>
                    {bins.map((_,n)=><option key={n} value={n}>{n+1} 号箱{bins.length>1?' / '+bins.length:''}</option>)}
                  </select>
                </label>
                {bins.length>1&&<button aria-label="下一箱" disabled={current+1===bins.length} onClick={()=>choose(current+1)}>›</button>}
                {tab==='chart'&&<div role="group" aria-label="观察方向">{cameras}</div>}
              </div>
              {tab==='detail'?<div className="load-list load-details"><p className="muted">坐标以容器左前下角为原点，X 沿长、Y 沿宽、Z 向上，单位为 mm。</p>
                <Detail input={layout.input} labels={layout.labels} boxes={boxes} palette={cargoColor}/></div>:
                <Scene key={current} input={layout.input} labels={layout.labels} boxes={boxes} active={active}
                  cad={{view,setView,dims,options:drawOptions,onPick:setPicked,
                    toggleLock:busy?undefined:i=>p.quickLock(current,i),edit:busy?undefined:i=>p.openMove(current,i)}}/>}
            </>}
        </div>
        <div className="cad-tabs" role="tablist" aria-label="切换装载视图">
          {tabs.map(([key,ic,label])=><button key={key} role="tab" aria-selected={tab===key} className={tab===key?'active':''}
            disabled={!plan&&(key==='detail'||key==='summary')} onClick={()=>setTab(key)}>
            <CadIcon name={ic} size={16}/>{label}</button>)}
          <button title="新建货物行" disabled={!controls} onClick={actions.add}>＋</button>
          <small>{type} {id(current)}　{[bin.length,bin.width,bin.height].map(x=>x?number(+x):'—').join(' × ')} mm</small>
        </div>
      </section>
      <Boxes p={p} side={side} setSide={setSide} search={search} setSearch={setSearch}/>
    </div>
    <footer className="cad-status">
      <span role="status">{complete&&!busy&&<CadIcon name="check" size={17}/>}{status}</span>
      <span>已装载　{all?.count??'—'} / {total} 件</span>
      <span>体积利用率　<strong>{pct}</strong></span>
      <span>货物总重　<strong>{all?number(all.weight/1000)+' kg':'—'}</strong></span>
      <span>用箱数量　{plan?bins.length+' 箱':'—'}</span>
      <span className="load-position" title={picked?'货物起点坐标':'容器中心坐标'}>X　{number(picked?.x??+bin.length/2)}　 Y　{number(picked?.y??+bin.width/2)}　 Z　{number(picked?.z??+bin.height/2)}　 mm</span>
      <div className="load-toggles">
        {(['grid','markers','axes'] as const).map((k,i)=>
          <button key={k} aria-pressed={flags[k]} title={['底面网格','货物编号和方向','坐标轴'][i]} onClick={()=>setFlags({...flags,[k]:!flags[k]})}>
            <CadIcon name={['template','carton','axis'][i]} size={16}/>
          </button>)}
        <button title="适应窗口" onClick={()=>{setView({...view,zoom:1,dx:0,dy:0});setTab('chart');}}><CadIcon name="fit" size={16}/></button>
      </div>
      <div className="load-zoom">
        <span>{Math.round(view.zoom*100)}%</span>
        <button title="缩小视图" disabled={!boxes} onClick={()=>zoom(.8)}>−</button>
        <button className="load-track" aria-label="调整缩放比例" title="点击调整缩放，方向键微调" disabled={!boxes}
          onClick={e=>{if(!e.detail){setView({...view,zoom:1});setTab('chart');}}}
          onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);zoomAt(e.currentTarget,e.clientX);}}
          onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))zoomAt(e.currentTarget,e.clientX);}}
          onKeyDown={e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();zoom(e.key==='ArrowRight'?1.05:1/1.05);}}}>
          <i style={{left:Math.max(0,.4+Math.log10(view.zoom)/1.15)*100+'%'}}/>
        </button>
        <button title="放大视图" disabled={!boxes} onClick={()=>zoom(1.25)}>＋</button>
      </div>
    </footer>
    {panel&&<Modal kind={panel} title={titles[panel]} onClose={close}>
      {panel==='preset'&&<><p>尺寸为容器内长、内宽、内高，单位为 mm。切换规格后请重新装载。</p>
        <div className="load-options">
          {presets.map((q,i)=><button key={q.name} aria-pressed={preset===i} onClick={()=>selectPreset(i)}><CadIcon name="container" size={20}/><span>{q.name}</span><span>· {q.length} × {q.width} × {q.height}</span></button>)}
          <button onClick={()=>selectPreset(-1)}><CadIcon name="dims" size={17}/>自定义尺寸</button>
        </div></>}
      {(panel==='rotate'||panel==='stack')&&<>
        <label>调整范围<select value={target} onChange={e=>setTarget(+e.target.value)}><option value={-1}>全部货物</option>
          {items.map((row,i)=><option key={i} value={i}>{id(i)} · {row.name||'货物 '+(i+1)}</option>)}</select></label>
        <p>{panel==='rotate'?(irregular.length?'选择下列方式由程序计算，或在手动旋转区按顺序点击各轴，再点「应用指定方向」。':'仅水平旋转时保持高度不变。选择任意直角旋转可将货物侧放。'):'取消允许堆叠后，所选货物的顶面不能放置其他货物。'}</p>
        <div className="load-options">{panel==='rotate'?(Object.keys(rotations) as (keyof typeof rotations)[]).map(rotation=>
          <button key={rotation} onClick={()=>changeAll({rotation})}>{rotations[rotation]}</button>):
          [true,false].map(stackable=><button key={String(stackable)} onClick={()=>changeAll({stackable})}>{stackable?'允许顶面堆叠':'禁止顶面堆叠'}</button>)}</div>
        {panel==='rotate'&&irregular.length>0&&<ManualBatch key={target} rows={irregular} bin={bin}
          all={target===-1} onApply={manualTurn=>changeAll({rotation:'manual',manualTurn})}/>}
      </>}
      {panel==='views'&&<div className="load-options">{cameras}</div>}
      {panel==='output'&&<div className="load-options">
        <button disabled={!plan} onClick={()=>{setTab('detail');close();}}><CadIcon name="list" size={17}/>查看装载明细</button>
        <button disabled={!plan} onClick={()=>{setTab('summary');close();}}><CadIcon name="chart" size={17}/>查看用箱汇总</button>
        <button disabled={!plan} onClick={printAll}><CadIcon name="print" size={17}/>打印所有箱的清单</button>
        <button disabled={!plan} onClick={exportList}><CadIcon name="export" size={17}/>导出装载清单 CSV</button>
        <button disabled={!items.length} onClick={exportItems}><CadIcon name="sheet" size={17}/>导出货物表 CSV</button>
      </div>}
      {panel==='zoom'&&<div className="load-options">{[50,75,100,125,150,200,300,500].map(z=>
        <button key={z} onClick={()=>{setView({...view,zoom:z/100,dx:0,dy:0});setTab('chart');close();}}>{z}%</button>)}</div>}
      <div className="modal-actions"><button onClick={close}>关闭</button></div>
    </Modal>}
  </>;
}

