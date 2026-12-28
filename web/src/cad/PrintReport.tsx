import {useEffect,useState,type ReactNode} from 'react';
import {createPortal,flushSync} from 'react-dom';
import PrintPreview from './PrintPreview';
import type {ExcelSource} from './reportExcel';

type Metric=[string, ReactNode];
type Props={
  title:string; project?:string; meta:ReactNode; metrics:Metric[]; children:ReactNode;
  view:ReportView; excel:ExcelSource;
};

export type ReportView={printing:boolean;close?:()=>void};

// The mode owns the preview so changing between narrow and desktop layouts
// doesn't dismiss it. Retain the original browser print shortcut in 1D/3D.
export function useReport(active:boolean,direct=true){
  const [open,setOpen]=useState(false);
  const [printing,setPrinting]=useState(false);
  useEffect(()=>{
    if(!active){setOpen(false);setPrinting(false);return;}
    if(!direct&&!open)return;
    const before=()=>flushSync(()=>setPrinting(true)),after=()=>setPrinting(false);
    window.addEventListener('beforeprint',before);
    window.addEventListener('afterprint',after);
    return ()=>{
      window.removeEventListener('beforeprint',before);
      window.removeEventListener('afterprint',after);
    };
  },[active,direct,open]);
  const view:ReportView|undefined=active&&(open||printing)
    ?{printing,close:open?()=>setOpen(false):undefined}:undefined;
  return {view,open:()=>setOpen(true)};
}

export function PrintReport({title,project,meta,metrics,children,view,excel}:Props){
  const paper=<article className="ns-report">
    <header className="ns-report-head">
      <div className="ns-title">
        <span className="ns-brand">
          <svg viewBox="0 0 26 26" width="26" height="26" aria-hidden="true">
            <rect x="1" y="1" width="24" height="24" fill="#22518e"/>
            <path d="M6 20V6h3l11 14V6M6 6l11 14" stroke="white" strokeWidth="2.3" fill="none"/>
          </svg>
          Nest Studio
        </span>
        <h2>{title}</h2>
        {project&&<span className="ns-project">{project}</span>}
      </div>
      <div className="ns-meta">{meta}</div>
      <dl className="ns-readings">{metrics.map(([key,value])=>
        <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
      </dl>
    </header>
    {children}
  </article>;
  // Leave the preview mounted while printing so that zoom and page survive
  // cancellation. The separate, unscaled print flow uses the same report.
  return <>
    {view.close&&createPortal(<PrintPreview title={title} project={project} excel={excel} onClose={view.close}>{paper}</PrintPreview>,document.body)}
    {view.printing&&createPortal(<div className="ns-print-root">{paper}</div>,document.body)}
  </>;
}
