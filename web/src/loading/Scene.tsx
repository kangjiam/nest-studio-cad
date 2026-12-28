import {useEffect,useLayoutEffect,useRef,useState,type Dispatch,type SetStateAction} from 'react';
import {Icon,color} from '../linear/Icon';
import type {LoadInput,Placement} from './solver';
import {kg,sizeText} from './model';
import {cadOrbit,cargoColor,orbit,paint,type Camera,type CadOptions} from './render';

const presets=[
  ['立体',orbit.yaw,orbit.pitch],['俯视',0,Math.PI/2],['正视',0,0],['侧视',Math.PI/2,0],
] as const;
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max));
export const changeZoom=(view:Camera,factor:number)=>({...view,zoom:clamp(view.zoom*factor,.35,5)});
type DesktopScene={
  view:Camera;setView:Dispatch<SetStateAction<Camera>>;dims:boolean;options:CadOptions;
  onPick?:(box:Placement|undefined)=>void;onCell?:(index:number)=>void;toggleLock?:(i:number)=>void;edit?:(i:number)=>void;
};

export function Scene({boxes,labels,input,active,cad}:{boxes:Placement[];labels:string[];input:LoadInput;active:boolean;cad?:DesktopScene}){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [local,setLocal]=useState(orbit);
  const view=cad?.view??local,setView=cad?.setView??setLocal,home=cad?cadOrbit:orbit;
  const [step,setStep]=useState(boxes.length);
  const [playing,setPlaying]=useState(false);
  const [selected,setSelected]=useState(-1);
  const [localDims,setDims]=useState(true),dims=cad?.dims??localDims;
  const hits=useRef<ReturnType<typeof paint>>([]);
  const drag=useRef<{x:number;y:number;start:Camera;pan:boolean;pointer:number}|undefined>(undefined);
  useLayoutEffect(()=>{
    setSelected(-1);setStep(boxes.length);setPlaying(false);setLocal(orbit);
  },[boxes]);
  const pick=cad?.onPick,vacancy=cad?.options.vacancy;
  useEffect(()=>{pick?.(boxes[selected]);},[selected,boxes,pick]);
  useLayoutEffect(()=>{
    if(!active)return;
    const el=canvas.current!,media=window.matchMedia('(prefers-color-scheme: dark)');
    const draw=()=>{
      const theme=document.documentElement.dataset.theme;
      hits.current=paint(el,input.bin,boxes,step,view,selected,theme==='dark'||theme==='system'&&media.matches,dims,cad?.options);
    };
    draw();
    const resize=new ResizeObserver(draw);resize.observe(el);
    const observer=new MutationObserver(draw);
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    media.addEventListener('change',draw);
    return ()=>{resize.disconnect();observer.disconnect();media.removeEventListener('change',draw);};
  },[active,boxes,dims,input,step,view,selected,cad?.options]);
  useEffect(()=>{
    const el=canvas.current!;
    const zoom=(e:WheelEvent)=>{
      e.preventDefault();
      setView(old=>changeZoom(old,Math.exp(clamp(-e.deltaY*.0015,-.35,.35))));
    };
    el.addEventListener('wheel',zoom,{passive:false});
    return ()=>el.removeEventListener('wheel',zoom);
  },[]);
  useEffect(()=>{
    if(!active||step>=boxes.length){setPlaying(false);return;}
    if(!playing)return;
    const timer=window.setTimeout(()=>setStep(step+1),Math.max(75,Math.min(600,10000/boxes.length)));
    return ()=>clearTimeout(timer);
  },[active,step,playing,boxes.length]);
  function seek(n:number){
    setPlaying(false);setStep(n);setSelected(n-1);
  }
  function hit(x:number,y:number){
    const el=canvas.current!,rect=el.getBoundingClientRect(),ctx=el.getContext('2d')!;
    const px=(x-rect.left)*el.width/rect.width,py=(y-rect.top)*el.height/rect.height;
    for(let i=hits.current.length-1;i>=0;i--){
      const h=hits.current[i];
      if(ctx.isPointInPath(h.path,px,py))return h.index;
    }
    return -1;
  }
  const item=boxes[selected];
  return <div className="load-scene">
    {!cad&&<div className="load-views">
      <div role="group" aria-label="观察方向">
        {presets.map(([name,yaw,pitch])=><button key={name} aria-pressed={view.yaw===yaw&&view.pitch===pitch}
          onClick={()=>setView({...orbit,yaw,pitch})}>{name}</button>)}
      </div>
      <div>
        <button aria-label="尺寸标注" title="尺寸标注" aria-pressed={dims} onClick={()=>setDims(!dims)}><Icon name="ruler"/></button>
        <button aria-label="缩小视图" title="缩小" onClick={()=>setView(changeZoom(view,.8))}>−</button>
        <button aria-label="放大视图" title="放大" onClick={()=>setView(changeZoom(view,1.25))}>＋</button>
        <button aria-label="重置视图" title="重置视图" onClick={()=>{setView(orbit);setSelected(-1);}}>
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5"/></svg>
        </button>
      </div>
    </div>}
    <div className="load-stage">
      <canvas ref={canvas} role="img" tabIndex={0} aria-label={vacancy?'剩余空间立体图，点击空位查看尺寸，方向键旋转，双击重置。':'三维装载图，已显示 '+step+' 件。方向键旋转，双击重置。'}
        onContextMenu={e=>e.preventDefault()}
        onPointerDown={e=>{
          if(drag.current)return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current={x:e.clientX,y:e.clientY,start:view,pan:e.shiftKey||e.button!==0,pointer:e.pointerId};
        }}
        onPointerMove={e=>{
          const d=drag.current;
          if(!d||d.pointer!==e.pointerId)return;
          const x=e.clientX-d.x,y=e.clientY-d.y;
          if(Math.hypot(x,y)<3)return;
          const a=d.start;
          setView(d.pan?{...a,dx:a.dx+x,dy:a.dy+y}:
            {...a,yaw:a.yaw+x*.009,pitch:clamp(a.pitch-y*.009,0,Math.PI/2)});
        }}
        onPointerUp={e=>{
          const d=drag.current;
          if(!d||d.pointer!==e.pointerId)return;
          if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<3){
            const idx=hit(e.clientX,e.clientY);
            if(cad?.onCell)cad.onCell(idx===vacancy?.chosen?-1:idx);
            else {setSelected(selected===idx?-1:idx);setPlaying(false);}
          }
          drag.current=undefined;
        }}
        onLostPointerCapture={()=>{drag.current=undefined;}}
        onDoubleClick={()=>{setView(home);setSelected(-1);}}
        onKeyDown={e=>{
          if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','+','-','='].includes(e.key))return;
          e.preventDefault();
          if(e.key==='Home')setView(home);
          else if(e.key.length===1)setView(changeZoom(view,e.key==='-'?0.8:1.25));
          else setView({...view,yaw:view.yaw+(e.key==='ArrowRight'?0.15:e.key==='ArrowLeft'?-0.15:0),
            pitch:clamp(view.pitch+(e.key==='ArrowUp'?0.15:e.key==='ArrowDown'?-0.15:0),0,Math.PI/2)});
        }}/>
      {item&&<div className="load-inspect">
        <button className="lc-plain" aria-label="关闭货物信息" onClick={()=>setSelected(-1)}><Icon name="cross"/></button>
        <strong><i className="lc-dot" style={{background:cad?cargoColor(item.item):color(item.item)}}/>{selected+1}. {labels[item.item]}</strong>
        <p>{sizeText(item)} mm · {kg(input.items[item.item].weight)} kg</p>
        <p>X {item.x}　Y {item.y}　Z {item.z} mm</p>
        {cad?.toggleLock&&<div className="mv-shortcuts">
          <button onClick={()=>cad.toggleLock?.(selected)}>{item.locked?'解除锁定':'锁定位置'}</button>
          <button onClick={()=>cad.edit?.(selected)}>调整此件</button>
        </div>}
      </div>}
    </div>
    {!vacancy&&<div className="load-play">
      <button aria-label={playing?'暂停演示':'播放装载顺序'} title={playing?'暂停':'播放装载顺序'} onClick={()=>{
        if(!playing&&step===boxes.length)setStep(0);
        setSelected(-1);setPlaying(!playing);
      }}>{playing?'Ⅱ':<Icon name="play" size={13}/>}</button>
      <span>装载步骤</span>
      <button disabled={!step} aria-label="上一步" onClick={()=>seek(step-1)}>‹</button>
      <input type="range" aria-label="装载进度" value={step} min={0} max={boxes.length} step={1} onChange={e=>seek(Number(e.target.value))}/>
      <button disabled={step===boxes.length} aria-label="下一步" onClick={()=>seek(step+1)}>›</button>
      <b>{step} / {boxes.length}{cad?' 件':''}</b>
      <button onClick={()=>{setStep(boxes.length);setPlaying(false);setSelected(-1);}}>全部显示</button>
    </div>}
  </div>;
}
