import {useState} from 'react';
import {color,Icon} from './Icon';
import {mm,names,percent,segments,summarize,type Job} from './model';
import type {LinearBar,LinearInput,LinearPlan} from './solver';
import {cutListCsv} from './csv';
import {PrintReport,type ReportView} from '../cad/PrintReport';

export type Layout={input:LinearInput;plan:LinearPlan;labels:string[];palette?:typeof color};
type Display='chart'|'details'|'summary';
const tabList=[['chart','bars','下料图'],['details','table','切割明细'],['summary','list','用料汇总']] as const;
const id=(i:number)=>String(i+1).padStart(2,'0');
const length=(n:number)=> (n/1000).toLocaleString('zh-CN',{maximumFractionDigits:3});
const position=(n:number,base:number)=>100*n/base+'%';

function Scale({size}:{size:number}){
  const labels=Array.from({length:7},(_,i)=>Math.round(i*size/6));
  return <div className="lc-scale" aria-hidden="true">
    {labels.map((v,i)=><span key={i}>{mm(v)}</span>)}
  </div>;
}

export function CutTable({bar,input,labels,palette=color,rod}:{bar:LinearBar;input:LinearInput;labels:string[];palette?:typeof color;rod?:string}){
  return <div className="lc-scroll"><table className="lc-table">
    <thead><tr><th>顺序</th><th>零件名称{rod&&' · 料号 '+rod}</th><th>长度</th><th>起点</th><th>终点</th><th>随后锯耗</th></tr></thead>
    <tbody>{segments(input,bar).map((s,j)=><tr key={j}>
      <td>{j+1}</td><td><i className="lc-dot" style={{background:palette(s.part)}}/>{labels[s.part]}</td>
      <td>{mm(s.length)}</td><td>{mm(s.start)}</td><td>{mm(s.end)}</td><td>{s.cut?mm(s.loss):'免切'}</td>
    </tr>)}</tbody>
  </table></div>;
}

function Bar({bar,index,input,labels,max,details,print,palette=color}:{
  bar:LinearBar;index:number;input:LinearInput;labels:string[];max:number;details:boolean;print:boolean;palette?:typeof color;
}){
  const [open,setOpen]=useState(false);
  const size=input.stocks[bar.stock].length;
  const net=size-input.trimStart-input.trimEnd-bar.kerfLoss-bar.remainder;
  const info=<><span className="lc-index">{id(index)}</span><strong title={'原料规格 '+id(bar.stock)}>{mm(size)} mm</strong>
    <span className="lc-count">{bar.pieces.length} 件 · {bar.cuts} 刀</span>
    <span className="lc-free">余料 <b>{mm(bar.remainder)}</b> mm</span>
    <span className="lc-percent">{percent(net,size)}</span></>;
  const show=details||open||print;
  return <article className="linear-bar">
    {details||print?<div className="lc-caption">{info}</div>:
      <button type="button" className="lc-caption" aria-expanded={show}
        aria-label={(open?'收起':'展开')+'第 '+(index+1)+' 根切割明细'} onClick={()=>setOpen(v=>!v)}>
        {info}<Icon name="down" size={15}/>
      </button>}
    {!details&&<div className="lc-track" style={{width:position(size,max)}} role="img"
      aria-label={'第 '+(index+1)+' 根，原料 '+mm(size)+' mm，'+bar.pieces.length+' 件，余料 '+mm(bar.remainder)+' mm'}>
      {input.trimStart>0&&<div className="lc-trim" style={{width:position(input.trimStart,size)}} title={'料头预留 '+mm(input.trimStart)+' mm'}/>}
      {segments(input,bar).map((s,j)=><div className="lc-segment" key={j}
          style={{left:position(s.start,size),width:position(s.length,size),background:palette(s.part)}}
          title={`${j+1}. ${labels[s.part]}　${mm(s.length)} mm\n起点 ${mm(s.start)} → 终点 ${mm(s.end)} mm`}>
        <span>{labels[s.part]}</span><strong>{mm(s.length)}</strong></div>)}
      {bar.remainder>0&&<div className="lc-scrap" style={{width:position(bar.remainder,size),right:position(input.trimEnd,size)}}
        title={'余料 '+mm(bar.remainder)+' mm'}><span>{mm(bar.remainder)}</span></div>}
      {input.trimEnd>0&&<div className="lc-trim" style={{right:0,width:position(input.trimEnd,size)}} title={'料尾预留 '+mm(input.trimEnd)+' mm'}/>}
    </div>}
    {show&&<CutTable bar={bar} input={input} labels={labels} palette={palette} rod={print?id(index):undefined}/>}
  </article>;
}

