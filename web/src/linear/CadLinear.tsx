import {useEffect,useRef,useState,type ReactNode} from 'react';
import {CadButton,CadGroup,CadIcon,CadTitle,useCadActions} from '../cad/Cad';
import Modal from '../components/Modal';
import {saveFile} from './ImportDialog';
import {cutListCsv,partTableCsv} from './csv';
import {emptyDraft,example,names,summarize,type Draft,type Job,type Part,type Stock} from './model';
import type {LinearInput} from './solver';
import {Report} from './Results';
import {Icon} from './Icon';
import {CadCutChart,Profile,initialCutView,dec,fmt,cutColor,type CutView} from './CadCutChart';
import './cadLinear.css';

type Props={
  preview:()=>void;
  active:boolean;running:boolean;job:Job;input?:LinearInput;busy:boolean;saved:boolean;error:string;
  isExample:boolean;canUndo:boolean;canRedo:boolean;files:ReactNode;
  file:()=>void;create:()=>void;save:()=>void;open:()=>void;help:()=>void;importParts:()=>void;
  add:(kind:'stock'|'part')=>void;run:()=>void;restore:(redo:boolean)=>void;
  changePart:(index:number,key:keyof Part,value:string)=>void;
  changeStock:(index:number,key:keyof Stock,value:string)=>void;
  update:(fields:Partial<Draft>,key?:string)=>void;
};
type Tab='parts'|'chart'|'details'|'summary'|'stock';
type Panel='view'|'output'|'settings'|'find';
const tabs=[['parts','properties','零件清单'],['chart','bars','下料方案 01'],['details','list','切割明细'],['summary','chart','用料汇总']] as const;
const settings=[['kerf','锯缝宽度'],['trimStart','料头预留'],['trimEnd','料尾预留']] as const;
const flags=[['ruler','显示标尺'],['dims','尺寸标注'],['lines','参考线'],['cuts','切割标记'],['legend','零件图例']] as const;

function Field({name,value,change,integer,allowZero,optional,unit=''}:{
  name:string;value:string;change:(value:string)=>void;
  integer?:boolean;allowZero?:boolean;optional?:boolean;unit?:string
}){
  return <span className="lca-field" title={name}>
    <input aria-label={name} type="number" inputMode={integer?'numeric':'decimal'}
      min={allowZero?0:integer?1:.001} max="1000000" step={integer?1:.001} required={!optional}
      value={value} placeholder={optional?'不限':'—'} onChange={e=>change(e.target.value)}/>
    <span aria-hidden="true">{!value?(optional?'不限':'—'):dec(value,integer?0:2)}</span>
    {unit&&<em aria-hidden="true">{unit}</em>}
  </span>;
}
function PaneButton({icon,name,run,disabled=false}:{icon:string;name:string;run:()=>void;disabled?:boolean}){
  return <button type="button" className="lca-mini" onClick={run} aria-label={name} title={name} disabled={disabled}>
    <CadIcon name={icon} size={16}/>
  </button>;
}

