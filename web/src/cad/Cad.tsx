import {useLayoutEffect, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode} from 'react';
import {cadDefs, cadIcons} from './icons';
import {ModeSwitch, type StudioMode} from '../components/StudioModes';

// Use the window width. A portrait print query must not unmount the active report.
function subscribe(fn:()=>void) {
  window.addEventListener('resize',fn);
  return ()=>window.removeEventListener('resize',fn);
}
export function useCadDesktop() {
  return useSyncExternalStore(subscribe,()=>window.innerWidth>=1000,()=>false);
}

export function useCadActions(active:boolean, actions:Record<string,()=>void>) {
  useLayoutEffect(()=>{
    if(!active)return;
    const act=(event:Event)=>actions[(event as CustomEvent<string>).detail]?.();
    window.addEventListener('cad-action',act);
    return ()=>window.removeEventListener('cad-action',act);
  },[active,actions]);
}
export function cadAction(name:string) {
  window.dispatchEvent(new CustomEvent('cad-action',{detail:name}));
}
export function CadIcon({name,size=18}:{name:string,size?:number}) {
  return <svg className="cad-icon" width={size} height={size} viewBox="0 0 32 32" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"
    dangerouslySetInnerHTML={{__html:cadIcons[name]??cadIcons.sheet}}/>;
}
export function CadButton({icon,small,drop,className='',children,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{icon:string,small?:boolean,drop?:boolean}) {
  return <button type="button" className={'cad-btn '+(small?'cad-small ':'')+className} {...props}><CadIcon name={icon} size={small?18:32}/><span>{children}{drop&&<i className="cad-arrow" aria-hidden="true"/>}</span></button>;
}
export function CadGroup({title,children,className='',headingId}:{title:string,children:ReactNode,className?:string,headingId?:string}) {
  return <div role="group" aria-label={title} className={'cad-group '+className}><div className="cad-commands">{children}</div>
    {headingId?<h1 id={headingId} className="cad-group-label">{title}</h1>:<div className="cad-group-label">{title}</div>}
  </div>;
}
export function CadTitle({children,action}:{children:ReactNode,action?:ReactNode}) {
  return <div className="cad-title"><h2>{children}</h2>{action}</div>;
}
export function CadHeader({mode,onChange,disabled,undoDisabled,redoDisabled,saveDisabled}:{mode:StudioMode,onChange:(m:StudioMode)=>void,disabled:boolean,undoDisabled:boolean,redoDisabled:boolean,saveDisabled:boolean}) {
  const [job,setJob]=useState('');
  const [full,setFull]=useState(!!document.fullscreenElement);
  useLayoutEffect(()=>{
    const title=(e:Event)=>setJob((e as CustomEvent<string>).detail);
    const resize=()=>setFull(!!document.fullscreenElement);
    window.addEventListener('cad-job-title',title);
    document.addEventListener('fullscreenchange',resize);
    return ()=>{window.removeEventListener('cad-job-title',title);document.removeEventListener('fullscreenchange',resize);};
  },[]);
  const sheet=mode==='2d';
  const names=mode==='3d'?['货物','箱体']:mode==='1d'?['零件','原料']:['零件','材料'];
  return <>
    <span aria-hidden="true" className="cad-defs" dangerouslySetInnerHTML={{__html:cadDefs}}/>
    <div className="cad-quick">
      <a className="cad-brand" href={import.meta.env.BASE_URL} aria-label="Nest Studio"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><rect width="20" height="20" rx="1.5" fill="white"/><path d="M3 16V4h3l8 8V4h3v12h-3L6 8v8Z" fill="#21549a"/><path d="M8 4h4v4zM8 12v4h4z" fill="#269d91"/></svg>Nest Studio</a>
      <i/>
      {([['new','新建'],['open','打开'],['save','保存副本'],['print','打印报表'],['undo','撤销'],['redo','重做']] as const).map(([id,label])=>
        <button type="button" title={label} aria-label={label} key={id} disabled={sheet&&(id==='save'?saveDisabled:id==='undo'?undoDisabled:id==='redo'?redoDisabled:disabled)} onClick={()=>cadAction(id)}><CadIcon name={id} size={18}/></button>)}
    </div>
    {!sheet&&<div className="cad-job">{job}　–　Nest Studio</div>}
    <div className="cad-menu">
      <button onClick={()=>cadAction('file')}>文件</button>
      <ModeSwitch mode={mode} onChange={onChange} disabled={disabled}/>
      {['items','material','view','output','help'].map((id,i)=><button key={id} onClick={()=>cadAction(id)}>{[...names,'视图','输出','帮助'][i]}</button>)}
    </div>
    {document.fullscreenEnabled&&<button className="cad-full" title={full?'退出全屏':'进入全屏'} aria-label={full?'退出全屏':'进入全屏'} onClick={()=>{void (full?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>{});}}><svg width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d={full?'M1 6h5V1m6 0v5h5m0 6h-5v5m-6 0v-5H1':'M2 7V2h5m4 0h5v5m0 4v5h-5m-4 0H2v-5'}/></svg></button>}
  </>;
}
