import {useId,useLayoutEffect,useRef,useState} from 'react';
import {CadIcon} from './Cad';
import {cadVersions,type CadVersion} from './dwgVersions';
import './preview.css';

type Props={
  format:'dxf'|'dwg';
  onCancel:()=>void;
  onConfirm:(year:CadVersion)=>void;
  busy?:boolean;
  error?:string;
};

export function CadVersionDialog({format,onCancel,onConfirm,busy=false,error}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const name=format.toUpperCase();
  const title='选择 '+name+' 版本';
  const [year,setYear]=useState<CadVersion>(format==='dwg'?'2013':'2007');
  const version=cadVersions.find(item=>item.year===year);
  const field=useId();
  useLayoutEffect(()=>{
    const d=dialog.current!;
    d.showModal();
    d.querySelector('select')?.focus({preventScroll:true});
    return ()=>d.close();
  },[]);
  return <dialog className="ns-dwg-dialog" ref={dialog} aria-label={title}
    onKeyDown={e=>e.stopPropagation()}
    onCancel={e=>{e.preventDefault();e.stopPropagation();onCancel();}}>
    <form onSubmit={e=>{e.preventDefault();e.stopPropagation();if(!busy&&version)onConfirm(version.year);}}>
      <div className="ns-preview-title">
        <CadIcon name={format==='dwg'?'draw':'sheet'} size={20}/><h2>{title}</h2>
        <button type="button" aria-label="关闭版本选择" title="关闭（Esc）" onClick={onCancel}><CadIcon name="close" size={18}/></button>
      </div>
      <div className="ns-dwg-fields">
        <label htmlFor={field}>CAD 版本</label>
        <select id={field} disabled={busy} aria-label="CAD 版本" value={year} onChange={e=>setYear(e.currentTarget.value as CadVersion)}>
          {cadVersions.map(item=><option key={item.year} value={item.year}>{item.label}</option>)}
        </select>
        <span>{name} 格式代码</span><strong aria-live="polite">{version?.code}</strong>
      </div>
      {error&&<div className="ns-preview-error" role="alert">{error}</div>}
      <div className="ns-dwg-actions">
        <button type="button" onClick={onCancel}>取消</button>
        <button type="submit" className="ns-preview-print" disabled={busy||!version} aria-busy={busy}>{busy?'正在导出…':'确认导出'}</button>
      </div>
    </form>
  </dialog>;
}