export function CadLinear(p:Props){
  const {active,isExample,job,input,changeStock,changePart,update,busy,error}=p;
  const {draft,plan}=job;
  const layout=input&&plan?{input,plan,labels:names(draft),palette:cutColor}:undefined;
  const stats=layout?summarize(layout.input,layout.plan):undefined;
  const title=isExample?'铝型材框架':'一维下料单';
  const total=draft.parts.reduce((n,part)=>n+Number(part.quantity),0);
  const count=Number.isInteger(total)&&total>=0&&total<=5000?total:'—';
  const [tab,setTab]=useState<Tab>('chart'),[panel,setPanel]=useState<Panel>();
  const [stock,setStock]=useState(0),[selected,setSelected]=useState(-1);
  const [view,setView]=useState(initialCutView),[showLeft,setLeft]=useState(true),[showRight,setRight]=useState(true);
  const [propsOpen,setPropsOpen]=useState(true),[treeOpen,setTreeOpen]=useState(true);
  const [filter,setFilter]=useState('all'),[query,setQuery]=useState('');
  const [stockOpen,setStockOpen]=useState(true);
  const [resultOpen,setResultOpen]=useState(true);
  const host=useRef<HTMLDivElement>(null);
  const selectedStock=Math.min(stock,draft.stocks.length-1);
  const current=draft.stocks[selectedStock];
  const selectedPart=selected<draft.parts.length?selected:-1;
  const rows=draft.parts.map((part,i)=>({part,i,done:plan?Number(part.quantity)-plan.unplaced[i]:0}))
    .filter(({part,i,done})=>(filter==='all'||(filter==='done'?done===Number(part.quantity):done<Number(part.quantity)))&&
      (!query||((part.name||'零件 '+(i+1))+' '+part.length).toLowerCase().includes(query.toLowerCase())));
  const pick=(i:number)=>setSelected(s=>i===s?-1:i);
  const move=(t:Tab)=>{setTab(t);setPanel(undefined);};
  const chooseStock=(i:number)=>{setStock(i);move('stock');};
  const resetFilter=()=>{setQuery('');setFilter('all');setSelected(-1);};
  const openParts=()=>{setRight(true);resetFilter();move('parts');};
  const restoreView=()=>{setLeft(true);setRight(true);setTreeOpen(true);setPropsOpen(true);setView(initialCutView);resetFilter();move('chart');};
  const file=()=>{if(showLeft)p.file();else{setLeft(true);requestAnimationFrame(p.file);}};
  const exportList=()=>{if(layout)saveFile('一维下料清单.csv',cutListCsv(layout.input,layout.plan,layout.labels));};
  const exportParts=()=>saveFile('零件表.csv',partTableCsv(draft.parts));
  const printList=()=>{if(!layout){setPanel('output');return;}setPanel(undefined);p.preview();};
  const fit=()=>{setView(v=>({...v,zoom:100}));move('chart');host.current?.querySelector('.lca-plot')?.scrollTo(0,0);};
  const zoom=(n:number)=>{setView(v=>({...v,zoom:Math.min(300,Math.max(50,n))}));setTab('chart');};
  const toggle=(key:Exclude<keyof CutView,'zoom'>)=>{setView(v=>({...v,[key]:!v[key]}));setTab('chart');};
  const add=(kind:'stock'|'part')=>{
    const isStock=kind==='stock';
    if(isStock){chooseStock(draft.stocks.length);setStockOpen(true);}else openParts();
    p.add(kind);
    requestAnimationFrame(()=>{
      const label=isStock?'原料长度 '+(draft.stocks.length+1):'零件长度 '+(draft.parts.length+1);
      const field=host.current?.parentElement?.querySelector<HTMLInputElement>('input[aria-label="'+label+'"]');
      field?.focus();field?.scrollIntoView({block:'nearest',inline:'nearest'});
    });
  };
  const run=()=>{if(!busy){move('chart');setSelected(-1);}p.run();};
  useCadActions(active,{file,new:p.create,open:p.open,save:p.save,help:p.help,
    undo:()=>p.restore(false),redo:()=>p.restore(true),items:openParts,material:()=>move('stock'),
    view:()=>setPanel('view'),output:()=>setPanel('output'),print:printList});
  useEffect(()=>{if(active)window.dispatchEvent(new CustomEvent('cad-job-title',{detail:title}));},[active,title]);
  useEffect(()=>{if(!active)setPanel(undefined);},[active]);
  useEffect(()=>{setSelected(-1);},[draft.parts]);
  const stockField=(i:number,key:keyof Stock,mini=false)=><Field name={(mini?'修改':'')+(key==='length'?'原料长度 ':'原料数量 ')+(i+1)}
    value={draft.stocks[i][key]} change={v=>changeStock(i,key,v)} integer={key==='quantity'} optional={key==='quantity'}
    unit={key==='length'?'mm':'根'}/>;
  const parameter=(index:number,modal=false)=>{
    const [key,label]=settings[index];
    return <label>{label}<Field name={(modal?'设置':'')+label} value={draft[key]} change={v=>update({[key]:v},key)} allowZero unit="mm"/></label>;
  };
  const goal=<label>下料目标<select aria-label="下料目标" value={draft.goal} onChange={e=>update({goal:e.target.value as Draft['goal']})}>
    <option value="length">用料总长最短</option><option value="bars">用料根数最少</option>
  </select></label>;
  const amount=(v:number|undefined,unit:string)=>v===undefined?'—':v+' '+unit;
  const length=(v:number|undefined)=>v===undefined?'—':fmt(v)+' mm';
  const status=busy?'正在下料':!stats?'等待计算':stats.missing?'部分未下料':'下料完成';
  const resultRows=[['原料根数',amount(plan?.bars.length,'根'),'bars'],['已下料数量',amount(stats?.placed,'件'),'placed'],
    ['切割刀数',amount(stats?.cutCount,'刀'),'cuts'],['用料总长',length(stats?.stock),'length'],
    ['材料利用率',stats?.rate??'—','rate'],['余料总长',length(stats?.rest),'rest']];
  const profiles=(i:number,full=false)=>{
    const part=draft.parts[i],done=plan?Number(part.quantity)-plan.unplaced[i]:0;
    const name=part.name||'零件 '+(i+1),prefix=full&&showRight?'编辑':'';
    return <div key={i} className={'lca-item'+(selectedPart===i?' picked':'')+(plan?(plan.unplaced[i]?' short':' done'):'')}>
      <button className="lca-profile" title={'高亮 '+name} aria-label={'高亮零件 '+(i+1)} aria-pressed={selectedPart===i}
        onClick={()=>{pick(i);if(plan)move('chart');}}><Profile i={i} len={Number(part.length)}/></button>
      <div className="lca-name">
        <input type="text" aria-label={prefix+'零件名称 '+(i+1)} value={part.name} title={name} maxLength={60}
          placeholder={'零件 '+(i+1)} onChange={e=>changePart(i,'name',e.target.value)}/>
        <Field name={prefix+'零件长度 '+(i+1)} value={part.length} change={v=>changePart(i,'length',v)} unit="mm"/>
      </div>
      <div className={'lca-qty'+(part.quantity.length>=3?' large':'')}><span>{done} / </span><Field name={prefix+'零件数量 '+(i+1)} value={part.quantity} change={v=>changePart(i,'quantity',v)} integer/></div>
      <button type="button" className="lca-delete" title={'删除 '+name} aria-label={prefix+'删除零件 '+(i+1)}
        onClick={()=>update({parts:draft.parts.filter((_,j)=>j!==i)})}><Icon name="cross" size={13}/></button>
    </div>;
  };

  return <>
    <div className="cad-ribbon">
      <CadGroup title="零件管理">
        <CadButton icon="import" onClick={()=>{resetFilter();setRight(true);p.importParts();}} drop>导入零件</CadButton>
        <CadButton icon="addPart" onClick={()=>add('part')} disabled={draft.parts.length>=200}>添加零件</CadButton>
        <CadButton icon="template" onClick={()=>saveFile('零件模板.csv',partTableCsv(example().parts.slice(0,2)))}>下载模板</CadButton>
      </CadGroup>
      <CadGroup title="原料规格">
        <CadButton icon="profile" onClick={()=>add('stock')} disabled={draft.stocks.length>=20} drop>添加原料</CadButton>
        <div className="cad-pair"><label>原料长度{stockField(selectedStock,'length')}</label><label>可用根数{stockField(selectedStock,'quantity')}</label></div>
      </CadGroup>
      <CadGroup title="切割参数">
        <CadButton icon="saw" onClick={()=>setPanel('settings')} drop>切割设置</CadButton>
        <div className="cad-pair">{parameter(0)}{goal}</div>
        <div className="cad-pair">{parameter(1)}{parameter(2)}</div>
      </CadGroup>
      <CadGroup title="一维下料" headingId="linear-heading">
        <CadButton icon="playBar" onClick={run} disabled={busy}>开始下料</CadButton>
        <CadButton icon="stop" onClick={run} disabled={!busy} aria-label="停止计算">停止</CadButton>
        <CadButton icon="sheets" onClick={()=>move('summary')}>用料汇总</CadButton>
      </CadGroup>
      <CadGroup title="视图控制">
        <CadButton icon="fit" onClick={fit}>适应窗口</CadButton>
        <CadButton icon="zoom" onClick={()=>setPanel('view')} drop>缩放</CadButton>
        <div className="cad-pair">
          <CadButton icon="ruler" small aria-pressed={view.ruler} onClick={()=>toggle('ruler')}>显示标尺</CadButton>
          <CadButton icon="dims" small aria-pressed={view.dims} onClick={()=>toggle('dims')}>尺寸标注</CadButton>
        </div>
      </CadGroup>
      <CadGroup title="报表与输出">
        <CadButton icon="list" onClick={()=>move('details')}>切割明细</CadButton>
        <CadButton icon="print" title="打印预览" onClick={printList} disabled={!layout}>打印</CadButton>
        <CadButton icon="export" onClick={exportList} disabled={!layout}>导出清单</CadButton>
      </CadGroup>
    </div>
    <div className="cad-body linear-results" ref={host}>
      {stats&&<span className="lca-hidden" role="status">已下料 {stats.placed} / {count} 件　成品净长 {length(stats.net)}　锯缝损耗 {length(stats.loss)}　头尾预留 {length(stats.trim)}</span>}
      {showLeft&&<aside className="cad-left" aria-label="下料参数">
        <CadTitle action={<><PaneButton icon="pin" name={treeOpen?'折叠项目树':'展开项目树'} run={()=>setTreeOpen(!treeOpen)}/>
          <PaneButton icon="close" name="隐藏项目管理" run={()=>setLeft(false)}/></>}>项目管理</CadTitle>
        <div className="lca-tools">
          <PaneButton icon="new" name="新建空白项目" run={p.create}/>
          <PaneButton icon="open" name="打开项目文件" run={p.open}/>
          <PaneButton icon="save" name="保存当前项目" run={p.save}/>
          {p.files}
          <PaneButton icon="undo" name="撤销下料编辑" run={()=>p.restore(false)} disabled={!p.canUndo}/>
          <PaneButton icon="redo" name="重做下料编辑" run={()=>p.restore(true)} disabled={!p.canRedo}/>
          <PaneButton icon="zoom" name="视图选项" run={()=>setPanel('view')}/>
        </div>
        <div className="lca-tree">
          <button onClick={()=>setTreeOpen(!treeOpen)} aria-expanded={treeOpen}><span>{treeOpen?'◢':'▶'}</span><CadIcon name="folder" size={17}/><b>{title}</b></button>
          {treeOpen&&<>
            <button className={tab==='parts'?'on':''} onClick={openParts}><CadIcon name="library" size={17}/>零件清单 ({draft.parts.length})</button>
            <button aria-expanded={stockOpen} onClick={()=>{setStockOpen(!stockOpen);move('stock');}}><span>{stockOpen?'◢':'▶'}</span>
              <CadIcon name="sheets" size={17}/>原料规格 ({draft.stocks.length})</button>
            {stockOpen&&draft.stocks.map((s,i)=><button key={i} className={'child'+(tab==='stock'&&selectedStock===i?' on':'')} onClick={()=>chooseStock(i)}>
              <CadIcon name="profile" size={17}/>{isExample?'铝型材':'原料 '+(i+1)}　{dec(s.length,0)} mm
            </button>)}
            <button onClick={()=>setResultOpen(!resultOpen)} aria-expanded={resultOpen}><span>{resultOpen?'◢':'▶'}</span><CadIcon name="chart" size={17}/>下料结果</button>
            {resultOpen&&<button className={'child'+(tab==='chart'?' on':'')} onClick={()=>move('chart')}><CadIcon name="bars" size={17}/>下料方案 01</button>}
          </>}
        </div>
        <CadTitle action={<PaneButton icon={propsOpen?'collapse':'pin'} name={propsOpen?'收起方案属性':'展开方案属性'} run={()=>setPropsOpen(!propsOpen)}/>}>方案属性</CadTitle>
        {propsOpen&&<div className="cad-props">
          <h3><CadIcon name="collapse" size={12}/> 原料信息</h3>
          <div><span>原料长度</span><span>{dec(current.length)} mm</span></div>
          <div><span>锯缝宽度</span><span>{dec(draft.kerf)} mm</span></div>
          <div><span>头尾预留</span><span>{draft.trimStart===draft.trimEnd?'各 '+dec(draft.trimStart):dec(draft.trimStart)+' / '+dec(draft.trimEnd)} mm</span></div>
          <h3><CadIcon name="collapse" size={12}/> 下料结果</h3>
          {resultRows.map(([k,v,key])=><div key={key} data-stat={key}><span>{k}</span><span>{key==='rate'?<b>{v}</b>:v}</span></div>)}
        </div>}
      </aside>}
      <section className="cad-center" aria-label="下料结果">
        {p.running&&active&&<p className="mode-running" role="status">二维排样仍在运行，切回后可查看进度。</p>}
        {!p.saved&&<p className="lc-error">未自动保存，请使用「文件」另存下料单。</p>}
        {error&&<p className="lc-error" role="alert">{error}</p>}
        {tab==='parts'?<div className="lca-sheet">
          <h2>零件清单　<small>共 {draft.parts.length} 种，{count} 件 · 点击名称、长度或数量即可修改</small></h2>
          <div className="lca-edit-list">
            <div className="lca-head"><span>图形</span><span>零件名称 / 长度</span><span>已切 / 需求</span></div>
            {draft.parts.map((_,i)=>profiles(i,true))}
          </div>
          <button onClick={()=>add('part')} disabled={draft.parts.length>=200}>＋ 新增一行</button>
        </div>:tab==='stock'?<div className="lca-sheet">
          <h2>原料规格　<small>选中一行后可在上方编辑，根数留空表示不限</small></h2>
          {draft.stocks.map((s,i)=><div key={i} className={'lca-stock'+(selectedStock===i?' picked':'')}>
            <button onClick={()=>setStock(i)} aria-pressed={selectedStock===i}><CadIcon name="profile" size={22}/>原料 {i+1}</button>
            <label>原料长度{stockField(i,'length',i===selectedStock)}</label>
            <label>可用根数{stockField(i,'quantity',i===selectedStock)}</label>
            <button aria-label={'删除原料 '+(i+1)} title="删除原料" disabled={draft.stocks.length===1}
              onClick={()=>{setStock(0);update({stocks:draft.stocks.filter((_,j)=>i!==j)});}}><Icon name="trash"/></button>
          </div>)}
          <button onClick={()=>add('stock')} disabled={draft.stocks.length>=20}>＋ 新增规格</button>
        </div>:layout?tab==='chart'?<CadCutChart layout={layout} view={view} selected={selectedPart} pick={pick}/>:
          <div className="lc-result-body" key={tab}><Report layout={layout} tab={tab} print={false}/></div>:
          <div className="lc-wait" role="status"><CadIcon name="bars" size={50}/><h2>{busy?'正在计算下料方案…':'等待计算'}</h2>
            <p>{busy?'可随时停止计算。':'设置原料和零件后，点击「开始下料」查看方案。'}</p>
            {!busy&&<button onClick={openParts}>编辑零件清单</button>}
          </div>}
        <div className="cad-tabs">
          <button aria-label="前一视图" onClick={()=>move(tabs[(tabs.findIndex(v=>v[0]===tab)+3)%4][0])}>‹</button>
          <button aria-label="后一视图" onClick={()=>move(tabs[(tabs.findIndex(v=>v[0]===tab)+1)%4][0])}>›</button>
          {tabs.map(([id,icon,text])=><button key={id} className={tab===id?'active':''} aria-pressed={tab===id}
              aria-label={id==='chart'?'下料图':text+'视图'} onClick={()=>move(id)}><CadIcon name={icon} size={15}/>{text}</button>)}
          <button aria-label="新增零件" title="新增零件" disabled={draft.parts.length>=200} onClick={()=>add('part')}>＋</button>
          {tab==='stock'&&<button className="active" onClick={()=>move('chart')}>原料规格　×</button>}
          <small>{draft.stocks.length===1?(isExample?'铝型材　':'原料　')+dec(current.length)+' mm':'原料 '+draft.stocks.length+' 种'}{plan?' × '+plan.bars.length+' 根':''}</small>
        </div>
      </section>
      {showRight&&<aside className="cad-right">
        <CadTitle action={<><PaneButton icon="pin" name="编辑全部零件" run={openParts}/><PaneButton icon="close" name="隐藏零件清单" run={()=>setRight(false)}/></>}>零件清单</CadTitle>
        <div className="lca-filter">
          <select aria-label="按下料状态筛选零件" value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="all">全部零件</option><option value="done">已全部下料</option><option value="missing">未完成下料</option>
          </select>
          <PaneButton icon="zoom" name="查找零件" run={()=>setPanel('find')}/>
        </div>
        {query&&<button className="lca-query" onClick={()=>setQuery('')}>查找 {query}　×</button>}
        <div className="lca-head"><span>图形</span><span>名称 / 长度</span><span>已切 / 需求</span></div>
        <div className="lca-list">{rows.map(({i})=>profiles(i))}
          {!rows.length&&<p>{draft.parts.length?'无匹配零件':'请添加或导入零件'}</p>}
        </div>
        <div className="lca-foot"><i className={stats&&!stats.missing?'ok':''}/>{stats&&!stats.missing?'已全部下料':stats?stats.missing+' 件未下料':'待下料'}
          <span>共 {draft.parts.length} 种，{count} 件</span></div>
      </aside>}
    </div>
    <footer className="cad-status">
      <CadIcon name={stats&&!stats.missing?'check':'bars'} size={17}/>
      <span role="status">{status}</span>
      <span>已下料 {stats?.placed??0} / {count} 件</span>
      <span>材料利用率　<b>{stats?.rate??'—'}</b></span>
      <span>用料总长　<b>{length(stats?.stock)}</b></span><span>余料总长　{length(stats?.rest)}</span>
      <span className="lca-coord">锯缝　{dec(draft.kerf)}　　 料头　{dec(draft.trimStart)}　　 料尾　{dec(draft.trimEnd)}</span>
      <span>mm</span>
      <button onClick={()=>toggle('lines')} aria-label="参考线" aria-pressed={view.lines} title="参考线">▦</button>
      <button onClick={()=>toggle('cuts')} aria-label="切割标记" aria-pressed={view.cuts} title="切割标记">⌖</button>
      <button onClick={()=>setPanel('view')} aria-label="视图设置" title="视图设置"><CadIcon name="fit" size={15}/></button>
      <button onClick={fit} title="恢复适应窗口">{view.zoom}%</button>
      <button onClick={()=>zoom(view.zoom-10)} disabled={view.zoom<=50} aria-label="缩小">−</button>
      <input aria-label="下料图缩放比例" type="range" min="50" max="300" step="5" value={view.zoom} onChange={e=>zoom(+e.target.value)}/>
      <button onClick={()=>zoom(view.zoom+10)} disabled={view.zoom>=300} aria-label="放大">＋</button>
    </footer>
    {panel&&<Modal kind={panel} title={{output:'报表与输出',settings:'切割设置',view:'视图设置',find:'查找零件'}[panel]} onClose={()=>setPanel(undefined)}>
      {panel==='settings'?<>
        <div className="lca-settings">{settings.map((v,i)=><div key={v[0]}>{parameter(i,true)}</div>)}</div>
        <p>锯缝在相邻零件间扣除。两端预留应包含修边损耗，末件恰好切到可用末端时免切最后一刀。</p>
        <button onClick={()=>{const {kerf,trimStart,trimEnd}=emptyDraft();update({kerf,trimStart,trimEnd});}}><CadIcon name="refresh" size={17}/>恢复默认切割参数</button>
      </>:panel==='view'?<>
        <div className="lca-settings">
          <label><input type="checkbox" checked={showLeft} onChange={()=>setLeft(!showLeft)}/>项目管理</label>
          <label><input type="checkbox" checked={showRight} onChange={()=>setRight(!showRight)}/>零件清单</label>
          {flags.map(([k,text])=><label key={k}><input type="checkbox" checked={view[k]} onChange={()=>toggle(k)}/>{text}</label>)}
        </div>
        <label>下料图缩放　{view.zoom}%<input type="range" min="50" max="300" step="5" value={view.zoom} onChange={e=>zoom(+e.target.value)}/></label>
        <button onClick={restoreView}><CadIcon name="refresh" size={17}/>恢复默认视图</button>
      </>:panel==='find'?<>
        <label>零件名称或长度<input autoFocus type="search" maxLength={60} value={query} onChange={e=>setQuery(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter')setPanel(undefined);}}/></label><p>按当前筛选条件找到 {rows.length} 种零件。</p>
        <button onClick={resetFilter}><CadIcon name="refresh" size={17}/>清除筛选</button>
      </>:<>
        <button onClick={printList} disabled={!layout}><CadIcon name="print" size={17}/>打印完整下料单</button>
        <button onClick={exportList} disabled={!layout}><CadIcon name="export" size={17}/>导出下料清单 CSV</button>
        <button onClick={exportParts} disabled={!draft.parts.length}><CadIcon name="sheet" size={17}/>导出零件表 CSV</button>
        <button onClick={p.save}><CadIcon name="save" size={17}/>保存下料单 JSON</button>
        {!layout&&<p>完成计算后可以打印下料单或导出下料清单。</p>}
      </>}
      <div className="modal-actions"><button className="primary" onClick={()=>setPanel(undefined)}>完成</button></div>
    </Modal>}
  </>;
}