function Summary({input,plan,labels,palette=color}:Layout) {
  const {perStock,loss,trim,net,rest,stock}=summarize(input,plan);
  return <div className="lc-summary">
    <h3>原料用量</h3>
    <div className="lc-scroll"><table className="lc-table">
      <thead><tr><th>规格</th><th>长度 (mm)</th><th>库存</th><th>用量</th><th>剩余根数</th><th>余料 (mm)</th></tr></thead>
      <tbody>{input.stocks.map((s,i)=><tr key={i}>
        <td>{id(i)}</td><td>{mm(s.length)}</td><td>{s.quantity??'不限'}</td><td>{perStock[i]}</td>
        <td>{s.quantity===null?'不限':s.quantity-perStock[i]}</td>
        <td>{mm(plan.bars.reduce((n,b)=>n+(b.stock===i?b.remainder:0),0))}</td>
      </tr>)}</tbody>
    </table></div>
    <h3>长度核算 <small>mm</small></h3>
    <dl className="lc-balance">{[['成品净长',net],['锯缝损耗',loss],['头尾预留',trim],['余料合计',rest],['用料总长',stock]].map(([label,value])=>
      <div key={label}><dt>{label}</dt><dd>{length(Number(value))}</dd></div>)}</dl>
    <h3>零件完成情况</h3>
    <div className="lc-scroll"><table className="lc-table">
      <thead><tr><th>零件名称</th><th>长度 (mm)</th><th>需求</th><th>已下料</th><th>未下料</th></tr></thead>
      <tbody>{input.parts.map((p,i)=><tr key={i}><td><i className="lc-dot" style={{background:palette(i)}}/>{labels[i]}</td>
        <td>{mm(p.length)}</td><td>{p.quantity}</td><td>{p.quantity-plan.unplaced[i]}</td>
        <td className={plan.unplaced[i]?'lc-shortage':''}>{plan.unplaced[i]}</td></tr>)}</tbody>
    </table></div>
  </div>;
}
export function Missing({input,plan,labels}:Layout){
  const room=Math.max(...input.stocks.map(s=>s.length))-input.trimStart-input.trimEnd;
  const missing=plan.unplaced.reduce((s,n)=>s+n,0);
  if(!missing)return null;
  const entries=plan.unplaced.map((count,i)=>count?
    labels[i]+'（'+mm(input.parts[i].length)+' mm）× '+count+(input.parts[i].length>room?'，超过可用长度':''):null).filter(Boolean);
  return <div className="lc-shortage" role="alert">
    <strong>{missing} 件未下料</strong>　请检查原料长度和库存数量。
    <p>{entries.slice(0,4).join('、')}{entries.length>4?' 等 '+entries.length+' 种，详见用料汇总。':''}</p>
  </div>;
}

export function Report({layout,tab,print}: {layout:Layout;tab:Display;print:boolean}){
  const {input,plan,labels}=layout;
  const [page,setPage]=useState(0);
  const max=Math.max(...plan.bars.map(b=>input.stocks[b.stock].length));
  const step=40;
  const start=print?0:page*step;
  const details=tab==='details'&&!print;
  return <>
    <Missing {...layout}/>
    {(print||tab==='summary')&&<Summary {...layout}/>}
    {(print||tab!=='summary')&&!!plan.bars.length&&<div className="lc-paper">
      {print&&<h3>下料图与切割明细</h3>}
      <div className="lc-notes">
        <span>{details?'起点和终点均从原料左端量起':print?'切割位置从原料左端量起':'点击料号查看切割明细'} · mm</span>
        {!details&&<div className="lc-legend">
          {input.trimStart+input.trimEnd>0&&<span><i className="lc-trim"/>头尾预留</span>}
          {input.kerf>0&&<span><i className="lc-saw"/>锯缝</span>}
          <span><i className="lc-scrap"/>余料</span></div>}
      </div>
      {!details&&<Scale size={max}/>}
      {plan.bars.slice(start,print?undefined:start+step).map((bar,i)=>
        <Bar key={i+start} index={i+start} bar={bar} input={input} labels={labels} max={max} details={details} print={print} palette={layout.palette}/>)}
      {!print&&plan.bars.length>step&&<div className="lc-pager">
        <button disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>
        第 {page+1} / {Math.ceil(plan.bars.length/step)} 页
        <button disabled={start+step>=plan.bars.length} onClick={()=>setPage(page+1)}>下一页</button>
      </div>}
    </div>}
    {!plan.bars.length&&tab!=='summary'&&<p className="lc-nodata">当前原料无法切出所需零件，请添加更长的原料。</p>}
  </>;
}

