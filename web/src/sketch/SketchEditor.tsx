import {useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {Part} from '../model';
import type {CargoRow} from '../loading/csv';
import {errorText} from '../labels';
import {sketchCargo,sketchPart} from './sketchModel';
import './sketch-modal.css';

type Options={onClose:()=>void}&(
  {mode:'2d';onAdd:(part:Part)=>Promise<void>}|
  {mode:'3d';onAdd:(row:CargoRow)=>Promise<void>}
);

// Isolate the drawing surface's styles and shortcuts from the three workspaces.
// Changing the project is deferred until the user commits a valid sketch.
export function SketchEditor(options:Options){
  const modal=useRef<HTMLDialogElement>(null);
  const host=useRef<HTMLDivElement>(null);
  const current=useRef(options);
  current.current=options;
  const [failure,setFailure]=useState('');
  useLayoutEffect(()=>{
    const el=modal.current!,container=host.current!;
    let pending=false,disposed=false,detach:(()=>void)|undefined;
    const close=()=>{if(!pending&&!disposed)current.current.onClose()};
    el.showModal();
    void import('./controller.js').then(({mountSketch})=>{
      if(disposed)return;
      const root=container.shadowRoot??container.attachShadow({mode:'open'});
      detach=mountSketch(root,options.mode==='3d',async sketch=>{
        if(pending||disposed)return;
        const props=current.current;
        pending=true;
        try{
          if(props.mode==='2d')await props.onAdd(sketchPart(sketch));
          else await props.onAdd(sketchCargo(sketch));
        }catch(error){throw new Error(errorText(error))}
        finally{pending=false}
        close();
      },close);
    }).catch(error=>{if(!disposed)setFailure(errorText(error))});
    const cancel=(event:Event)=>{event.preventDefault();close()};
    el.addEventListener('cancel',cancel);
    return ()=>{disposed=true;detach?.();el.removeEventListener('cancel',cancel);el.close()};
  },[options.mode]);
  return createPortal(<dialog ref={modal} className="nest-sketch" aria-label={options.mode==='2d'?'绘制零件':'绘制货物'}>
    {failure&&<div role="alert">{failure} <button onClick={options.onClose}>关闭</button></div>}
    <div ref={host}/>
  </dialog>,document.body);
}
