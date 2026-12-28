import {useEffect,useLayoutEffect,useMemo,useRef,useState,type PointerEvent as ReactPointer} from 'react';
import {paint,paintMovement,projection,type Camera} from './render';
import {changeZoom} from './Scene';
import {movement,type Point3} from './manualPlan';
import {snapMove,type Preview} from './snap';
import type {LoadInput,LoadPlan,Placement} from './solver';

export type Focus={index:number;p:Placement};
export const home:Camera={yaw:-.48,pitch:.48,zoom:1,dx:0,dy:0};
type Motion=ReturnType<typeof movement>;
type Grip={pointer:number;cx:number;cy:number;view:Camera;source:Element};
type Drag=Grip&({type:'pan'|'orbit'}|{type:'part';focus:Focus;motion:Motion;external:boolean;fromShelf:boolean});
type Props={input:LoadInput;plan:LoadPlan;box:number;load:Placement[];
  selected?:Focus;staged?:Preview;snap:boolean;settle:boolean;busy:boolean;
  choose:(focus?:Focus)=>void;message:(text:string)=>void;drop:(p:Placement,index:number)=>void;
  invalid:(p:Placement,why:string)=>void};

export function useMoveStage({input,plan,box,load,selected,staged,snap,settle,busy,choose,message,drop,invalid}:Props){
  const canvas=useRef<HTMLCanvasElement>(null);
  const [view,setView]=useState(home),[preview,setPreview]=useState<Preview>();
  const hits=useRef<ReturnType<typeof paint>>([]);
  const grip=useRef<Drag|undefined>(undefined);
  const [moving,setMoving]=useState(false);
  const active=preview??staged;
  const index=selected?.index??-1;
  const hide=!!active&&index>=0;
  const shown=useMemo(()=>hide?load.filter((_,i)=>i!==index):load,[load,hide,index]);
  const id=(i:number)=>hide&&i>=index?i+1:i;
  const upright=useMemo(()=>input.items.map(s=>s.rotation==='manual'?s.manualTurn!<4:s.rotation!=='free'),[input]);
  function cancel(){
    const d=grip.current;
    grip.current=undefined;
    if(d?.source.hasPointerCapture(d.pointer))d.source.releasePointerCapture(d.pointer);
    setPreview(undefined);setMoving(false);
  }
  useEffect(()=>{cancel();},[box,plan,busy]);
  const background=useRef<HTMLCanvasElement|undefined>(undefined);
  const latest=useRef<Preview|undefined>(undefined);
  const redraw=useRef<(()=>void)|undefined>(undefined);
  const overlay=!!active;
  useLayoutEffect(()=>{latest.current=active;},[active]);
  useLayoutEffect(()=>{
    const el=canvas.current!;
    const theme=matchMedia('(prefers-color-scheme: dark)');
    let width=0,height=0;
    const draw=()=>{
      width=el.clientWidth;height=el.clientHeight;
      if(!width||!height)return;
      const mode=document.documentElement.dataset.theme;
      const dark=mode==='dark'||mode==='system'&&theme.matches;
      hits.current=paint(el,input.bin,shown,shown.length,view,hide?-1:index,dark,true,
        {axes:true,grid:true,markers:true,upright});
      if(!overlay){redraw.current=undefined;return;}
      const base=background.current??(background.current=document.createElement('canvas'));
      base.width=el.width;base.height=el.height;
      base.getContext('2d')!.drawImage(el,0,0);
      redraw.current=()=>{
        const current=latest.current;
        if(!current)return;
        const ctx=el.getContext('2d')!;
        ctx.save();ctx.resetTransform();ctx.clearRect(0,0,el.width,el.height);
        ctx.drawImage(base,0,0);ctx.restore();
        const other=current.issue?.index;
        paintMovement(el,input.bin,shown,hits.current,view,current.p,!!current.issue,
          other===undefined?undefined:load[other]);
      };
      redraw.current();
    };
    draw();
    const observer=new ResizeObserver(()=>{
      if(el.clientWidth!==width||el.clientHeight!==height)draw();
    });
    observer.observe(el);
    return ()=>{observer.disconnect();redraw.current=undefined;};
  },[input,load,shown,view,hide,index,upright,overlay]);
  useLayoutEffect(()=>{redraw.current?.();},[active]);
  useEffect(()=>{
    const el=canvas.current!;
    const wheel=(e:WheelEvent)=>{
      e.preventDefault();
      if(!grip.current)setView(old=>changeZoom(old,Math.exp(Math.max(-.35,Math.min(.35,-e.deltaY*.0015)))));
    };
    el.addEventListener('wheel',wheel,{passive:false});
    return ()=>el.removeEventListener('wheel',wheel);
  },[]);

  function hit(cx:number,cy:number){
    const el=canvas.current!,rect=el.getBoundingClientRect(),ctx=el.getContext('2d')!;
    const x=(cx-rect.left)*el.width/rect.width,y=(cy-rect.top)*el.height/rect.height;
    for(let i=hits.current.length-1;i>=0;i--){
      const h=hits.current[i];
      if(ctx.isPointInPath(h.path,x,y))return id(h.index);
    }
    return -1;
  }
  function begin(e:ReactPointer,fromShelf?:Placement){
    if(busy||grip.current||!e.isPrimary)return;
    const source=e.currentTarget;
    const start={pointer:e.pointerId,cx:e.clientX,cy:e.clientY,view,source};
    let d:Drag;
    if(e.button!==0||e.shiftKey)d={...start,type:e.shiftKey||e.button===1?'pan':'orbit'};
    else{
      const placing=fromShelf||selected?.index===-1;
      const i=placing?-1:hit(e.clientX,e.clientY);
      const p=fromShelf??(placing?selected?.p:load[i]);
      if(!p)d={...start,type:'orbit'};
      else{
        const focus={index:i,p};
        if(p.locked){choose(focus);message('位置已锁定。先解锁才能移动该件。');return;}
        choose(focus);
        d={...start,type:'part',focus,motion:movement(input,plan,box,i),external:!!placing,fromShelf:!!fromShelf};
      }
    }
    if(d.type==='part')e.preventDefault();
    grip.current=d;
    source.setPointerCapture(e.pointerId);
    if(!fromShelf)canvas.current?.focus({preventScroll:true});
    if(d.type==='part'&&d.external&&!d.fromShelf)move(e);
  }
  function locate(e:ReactPointer,d:Drag&{type:'part'}):Preview|undefined{
    const el=canvas.current!,r=el.getBoundingClientRect(),p=d.focus.p;
    const x=e.clientX-r.left,y=e.clientY-r.top;
    if(x<0||y<0||x>r.width||y>r.height)return;
    const g=projection(input.bin,d.view,el.clientWidth,el.clientHeight);
    const [ox,oy]=d.external?g.project(p.x+p.length/2,p.y+p.width/2,p.z+(g.axes[1]==='z'?p.height/2:0)):
      [d.cx-r.left,d.cy-r.top];
    const delta=g.translate((x-ox)*el.clientWidth/r.width,(y-oy)*el.clientHeight/r.height);
    const raw={...p,x:p.x+delta.x,y:p.y+delta.y,z:p.z+delta.z};
    // Allow a pending piece to slide flush against the box sides when
    // its centre is still inside the container.
    if(d.external&&snap&&!e.altKey){
      const dim={x:'length',y:'width',z:'height'} as const;
      for(const a of g.axes){
        const side=dim[a],centre=raw[a]+p[side]/2;
        if(centre>=0&&centre<=input.bin[side])
          raw[a]=Math.max(0,Math.min(input.bin[side]-p[side],raw[a]));
      }
    }
    return snapMove(input.bin,d.motion,raw,g.axes,g.scale,snap&&!e.altKey,settle);
  }
  function move(e:ReactPointer){
    const d=grip.current;
    if(!d||d.pointer!==e.pointerId)return;
    const x=e.clientX-d.cx,y=e.clientY-d.cy;
    if(d.type==='part'){
      if(!d.external&&Math.hypot(x,y)<3&&!moving)return;
      const next=locate(e,d);
      setPreview(next);setMoving(!!next);
    }else if(Math.hypot(x,y)>=3){
      const a=d.view;
      setView(d.type==='pan'?{...a,dx:a.dx+x,dy:a.dy+y}:
        {...a,yaw:a.yaw+x*.009,pitch:Math.max(0,Math.min(Math.PI/2,a.pitch-y*.009))});
    }
  }
  function end(e:ReactPointer){
    const d=grip.current;
    if(!d||d.pointer!==e.pointerId)return;
    cancel();
    const click=Math.hypot(e.clientX-d.cx,e.clientY-d.cy)<3;
    if(d.type!=='part'){
      if(click&&e.button===0&&!e.shiftKey)choose();
      return;
    }
    if(click&&(!d.external||d.fromShelf))return;
    const next=locate(e,d);
    if(!next){message('已取消拖动，货物位置未改变。');return;}
    if(next.issue){
      if(d.external)invalid(next.p,next.issue.message);
      else message(next.issue.message+' 已恢复原位。');
      return;
    }
    drop(next.p,d.focus.index);
  }
  const events={
    onPointerMove:move,onPointerUp:end,onPointerCancel:cancel,
    onLostPointerCapture:(e:ReactPointer)=>{if(grip.current?.pointer===e.pointerId)cancel();},
  };
  function keyDelta(dx:number,dy:number):Partial<Point3>{
    const g=projection(input.bin,view,1,1);
    return g.axes[1]==='y'?{x:dx,y:dy}:g.axes[0]==='x'?{x:dx,z:dy}:{y:dx,z:dy};
  }
  return {canvas,view,setView,begin,events,active,cancel,moving,keyDelta};
}
