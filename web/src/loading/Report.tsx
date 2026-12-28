import {useEffect,useState,type ReactNode} from 'react';
import {Icon,color} from '../linear/Icon';
import {saveFile} from '../linear/ImportDialog';
import type {LoadInput,LoadPlan,Placement} from './solver';
import {loadListCsv} from './csv';
import {placedAxes} from './validate';
import {oversize,prismFrame} from './prism';
import {axesText} from './orientation';
import {kg,m3,metrics,rate,sizeText,volume} from './model';
import {Scene} from './Scene';
import {cargoColor} from './render';
import {LoadDrawing} from './LoadDrawing';
import {PrintReport,type ReportView} from '../cad/PrintReport';

export type Layout={input:LoadInput;plan:LoadPlan;labels:string[]};
type View='chart'|'detail'|'summary';
function Cube({size=17}:{size?:number}){
  return <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m10 1.7 7.5 4.1v8.4L10 18.3l-7.5-4.1V5.8L10 1.7ZM2.5 5.8 10 10l7.5-4.2M10 10v8.3"/>
  </svg>;
}

export function Detail({input,labels,boxes,palette=color,binNo}:{input:LoadInput;labels:string[];boxes:Placement[];palette?:typeof color;binNo?:number}){
  return <div className="lc-scroll"><table className="lc-table">
    <thead><tr><th>顺序</th><th>货物名称{binNo&&' · 第 '+binNo+' 箱'}</th><th>X</th><th>Y</th><th>Z</th><th>装载尺寸 (mm)</th><th>朝向</th><th>单重 (kg)</th></tr></thead>
    <tbody>{boxes.map((b,i)=><tr key={i}><td>{i+1}</td><td><i className="lc-dot" style={{background:palette(b.item)}}/>{labels[b.item]}</td>
      <td>{b.x}</td><td>{b.y}</td><td>{b.z}</td><td>{sizeText(b)}</td><td>{placedAxes(input.items[b.item],b)}</td>
      <td>{kg(input.items[b.item].weight)}</td></tr>)}</tbody>
  </table></div>;
}
export function Summary({input,plan,labels,palette=color}:Layout&{palette?:typeof color}){
  return <div className="lc-summary">
    <h3>分箱统计</h3>
    <div className="lc-scroll"><table className="lc-table">
      <thead><tr><th>箱号</th><th>已装件数</th><th>装载体积 (m³)</th><th>体积利用率</th><th>装载高度 (mm)</th><th>重量 (kg)</th><th>剩余载重 (kg)</th></tr></thead>
      <tbody>{plan.bins.map((boxes,i)=>{
        const stat=metrics(input,boxes);
        return <tr key={i}><td>{i+1}</td><td>{boxes.length}</td><td>{m3(stat.space)}</td><td>{stat.utilization}</td><td>{stat.top}</td>
          <td>{kg(stat.weight)}</td><td>{input.bin.capacity===null?'不限':kg(input.bin.capacity-stat.weight)}</td></tr>;
      })}</tbody>
    </table></div>
    <h3>货物汇总</h3>
    <div className="lc-scroll"><table className="lc-table">
      <thead><tr><th>货物名称</th><th>原始尺寸 (mm)</th><th>需求</th><th>已装载</th><th>未装载</th><th>已装重量 (kg)</th></tr></thead>
      <tbody>{input.items.map((p,i)=>{
        const n=p.quantity-plan.unplaced[i];
        return <tr key={i}><td><i className="lc-dot" style={{background:palette(i)}}/>{p.priority?'★ ':''}{labels[i]}</td>
          <td>{sizeText(p)}{p.rotation==='manual'&&<small className="pose-report">手动旋转　{axesText(p.manualTurn!)}</small>}</td><td>{p.quantity}</td><td>{n}</td>
          <td className={plan.unplaced[i]?'lc-shortage':''}>{plan.unplaced[i]}</td><td>{kg(p.weight*n)}</td></tr>;
      })}</tbody>
    </table></div>
  </div>;
}
export function Missing({input,plan,labels,inspect}:Layout&{inspect?:()=>void}){
  const missing=plan.unplaced.reduce((a,b)=>a+b,0);
  if(!missing)return null;
  const entries=plan.unplaced.flatMap((n,i)=>{
    if(!n)return [];
    const item=input.items[i],b=input.bin;
    const fit=(x:number,y:number,z:number)=>x<=b.length&&y<=b.width&&z<=b.height;
    const {length:l,width:w,height:h}=item;
    let why='';
    if(b.capacity!==null&&item.weight>b.capacity)why='单件超重';
    else if(item.rotation==='manual'){
      const frame=prismFrame(item,item.manualTurn!);
      if(oversize(frame,b))why='指定方向 '+sizeText(frame)+' mm 超出容器内'+oversize(frame,b);
    }
    else if(!fit(l,w,h)&&!(item.rotation!=='fixed'&&fit(w,l,h))&&!(item.rotation==='free'&&
      (fit(h,w,l)||fit(w,h,l)||fit(h,l,w)||fit(l,h,w))))why='尺寸或方向不符';
    return [labels[i]+' × '+n+(why?'（'+why+'）':'')];
  });
  return <div className="lc-shortage" role="alert"><strong>{missing} 件未装载</strong>{'　'}
    {entries.slice(0,3).join('、')}{entries.length>3?' 等 '+entries.length+' 种，详见用箱汇总。':''}
    {inspect&&<button className="plan-reason" onClick={inspect}>查看原因 ›</button>}
  </div>;
}

