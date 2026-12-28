import {useMemo,useRef,useState} from 'react';
import {axesText,quarterTurn,type Axis} from './orientation';
import {oversize,prismFrame} from './prism';
import {poseArt} from './poseArt';
import {cadOrbit} from './render';
import {sizeText,type BinFields} from './model';
import type {CargoRow} from './csv';
import type {Size} from './solver';
import './manual.css';

function source(row:CargoRow):Size|undefined {
  const {length,width,height,footprint}=row;
  if(!footprint||![length,width,height].every(value=>/^\d+$/.test(value)&&+value>0&&+value<=100000))return;
  return {length:+length,width:+width,height:+height,footprint};
}
function sizeWarning(size:Size,bin:BinFields){
  if(![bin.length,bin.width,bin.height].every(v=>+v>0))return '';
  const dimensions=oversize(size,{length:+bin.length,width:+bin.width,height:+bin.height});
  return dimensions?'当前朝向超出容器内'+dimensions+'，无法装入':'';
}

function TurnButtons({turn,onTurn}:{turn?:number;onTurn:(turn:number)=>void}){
  return <div className="pose-steps" role="group" aria-label="手动旋转">
    {(['X','Y','Z'] as Axis[]).map(axis=><button key={axis} type="button" data-axis={axis}
      aria-label={'绕 '+axis+' 轴旋转 90°'} title={'绕容器 '+axis+' 轴正向旋转 90°'}
      onClick={()=>onTurn(quarterTurn(turn??0,axis))}><b>{axis}</b>90°</button>)}
    <button type="button" className="pose-reset" title="回到原始朝向，保持手动旋转" disabled={!turn}
      aria-label="复位货物方向" onClick={()=>onTurn(0)}>复位</button>
  </div>;
}

function PoseView({row,turn,compact=false,dimensions=true,desktop=false}:{
  row:CargoRow;turn:number;compact?:boolean;dimensions?:boolean;desktop?:boolean;
}){
  // Face the same corner as the completed plan. Changing camera heading
  // does not change the user's rotation axes.
  const home=desktop?cadOrbit.yaw*180/Math.PI:32;
  const [angle,setAngle]=useState(home);
  const drag=useRef<{x:number;angle:number}|undefined>(undefined);
  const svg=useMemo(()=>{
    const original=source(row);
    return original?poseArt(original,turn,{angle,dimensions,compact}):'';
  },[row,angle,turn,compact,dimensions]);
  if(!svg)return <div className="pose-empty">请先填写有效的货物尺寸。</div>;
  return <div className="pose-view" title="左右拖动查看货物，双击重置视角"
    onDoubleClick={()=>setAngle(home)}
    onPointerDown={e=>{
      if(e.button!==0)return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={x:e.clientX,angle};
    }}
    onPointerMove={e=>{
      if(drag.current&&e.currentTarget.hasPointerCapture(e.pointerId))
        setAngle(drag.current.angle+(e.clientX-drag.current.x)*.42);
    }}
    onLostPointerCapture={()=>{drag.current=undefined;}}
    dangerouslySetInnerHTML={{__html:svg}}/>;
}

// The desktop preview occupies the empty scene. Phones and the ribbon
// dialog keep it next to the buttons so it stays visible during editing.
export function ManualRotation({row,onTurn,bin,mini=false,batch=false}:{row:CargoRow;onTurn:(turn:number)=>void;bin:BinFields;mini?:boolean;batch?:boolean}){
  const turn=row.manualTurn;
  const original=source(row);
  const frame=original&&turn!==undefined?prismFrame(original,turn):undefined;
  const warning=frame&&sizeWarning(frame,bin);
  return <div className="pose-tools">
    <div className="pose-heading"><strong>手动旋转</strong><span>{batch?'每次 +90°':turn===undefined?'点击即锁定':'方向已锁定'}</span></div>
    {mini&&turn!==undefined&&<PoseView row={row} turn={turn} compact/>}
    <TurnButtons turn={turn} onTurn={onTurn}/>
    {turn!==undefined&&<div className="pose-state" aria-live="polite">
      <span>{axesText(turn)}</span>
      {frame&&<strong>{sizeText(frame)} mm</strong>}
      {warning&&<span className="pose-warning">{warning}</span>}
    </div>}
  </div>;
}

export function ManualScene({row,dimensions}:{row:CargoRow;dimensions:boolean}){
  const turn=row.manualTurn!,size=source(row);
  return <div className="pose-stage">
    <div className="pose-title"><span>装载方向预览</span><b>{row.name.trim()||'异形货物'}</b></div>
    <PoseView row={row} turn={turn} dimensions={dimensions} desktop/>
    <div className="pose-description">
      {size&&<strong>装载尺寸　{sizeText(prismFrame(size,turn))} mm</strong>}
      <span>左右拖动查看模型，双击重置视角。点击「开始装载」按此方向计算。</span>
    </div>
  </div>;
}

export function ManualBatch({rows,bin,onApply,all}:{
  rows:CargoRow[];bin:BinFields;onApply:(turn:number)=>void;all:boolean;
}){
  const initial=rows.every(r=>r.manualTurn===rows[0].manualTurn)?rows[0].manualTurn:undefined;
  const [turn,setTurn]=useState(initial??0);
  const sample=rows[0];
  return <div className="pose-batch">
    <div className="pose-batch-body">
      <PoseView row={sample} turn={turn} compact desktop/>
      <div>
        <ManualRotation row={{...sample,manualTurn:turn}} onTurn={setTurn} bin={bin} batch/>
        <small>{all?'统一设置 '+rows.length+' 种异形货物，长方体保持原设置。':'此行全部货物按指定方向装载。'}
        {rows.length>1&&'预览以「'+(sample.name||'第一种异形货物')+'」为例。'}</small>
        <button type="button" className="primary pose-apply" onClick={()=>onApply(turn)}>应用指定方向</button>
      </div>
    </div>
  </div>;
}