export function LinearPrint({layout,project,view}:{layout:Layout;project?:string;view:ReportView}){
  const {input,plan}=layout;
  const s=summarize(input,plan);
  return <PrintReport view={view} title="一维下料单" project={project} excel={{mode:'linear',layout}}
    meta={<><span>锯缝 {mm(input.kerf)} mm</span><span>料头预留 {mm(input.trimStart)} mm</span>
      <span>料尾预留 {mm(input.trimEnd)} mm</span><span>长度单位 mm</span></>}
    metrics={[
      ['材料利用率',s.rate],['已下料 / 需求',s.placed+' / '+(s.placed+s.missing)+' 件'],
      ['用料根数',plan.bars.length+' 根'],['用料总长 (mm)',length(s.stock)],['余料总长 (mm)',length(s.rest)],['切割次数',s.cutCount+' 刀']
    ]}>
    <div className={layout.palette?'ns-cut ns-cut-cad':'ns-cut'}>
      <Report layout={layout} tab="chart" print/>
    </div>
  </PrintReport>;
}

export function Results({job,input,busy,save,preview}:{
  preview:()=>void;
  job:Job;input?:LinearInput;busy:boolean;save:(fileName:string,text:string)=>void;
}){
  const [tab,setTab]=useState<Display>('chart');
  const layout=job.plan&&input?{plan:job.plan,input,labels:names(job.draft)}:undefined;
  const stats=layout?summarize(layout.input,layout.plan):undefined;
  const metrics=[
    ['rate','材料利用率',stats?.rate,''],
    ['bars','用料根数',job.plan?.bars.length,'根'],
    ['length','用料总长',stats&&length(stats.stock),'mm'],
    ['rest','余料总长',stats&&length(stats.rest),'mm'],
    ['cuts','切割次数',stats?.cutCount,'刀'],
  ];
  return <section className="linear-results" aria-label="下料结果">
    <div className="lc-print-title"><h2>Nest Studio · 一维下料单</h2>
      <p>锯缝 {job.draft.kerf} mm　料头预留 {job.draft.trimStart} mm　料尾预留 {job.draft.trimEnd} mm　长度单位 mm</p>
    </div>
    <dl className="lc-metrics">{metrics.map(([key,label,value,unit])=>
      <div key={key} data-stat={key}><dt>{label}</dt><dd>{value??'—'} {value!==undefined&&unit&&<small>{unit}</small>}</dd></div>)}</dl>
    <div className="lc-tools">
      <div role="group" aria-label="切换结果视图">{tabList.map(([key,icon,label])=>
        <button key={key} aria-pressed={tab===key} onClick={()=>setTab(key)}><Icon name={icon}/>{label}</button>)}</div>
      <div>
        <button disabled={!layout} title="打印预览" onClick={preview}><Icon name="print"/>打印</button>
        <button className="primary" disabled={!layout} title="下载含用料汇总、逐件切割位置和缺料明细的 CSV 文件"
          onClick={()=>layout&&save('一维下料清单.csv',cutListCsv(layout.input,layout.plan,layout.labels))}>
          <Icon name="export"/>导出清单</button>
      </div>
    </div>
    <div className="lc-result-body" key={tab}>
      {layout?<Report layout={layout} tab={tab} print={false}/>:
        <div className="lc-wait" role="status"><Icon name="bars" size={50}/>
          <h2>{busy?'正在计算下料方案…':'等待计算'}</h2>
          <p>{busy?'可随时停止计算。':'设置原料和零件后，点击「开始下料」查看方案。'}</p></div>}
    </div>
    <div className="lc-status" role="status">
      {stats?<><strong>{!stats.missing&&<Icon name="ok"/>}已下料 {stats.placed} / {stats.placed+stats.missing} 件</strong>
        <span>成品净长 {length(stats.net)} mm</span><span>锯缝损耗 {length(stats.loss)} mm</span>
        <span>头尾预留 {length(stats.trim)} mm</span></>:busy?'计算中…':'修改参数后需重新计算'}
    </div>
  </section>;
}
