import {useMemo,useState} from 'react';
import Modal from '../components/Modal';
import {CadIcon} from '../cad/Cad';
import {cadOrbit} from './render';
import {Scene,changeZoom} from './Scene';
import {sectionAt,vacantCells} from './space';
import {remaining} from './diagnosis';
import {kg,m3,rate,sizeText,volume} from './model';
import type {Layout} from './Report';
import type {Placement,Size} from './solver';

function Slice({bin,boxes,z,labels}:{bin:Size;boxes:Placement[];z:number;labels:string[]}){
  const {pieces,total,free}=useMemo(()=>sectionAt(bin,boxes,z),[bin,boxes,z]);
  return <div className="space-section">
    <div className="space-plan">
      <svg viewBox={`0 0 ${bin.length} ${bin.width}`} role="img" aria-label={'高度 '+z+' 毫米的水平剖面，空闲面积占 '+rate(free,total)}>
        <rect className="space-empty" width={bin.length} height={bin.width}/>
        {pieces.map(({ring,item},i)=><polygon key={i} points={ring.map(([x,y])=>[x,bin.width-y]).join(' ')}
          vectorEffect="non-scaling-stroke"><title>{labels[item]} · {item+1} 号货物</title></polygon>)}
        <rect width={bin.length} height={bin.width} fill="none" stroke="currentColor" vectorEffect="non-scaling-stroke" strokeWidth="2"/>
      </svg>
    </div>
    <div className="space-caption"><span>↑ Y　{bin.width} mm　　→ X　{bin.length} mm</span>
      <b>截面空闲 {free.toLocaleString('zh-CN',{maximumFractionDigits:2})} mm² · {rate(free,total)}</b></div>
  </div>;
}

