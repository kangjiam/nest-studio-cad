import {useEffect, type KeyboardEvent} from 'react';
import {STUDIO_NAME} from '../labels';
import './StudioModes.css';

const modes=['1d','2d','3d'] as const;
export type StudioMode=typeof modes[number];
const names={ '1d':'一维下料', '2d':'二维排样', '3d':'三维装载' };
const icons={
  '1d': <path d="M2 7h16v6H2zM6 7v6m7-6v6M2 4v1m16-1v1M2 15v1m16-1v1"/>,
  '2d': <path d="M2.5 2.5h6v9h-6zM11.5 2.5h6v4h-6zM2.5 14.5h6v3h-6zM11.5 9.5h6v8h-6z"/>,
  '3d': <path d="m10 1.7 7.5 4.1v8.4L10 18.3l-7.5-4.1V5.8L10 1.7ZM2.5 5.8 10 10l7.5-4.2M10 10v8.3"/>,
};

export function ModeSwitch({mode,onChange,disabled}:{
  mode:StudioMode; onChange:(mode:StudioMode)=>void; disabled:boolean;
}) {
  useEffect(()=>{
    document.title=STUDIO_NAME+' | '+(mode==='2d'?'二维不规则排样':names[mode]);
  },[mode]);

  function navigate(event:KeyboardEvent<HTMLButtonElement>,index:number) {
    if(disabled||event.altKey||event.ctrlKey||event.metaKey)return;
    let next:number;
    switch(event.key){
      // Keep native button activation without completing a polygon in the editor.
      case 'Enter': event.stopPropagation(); return;
      case 'ArrowLeft': next=(index+modes.length-1)%modes.length; break;
      case 'ArrowRight': next=(index+1)%modes.length; break;
      case 'Home': next=0; break;
      case 'End': next=modes.length-1; break;
      default: return;
    }
    event.stopPropagation();
    event.preventDefault();
    document.getElementById('mode-'+modes[next])?.focus();
    onChange(modes[next]);
  }

  return <div className="mode-switch" role="group" aria-label="工作模式">
    {modes.map((key,index)=><button type="button" id={'mode-'+key} key={key}
      aria-pressed={mode===key} disabled={disabled} onClick={()=>onChange(key)}
      onKeyDown={event=>navigate(event,index)}>
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor"
        strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[key]}</svg>
      {names[key]}
    </button>)}
  </div>;
}
