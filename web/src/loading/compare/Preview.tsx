import {memo,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {paint,projection,type Camera} from '../render';
import {changeZoom} from '../Scene';
import type {LoadInput,Placement} from '../solver';
import {CadIcon} from '../../cad/Cad';

const home:Camera={yaw:-.48,pitch:.48,zoom:1,dx:0,dy:0};
const viewpoints=[['立体',home.yaw,home.pitch],['俯视',0,Math.PI/2],['正视',0,0],['侧视',Math.PI/2,0]] as const;

export const LoadPreview=memo(function LoadPreview({load,input,name,large=false}:{
  load:Placement[];input:LoadInput;name:string;large?:boolean;
}){
  const ref=useRef<HTMLCanvasElement>(null);
  const [view,setView]=useState(home);
  const drag=useRef<{id:number;x:number;y:number;view:Camera;pan:boolean}|undefined>(undefined);
  useLayoutEffect(()=>{
    const el=ref.current!,media=matchMedia('(prefers-color-scheme: dark)');
    const upright=input.items.map(c=>c.rotation==='manual'?c.manualTurn!<4:c.rotation!=='free');
    let w=0,h=0;
    const redraw=()=>{
      w=el.clientWidth;h=el.clientHeight;
      if(!w||!h)return;
      const mode=document.documentElement.dataset.theme;
      const dark=mode==='dark'||mode==='system'&&media.matches;
      const labels=large&&w>=450&&h>=285;
      let camera=view;
      if(!labels){
        // Fit to the same three-dimensional container on every card, even
        // on phones where dimension callouts would obscure the drawing.
        const {dims,basis,scale}=projection(input.bin,{...view,zoom:1},w,h);
        const extent=(j:number)=>basis.reduce((n,v,i)=>n+Math.abs(v[j])*dims[i],0);
        const zoom=Math.min(w*.88/extent(0),h*.87/extent(1))/scale;
        camera={...view,dy:view.dy+8,zoom:view.zoom*zoom};
      }
      paint(el,input.bin,load,load.length,camera,-1,dark,labels,{
        axes:labels||w>398&&h>208,grid:true,markers:w>300&&h>150,upright,
      });
    };
    const size=new ResizeObserver(()=>{if(el.clientWidth!==w||el.clientHeight!==h)redraw();});
    const style=new MutationObserver(redraw);
    redraw();size.observe(el);style.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    media.addEventListener('change',redraw);
    return ()=>{style.disconnect();size.disconnect();media.removeEventListener('change',redraw);};
  },[input,load,view,large]);
  useEffect(()=>{
    if(!large)return;
    const el=ref.current!;
    const wheel=(e:WheelEvent)=>{e.preventDefault();setView(v=>changeZoom(v,Math.exp(Math.max(-.35,Math.min(.35,-e.deltaY*.0014)))));};
    el.addEventListener('wheel',wheel,{passive:false});
    return ()=>el.removeEventListener('wheel',wheel);
  },[large]);

  return <>
    <canvas ref={ref} role="img" aria-label={name+' 装载效果图'} className="lc3-canvas"
      onPointerDown={large?e=>{
        if(!e.isPrimary)return;
        drag.current={x:e.clientX,y:e.clientY,view,pan:e.shiftKey||e.button===1,id:e.pointerId};
        e.currentTarget.setPointerCapture(e.pointerId);
      }:undefined}
      onPointerMove={large?e=>{
        const d=drag.current;if(!d||e.pointerId!==d.id)return;
        const x=e.clientX-d.x,y=e.clientY-d.y,a=d.view;
        setView(d.pan?{...a,dx:a.dx+x,dy:a.dy+y}:
          {...a,yaw:a.yaw+x*.009,pitch:Math.max(0,Math.min(Math.PI/2,a.pitch-y*.009))});
      }:undefined}
      onLostPointerCapture={()=>{drag.current=undefined;}}
      onDoubleClick={large?()=>setView(home):undefined}/>
    {large&&<div className="lc3-views">
      {viewpoints.map(([label,yaw,pitch])=><button key={label} aria-pressed={view.yaw===yaw&&view.pitch===pitch}
        onClick={()=>setView({...home,yaw,pitch})}>{label}</button>)}
      <button aria-label="缩小装载图" onClick={()=>setView(v=>changeZoom(v,.8))}>−</button>
      <button aria-label="放大装载图" onClick={()=>setView(v=>changeZoom(v,1.25))}>＋</button>
      <button aria-label="重置装载图" onClick={()=>setView(home)}><CadIcon name="fit" size={15}/></button>
    </div>}
  </>;
});