const views=[['立体',cadOrbit.yaw,cadOrbit.pitch],['俯视',0,Math.PI/2],['正视',0,0],['侧视',Math.PI/2,0]] as const;
export function SpaceDialog({layout,index,onClose}:{layout:Layout;index:number;onClose:()=>void}){
  const {input,plan,labels}=layout,{bin}=input;
  const [box,setBox]=useState(index);
  const [slice,setSlice]=useState(false);
  const [angle,setAngle]=useState({...cadOrbit,pitch:.4});
  const [z,setZ]=useState(Math.floor(bin.height/2));
  const [chosen,setChosen]=useState(-1);
  const all=plan.bins[box];
  const [step,setStep]=useState(all.length);
  const boxes=useMemo(()=>step===all.length?all:all.slice(0,step),[step,all]);
  const cells=useMemo(()=>vacantCells(bin,boxes),[bin,boxes]);
  const stats=useMemo(()=>remaining(input,boxes),[input,boxes]);
  const selected=cells[chosen];
  const options=useMemo(()=>({axes:true,grid:true,markers:false,upright:[],vacancy:{chosen,cells}}),[chosen,cells]);
  const progress=(n:number)=>{setStep(n);setChosen(-1);};
  const select=(n:number)=>{
    setChosen(n);
    if(cells[n])setZ(Math.floor(cells[n].z+cells[n].height/2));
  };
  const unit=bin.height-1;
  function height(n:number){setZ(Math.max(0,Math.min(unit,Math.trunc(n)||0)));}
  return <Modal kind="vacancy" title="剩余空间分析" onClose={onClose}>
    <div className="space-heading">
      <label><CadIcon name="container" size={20}/>
        <select aria-label="分析箱号" value={box} onChange={e=>{
          const i=+e.target.value;
          setBox(i);progress(plan.bins[i].length);setAngle({...cadOrbit,pitch:.4});
        }}>{plan.bins.map((_,i)=><option value={i} key={i}>第 {i+1} 箱 / 共 {plan.bins.length} 箱</option>)}</select>
      </label>
      <div><span>剩余容积</span><strong>{m3(stats.space)} m³</strong></div>
      <div><span>空闲占比</span><strong>{rate(stats.space,volume(bin))}</strong></div>
      <div><span>剩余载重</span><strong>{Number.isFinite(stats.mass)?kg(stats.mass)+' kg':'不限'}</strong></div>
    </div>
    <div className="space-board">
      <div className="space-view">
        <div className="load-strip">
          <div className="load-segments" role="group" aria-label="空间分析方式">
            <button aria-pressed={!slice} onClick={()=>setSlice(false)}>立体空位</button>
            <button aria-pressed={slice} onClick={()=>setSlice(true)}>水平剖面</button>
          </div>
          {!slice&&<div className="load-segments" role="group" aria-label="空位观察方向">
            {views.map(([name,yaw,pitch],i)=><button key={name} aria-pressed={angle.yaw===yaw&&angle.pitch===(i===0?.4:pitch)}
              onClick={()=>setAngle({...cadOrbit,yaw,pitch:i===0?.4:pitch})}>{name}</button>)}
            <button aria-label="缩小空位图" onClick={()=>setAngle(changeZoom(angle,.8))}>−</button>
            <button aria-label="放大空位图" onClick={()=>setAngle(changeZoom(angle,1.25))}>＋</button>
          </div>}
        </div>
        <div className="space-scene">
          {slice?<Slice {...{bin,boxes,z,labels}}/>:
            <Scene boxes={boxes} input={input} active labels={labels}
              cad={{view:angle,setView:setAngle,dims:true,options,onCell:select}}/>}
        </div>
        <div className="space-legend"><span>空余空间</span><span>已装货物</span>
          <small>{slice?'水平剖面按货物真实轮廓绘制':'拖动旋转 · 滚轮缩放 · 点击空位查看尺寸'}</small>
        </div>
        {slice&&<div className="space-slider">
          <span>剖面高度 Z</span>
          <input type="range" aria-label="剖面高度" value={z} min={0} max={unit} onChange={e=>height(+e.target.value)}/>
          <label><input aria-label="剖面高度数值" type="number" min={0} max={unit} value={z} onChange={e=>height(+e.target.value)}/> mm</label>
        </div>}
        <div className="space-slider">
          <span>装载步骤</span>
          <input type="range" aria-label="分析装载步骤" min={0} max={all.length} value={step} onChange={e=>progress(+e.target.value)}/>
          <b>{step} / {all.length} 件</b>
          <button onClick={()=>progress(all.length)}>最终方案</button>
        </div>
      </div>
      <div className="space-list">
        <div className="load-strip"><strong>矩形空位 · {cells.length} 处</strong>
          <button onClick={()=>{select(-1);setSlice(false);}} aria-pressed={!selected&&!slice}>全部显示</button>
        </div>
        <div className="space-rows" role="group" aria-label="空位尺寸列表">
          {cells.map((c,i)=><button key={i} aria-pressed={chosen===i} onClick={()=>select(i===chosen?-1:i)}>
            <span>{String(i+1).padStart(2,'0')}</span>
            <span>{sizeText(c)} mm<small>{m3(volume(c))} m³　·　Z {c.z} mm</small></span>
          </button>)}
          {!cells.length&&<p>{stats.space>0?'剩余空间位于轮廓间隙中，可切换水平剖面查看。':'该步骤已无剩余空间。'}</p>}
        </div>
        <div className="space-origin">
          {selected?<><strong>{chosen+1} 号空位 · {m3(volume(selected))} m³</strong>
            <span>{sizeText(selected)} mm</span>
            <span>起点　X {selected.x}　Y {selected.y}　Z {selected.z} mm</span>
            <button onClick={()=>{select(chosen);setSlice(true);}}>查看此处剖面</button></>:
            <span>按体积从大到小排列。选择空位可查看左前下角坐标。</span>}
        </div>
      </div>
    </div>
    <p className="muted">剩余容积按实际轮廓计算。立体图仅标出货物外接框以外的矩形空位，未计入凹口。空位能否装入货物还需检查朝向、支撑和载重。</p>
    <div className="modal-actions"><small>箱内尺寸　{sizeText(bin)} mm</small><button onClick={onClose}>关闭</button></div>
  </Modal>;
}