export function LoadPrint({layout,project,view}:{layout:Layout;project?:string;view:ReportView}){
  const {input,labels,plan}=layout;
  const {bin}=input,all=metrics(input,plan.bins.flat());
  const total=input.items.reduce((n,item)=>n+item.quantity,0);
  return <PrintReport view={view} title="三维装载单" project={project} excel={{mode:'load',layout}}
    meta={<><span>容器内尺寸 {sizeText(bin)} mm</span>
      <span>单箱限重 {bin.capacity===null?'不限':kg(bin.capacity)+' kg'}</span></>}
    metrics={[
      ['体积利用率',rate(all.space,volume(bin)*plan.bins.length)],['已装载 / 需求',all.count+' / '+total+' 件'],
      ['用箱数量',plan.bins.length+' 箱'],['装载体积 (m³)',m3(all.space)],['货物总重 (kg)',kg(all.weight)]
    ]}>
    <div className="ns-load">
      <Missing {...layout}/>
      <Summary {...layout} palette={cargoColor}/>
      <p className="ns-coordinates">坐标从容器左前下角量起，X 沿长、Y 沿宽、Z 向上，单位为 mm。</p>
      {plan.bins.map((boxes,n)=>{
        const stat=metrics(input,boxes);
        return <section key={n} className="ns-bin">
          <div className="ns-bin-head">
            <LoadDrawing bin={bin} boxes={boxes}/>
            <div><h3>第 {n+1} 箱 · {boxes.length} 件</h3>
              <dl>{[['体积利用率',stat.utilization],['装载高度',stat.top+' mm'],
                ['装载体积',m3(stat.space)+' m³'],['重量',kg(stat.weight)+' kg']].map(([key,value])=>
                <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
            </div>
          </div>
          <Detail input={input} labels={labels} boxes={boxes} palette={cargoColor} binNo={n+1}/>
        </section>;
      })}
    </div>
  </PrintReport>;
}

export function Browser({layout,view,active,tools,inspect,focusBin=0}:{focusBin?:number;inspect?:()=>void;tools?:(index:number)=>ReactNode;layout:Layout;view:View;active:boolean}){
  const {input,labels,plan}=layout;
  const [index,setIndex]=useState(0);
  useEffect(()=>setIndex(focusBin),[plan,focusBin]);
  const i=Math.min(index,plan.bins.length-1);
  const boxes=plan.bins[i];
  const current=boxes?metrics(input,boxes):undefined;
  const note=<p className="muted">坐标从容器左前下角量起，X 沿长、Y 沿宽、Z 向上，单位为 mm。</p>;
  return <>
    {tools?.(Math.max(0,i))}
    <Missing {...layout} inspect={inspect}/>
    {view==='summary'?<div className="load-list"><Summary {...layout}/></div>:
      !current?<div className="lc-wait"><Cube size={46}/><h2>当前方案没有装入货物</h2>
        <p>请检查容器内尺寸、限重和货物的旋转限制。</p></div>:
      <div className={'load-card'+(view==='detail'?' load-detail':'')}>
        <div className="load-line">
          <div className="load-switch">
            <button aria-label="上一箱" disabled={i<=0} onClick={()=>setIndex(i-1)}>‹</button>
            <select aria-label="当前箱号" value={i} onChange={e=>setIndex(Number(e.target.value))}>
              {plan.bins.map((_,n)=><option value={n} key={n}>第 {n+1} 箱 / 共 {plan.bins.length} 箱</option>)}
            </select>
            <button aria-label="下一箱" disabled={i>=plan.bins.length-1} onClick={()=>setIndex(i+1)}>›</button>
          </div>
          <span>{current.count} 件　{kg(current.weight)}{input.bin.capacity?' / '+kg(input.bin.capacity):''} kg　<b>{current.utilization}</b></span>
        </div>
        {view==='detail'?<div className="load-list">{note}<Detail input={input} labels={labels} boxes={boxes}/></div>:
          <Scene key={i} boxes={boxes} labels={labels} input={input} active={active}/>}
      </div>}
  </>;
}

export function Report({layout,active,busy,preview,tools,inspect,focusBin=0}:{focusBin?:number;inspect?:()=>void;tools?:(index:number)=>ReactNode;layout?:Layout;active:boolean;busy:boolean;preview:()=>void}){
  const [view,setView]=useState<View>('chart');
  useEffect(()=>{if(!layout)setView('chart');},[!!layout]);
  const bins=layout?.plan.bins,all=layout&&metrics(layout.input,layout.plan.bins.flat());
  const total=layout?.input.items.reduce((a,b)=>a+b.quantity,0);
  const stats=[
    ['utilization','体积利用率',layout&&all?rate(all.space,volume(layout.input.bin)*layout.plan.bins.length):undefined,''],
    ['placed','已装载 / 需求',all?all.count+' / '+total:undefined,'件'],
    ['bins','用箱数量',bins?.length,'箱'],
    ['volume','装载体积',all&&m3(all.space),'m³'],
    ['weight','货物总重',all&&kg(all.weight),'kg'],
  ];
  return <section className="load-results" aria-label="装载结果">
    <dl className="lc-metrics">{stats.map(([key,label,value,unit])=>
      <div key={key} data-load={key}><dt>{label}</dt><dd>{value??'—'} {value!==undefined&&unit&&<small>{unit}</small>}</dd></div>)}</dl>
    <div className="lc-tools">
      <div role="group" aria-label="切换装载视图">
        <button aria-pressed={view==='chart'} onClick={()=>setView('chart')}><Cube/>三维视图</button>
        <button aria-pressed={view==='detail'} onClick={()=>setView('detail')}><Icon name="table"/>装载明细</button>
        <button aria-pressed={view==='summary'} onClick={()=>setView('summary')}><Icon name="list"/>用箱汇总</button>
      </div>
      <div>
        <button disabled={!layout} onClick={preview} title="打印预览（所有箱的装载清单）"><Icon name="print"/>打印</button>
        <button disabled={!layout} className="primary" title="导出所有箱的 CSV 清单"
          onClick={()=>layout&&saveFile('三维装载清单.csv',loadListCsv(layout.input,layout.plan,layout.labels))}><Icon name="export"/>导出清单</button>
      </div>
    </div>
    <div className="load-body">
      {!layout&&tools?.(0)}
      {layout?<Browser focusBin={focusBin} inspect={busy?undefined:inspect} tools={tools} layout={layout} view={view} active={active}/>:
        <div className="lc-wait" role="status"><Cube size={50}/><h2>{busy?'正在计算装载方案…':'等待计算'}</h2>
          <p>{busy?'可随时停止计算。':'填写容器和货物信息后，点击「开始装载」查看方案。'}</p></div>}
    </div>
    <div className="lc-status" role="status">
      {layout?<>{all?.count===total?<strong><Icon name="ok"/>装载校验通过</strong>:<b className="lc-shortage">部分货物未装载</b>}
        <span>容器 {sizeText(layout.input.bin)} mm</span>
        {layout.input.items.some(p=>p.weight===0)?<span className="lc-shortage">单重填 0 的货物未计入总重</span>:
          view==='chart'&&<span>拖动旋转 · 滚轮缩放 · 按住 Shift 拖动平移 · 点击查看货物</span>}</>:
        busy?'计算中…':'修改参数后需重新计算'}
    </div>
  </section>;
}
