import {useId,useLayoutEffect,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {CadIcon} from './Cad';
import type {CadVersion} from './dwgVersions';
import {CadVersionDialog} from './CadVersionDialog';

import type {ExcelSource} from './reportExcel';
import './preview.css';

type Zoom='page'|'width'|number;
type CadFormat='cad'|'dwg';
type ExportFormat='pdf'|'excel'|'word'|'images'|CadFormat;
type Props={title:string;project?:string;excel:ExcelSource;children:ReactNode;onClose:()=>void};
const levels=[.25,.33,.5,.67,.75,.85,1,1.25,1.5,1.75,2,2.5,3,4];
const limit=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max));

// Print engines repeat thead on paper, but Chrome omits it in screen columns.
// Find the first break in each split table, then reserve the measured heading
// height on subsequent sheets. The actual print tree is never touched.
function continuedHeadings(flow:HTMLDivElement){
  const {width,height}=flow.getBoundingClientRect();
  if(!width||flow.scrollWidth<=flow.clientWidth+1)return;
  for(const table of Array.from(flow.querySelectorAll('table'))){
    const head=table.tHead?.rows[0],body=table.tBodies[0];
    if(!head||!body||table.getBoundingClientRect().width<=width+1)continue;
    const top=head.getBoundingClientRect();
    const rows=Array.from(body.rows);
    const first=rows.findIndex(row=>row.getBoundingClientRect().left>top.left+width/2);
    if(first<0)continue;
    let used=0;
    const breaks=[];
    for(let i=first;i<rows.length;i++){
      const rowHeight=rows[i].getBoundingClientRect().height;
      if(i===first||used+rowHeight>height){
        breaks.push(rows[i]);
        used=top.height;
      }
      used+=rowHeight;
    }
    for(const row of breaks){
      const copy=head.cloneNode(true) as HTMLTableRowElement;
      copy.className='ns-continued';
      copy.setAttribute('aria-hidden','true');
      row.before(copy);
    }
  }
}

function ToolIcon({kind}:{kind:'prev'|'next'|'minus'|'plus'|'page'|'width'|'close'}){
  const lines={
    prev:'M14 5 7 12l7 7',next:'M10 5l7 7-7 7',minus:'M5 12h14',plus:'M5 12h14M12 5v14',
    page:'M5 4H3v4m0 8v4h2m14 0h2v-4m0-8V4h-2M8 3h8v18H8z',
    width:'M3 5v14m18-14v14M6 12h12M9 9l-3 3 3 3m6-6 3 3-3 3',
    close:'M5 5l14 14M5 19 19 5'
  };
  return <svg width="18" height="18" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={lines[kind]}/></svg>;
}

export default function PrintPreview({title,project,excel,children,onClose}:Props){
  const dialog=useRef<HTMLDialogElement>(null),desk=useRef<HTMLDivElement>(null);
  const sheet=useRef<HTMLDivElement>(null),flow=useRef<HTMLDivElement>(null);
  const [zoom,setZoom]=useState<Zoom>('page');
  const [geometry,setGeometry]=useState({w:794,h:1123,fit:1,wide:1,pages:1});
  const [index,setIndex]=useState(1);
  const [editing,setEditing]=useState<string>();
  const request=useRef<AbortController|null>(null);
  const [exporting,setExporting]=useState<ExportFormat>();
  const [imagePage,setImagePage]=useState(0);
  const [exportError,setExportError]=useState('');
  const [cadOpen,setCadOpen]=useState(false);
  const [pickerFormat,setPickerFormat]=useState<CadFormat>();
  const cadGroup=useRef<HTMLDivElement>(null),cadToggle=useRef<HTMLButtonElement>(null);
  const cadMenu=useRef<HTMLDivElement>(null),cadMenuId=useId();
  const restoreCadFocus=useRef<HTMLButtonElement|null>(null);
  const cadBusy=exporting==='cad'||exporting==='dwg';
  const {w,h,fit,wide,pages}=geometry;
  const page=Math.min(pages,index);
  const scale=zoom==='page'?fit:zoom==='width'?wide:zoom;
  const percent=Math.round(scale*100);
  function go(n:number){
    setEditing(undefined);
    setIndex(limit(Math.round(n)||1,1,pages));
  }
  function step(dir:1|-1){
    const next=dir>0?levels.find(n=>n>scale+.004):[...levels].reverse().find(n=>n<scale-.004);
    if(next)setZoom(next);
    else if(dir<0)setZoom(Math.max(.1,scale*.75));
  }

  async function exportReport(format:ExportFormat,year?:CadVersion){
    setCadOpen(false);
    const article=flow.current?.querySelector('article.ns-report');
    if(request.current||!article)return;
    const controller=new AbortController();
    request.current=controller;
    setExporting(format);
    setExportError('');
    try{
      if(format==='pdf'){
        const paper=sheet.current!.cloneNode(true) as HTMLElement;
        const {downloadReportPdf}=await import('./reportPdf');
        await downloadReportPdf(paper,geometry,title,project,controller.signal);
      }
      else if(format==='cad'||format==='dwg'){
        const paper=sheet.current!.cloneNode(true) as HTMLElement;
        const {downloadReportCad}=await import('./reportCad');
        if(!controller.signal.aborted)await downloadReportCad(paper,dialog.current!,excel,geometry.pages,title,project,format,controller.signal,year);
      }
      else if(format==='images'){
        // Keep the preview's complete flow, including continuation headings.
        const paper=sheet.current!.cloneNode(true) as HTMLElement;
        setImagePage(1);
        const {downloadReportImages}=await import('./reportImages');
        await downloadReportImages(paper,geometry,title,project,controller.signal,setImagePage);
      }
      else if(format==='word'){
        // The complete unscaled report is in the columns, including offscreen pages.
        const snapshot=article.cloneNode(true) as HTMLElement;
        snapshot.querySelectorAll('tr.ns-continued').forEach(row=>row.remove());
        const {downloadReportWord}=await import('./reportWord');
        await downloadReportWord(snapshot,title,project,controller.signal);
      }else{
        // Snapshot diagrams at click time even if a solver is still running.
        const drawings=Array.from(article.querySelectorAll('.linear-bar,svg.ns-sheet,svg.ns-load-drawing'),
          el=>(el.closest('.ns-bin-head')??el).cloneNode(true) as Element);
        const {downloadReportExcel}=await import('./reportExcel');
        await downloadReportExcel(excel,drawings,title,project,controller.signal);
      }
    }catch(error){
      if(!controller.signal.aborted)setExportError(format==='dwg'
        ?error instanceof Error&&!(error instanceof TypeError)&&error.message?error.message:'无法生成 DWG 图纸，请重试或导出 DXF。'
        :format==='cad'
        ?'无法生成 CAD 图纸，请重新打开打印预览后重试。'
        :format==='images'
        ?'无法生成报表图片，请使用新版 Edge 或 Chrome 重新打开预览后重试。'
        :format!=='pdf'
        ?'无法生成 '+(format==='word'?'Word':'Excel')+' 报表，请重新打开打印预览后重试。'
        :error instanceof Error&&!(error instanceof TypeError)?error.message:'请使用新版浏览器，或用打印功能另存为 PDF。');
    }finally{
      request.current=null;
      if(!controller.signal.aborted)setExporting(undefined);
    }
  }
  useLayoutEffect(()=>{
    const d=dialog.current!;
    d.showModal();
    return ()=>{request.current?.abort();d.close();};
  },[]);
  useLayoutEffect(()=>{
    if(!cadOpen)return;
    const outside=(e:Event)=>{
      if(!cadGroup.current?.contains(e.target as Node))setCadOpen(false);
    };
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('focusin',outside,true);
    cadMenu.current?.querySelector('button')?.focus({preventScroll:true});
    return ()=>{
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('focusin',outside,true);
    };
  },[cadOpen]);
  useLayoutEffect(()=>{
    if(exporting||pickerFormat||!restoreCadFocus.current)return;
    // A disabled or unmounted command drops focus. Respect focus the user
    // moved elsewhere while waiting for the CAD file.
    if(document.activeElement===document.body||document.activeElement===dialog.current)
      restoreCadFocus.current.focus({preventScroll:true});
    restoreCadFocus.current=null;
  },[exporting,pickerFormat]);
  function dismissCad(){
    setCadOpen(false);
    cadToggle.current?.focus({preventScroll:true});
  }
  function chooseCadVersion(format:CadFormat,trigger=cadToggle.current){
    setCadOpen(false);
    restoreCadFocus.current=trigger;
    trigger?.focus({preventScroll:true});
    setPickerFormat(format);
  }
  function closeCadVersion(year?:CadVersion){
    setPickerFormat(undefined);
    if(year&&pickerFormat)void exportReport(pickerFormat,year);
  }
  useLayoutEffect(()=>{
    const view=desk.current!,paper=sheet.current!,columns=flow.current!;
    let disposed=false;
    function measure(){
      if(disposed||!view.clientWidth||!columns.clientWidth||!paper.offsetWidth)return;
      // Read unscaled CSS dimensions. One column plus its gap is one A4 sheet.
      const style=getComputedStyle(paper);
      const w=parseFloat(style.width),h=parseFloat(style.height);
      const pages=1+Math.max(0,Math.round((columns.scrollWidth-columns.clientWidth)/w));
      const wide=Math.max(.1,(view.clientWidth-36)/w);
      const fit=Math.min(wide,Math.max(.1,(view.clientHeight-32)/h));
      setGeometry(old=>old.w===w&&old.h===h&&old.pages===pages&&old.fit===fit&&old.wide===wide
        ?old:{w,h,pages,fit,wide});
      setIndex(n=>Math.min(n,pages));
    }
    const clearHeaders=()=>columns.querySelectorAll('tr.ns-continued').forEach(row=>row.remove());
    function paginate(){
      if(disposed)return;
      clearHeaders();
      continuedHeadings(columns);
      measure();
    }
    paginate();
    const resize=new ResizeObserver(measure);
    resize.observe(view);resize.observe(paper);resize.observe(columns.firstElementChild!);
    if(document.fonts.status==='loading')document.fonts.ready.then(paginate);
    return ()=>{disposed=true;resize.disconnect();clearHeaders()};
  },[children]);
  useLayoutEffect(()=>{
    const v=desk.current!;
    v.scrollTop=0;v.scrollLeft=Math.max(0,(v.scrollWidth-v.clientWidth)/2);
  },[page,scale]);
  function keys(e:KeyboardEvent<HTMLDialogElement>){
    e.stopPropagation();
    if(cadOpen){
      if(e.key==='Escape'){e.preventDefault();dismissCad();return;}
      const options=cadMenu.current?.querySelectorAll('button');
      if(options?.length&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
        e.preventDefault();
        const i=Array.from(options).indexOf(document.activeElement as HTMLButtonElement);
        const next=e.key==='Home'?0:e.key==='End'?options.length-1:
          (i+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;
        options[next].focus();
      }
      return;
    }
    if(e.target===cadToggle.current&&['ArrowDown','ArrowUp'].includes(e.key)){
      e.preventDefault();setCadOpen(true);return;
    }
    if(e.altKey||e.ctrlKey||e.metaKey||e.target instanceof HTMLInputElement)return;
    if(e.key==='ArrowLeft'||e.key==='PageUp')go(page-1);
    else if(e.key==='ArrowRight'||e.key==='PageDown')go(page+1);
    else if(e.key==='Home')go(1);
    else if(e.key==='End')go(pages);
    else if(e.key==='+'||e.key==='=')step(1);
    else if(e.key==='-')step(-1);
    else return;
    e.preventDefault();
  }
  return <dialog className="ns-preview" ref={dialog} aria-label={'打印预览 · '+title}
    onKeyDown={keys} onCancel={e=>{e.preventDefault();if(e.target!==e.currentTarget)return;if(cadOpen)dismissCad();else onClose();}}>
    <div className="ns-preview-title">
      <CadIcon name="print" size={20}/><h2>打印预览</h2>
      <span>{title}{project?'　–　'+project:''}</span>
      <button type="button" aria-label="关闭窗口" title="关闭预览（Esc）" onClick={onClose}><ToolIcon kind="close"/></button>
    </div>
    <div className="ns-preview-tools">
      <div className="ns-preview-files">
        <button className="ns-preview-print" type="button" aria-label="打印报告" onClick={()=>window.print()}>
          <CadIcon name="print" size={21}/><span>打印<span className="ns-short-caption">报告</span></span>
        </button>
        <button className="ns-preview-export" type="button" aria-label="导出 PDF" title="将全部页面导出为 PDF"
          onClick={()=>exportReport('pdf')} disabled={!!exporting} aria-busy={exporting==='pdf'}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
            <path d="M5 2h10l5 5v15H5z" stroke="#7a8a9e" strokeWidth="1.4" fill="white"/>
            <path d="M14 2v6h6" stroke="#7a8a9e" strokeWidth="1.4" fill="#d7e3f1"/>
            <rect x="1" y="10" width="18" height="10" rx="1.5" fill="#be352e"/>
            <path d="M4 17.6v-5h1.5a1.3 1.3 0 0 1 0 2.6H4m5-2.6h1a2.5 2.5 0 0 1 0 5H9zm5 5v-5h2.8M14 15h2" fill="none" stroke="white" strokeWidth="1.2"/>
          </svg>
          {exporting==='pdf'?'生成中…':<span><span className="ns-export-prefix">导出 </span>PDF</span>}
        </button>
        <button className="ns-preview-export ns-preview-excel" type="button" aria-label="导出 Excel"
          title="将整份报表和明细导出为 Excel 工作簿（.xlsx）"
          onClick={()=>exportReport('excel')} disabled={!!exporting} aria-busy={exporting==='excel'}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
            <path d="M5 2h10l5 5v15H5z" stroke="#7a8a9e" strokeWidth="1.4" fill="white"/>
            <path d="M14 2v6h6" stroke="#7a8a9e" strokeWidth="1.4" fill="#d7e3f1"/>
            <path d="M11 11h7v8h-7m4-8v8m-4-4h7" fill="none" stroke="#168355" strokeWidth="1.2"/>
            <rect x="1" y="8" width="12" height="13" rx="1.5" fill="#177449"/>
            <path d="M4.5 11l5 7m0-7-5 7" stroke="white" strokeWidth="1.8"/>
          </svg>
          {exporting==='excel'?'生成中…':<span><span className="ns-export-prefix">导出 </span>Excel</span>}
        </button>
        <button className="ns-preview-export ns-preview-word" type="button" aria-label="导出 Word"
          title="将整份报表导出为可编辑的 Word 文档（.docx）"
          onClick={()=>exportReport('word')} disabled={!!exporting} aria-busy={exporting==='word'}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
            <path d="M5 2h10l5 5v15H5z" stroke="#7a8a9e" strokeWidth="1.4" fill="white"/>
            <path d="M14 2v6h6" stroke="#7a8a9e" strokeWidth="1.4" fill="#d7e3f1"/>
            <path d="M10 11h8m-8 4h8m-8 4h8" stroke="#3674bf" strokeWidth="1.4"/>
            <rect x="1" y="8" width="13" height="13" rx="1.5" fill="#225ca3"/>
            <path d="M3.5 11l2 7 2-6 2 6 2-7" fill="none" stroke="white" strokeWidth="1.65" strokeLinejoin="round"/>
          </svg>
          {exporting==='word'?'生成中…':<span><span className="ns-export-prefix">导出 </span>Word</span>}
        </button>
        <button className="ns-preview-export ns-preview-images" type="button" aria-label="导出图片"
          title={pages>1?'导出所有页面为高清 PNG 图片，按页码打包为 ZIP':'导出高清 PNG 图片（A4，300 dpi）'}
          onClick={()=>exportReport('images')} disabled={!!exporting} aria-busy={exporting==='images'}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
            <path d="M5 2h10l5 5v15H5z" stroke="#7a8a9e" strokeWidth="1.4" fill="white"/>
            <path d="M14 2v6h6" stroke="#7a8a9e" strokeWidth="1.4" fill="#d7e3f1"/>
            <rect x="1" y="8" width="16" height="13" rx="1.5" fill="#187783"/>
            <circle cx="5" cy="12" r="1.6" fill="#ffe094"/>
            <path d="M2.7 19l4-4 2.4 2 3.8-5 2.6 3.4V19z" fill="white"/>
          </svg>
          <span aria-live="polite">{exporting==='images'?(pages>1?imagePage+' / '+pages:'生成中…'):<><span className="ns-short-caption">导出</span>图片</>}</span>
        </button>
        <div className="ns-cad-split" ref={cadGroup}>
          <button className="ns-preview-export ns-preview-cad" type="button" aria-label="导出 CAD"
            title="选择 DXF 版本并导出全部报表与模型（毫米）" aria-haspopup="dialog"
            onClick={e=>chooseCadVersion('cad',e.currentTarget)}
            disabled={!!exporting} aria-busy={cadBusy}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
              <path d="M5 2h10l5 5v15H5z" stroke="#7a8a9e" strokeWidth="1.4" fill="white"/>
              <path d="M14 2v6h6" stroke="#7a8a9e" strokeWidth="1.4" fill="#d7e3f1"/>
              <rect x="1" y="8" width="16" height="13" rx="1.5" fill="#924321"/>
              <path d="M4 18.5 9 10l5 8.5M6 15.5h6M3.5 13.5q5.5 5 11 0" stroke="white" fill="none" strokeWidth="1.25" strokeLinejoin="round"/>
            </svg>
            {cadBusy?<span aria-live="polite">{exporting==='dwg'?'DWG':'DXF'}<span className="ns-export-prefix"> 生成中</span>…</span>
              :<span><span className="ns-export-prefix">导出 </span>CAD</span>}
          </button>
          <button className="ns-cad-toggle" type="button" aria-label="选择 CAD 格式" title="选择 CAD 格式（DXF / DWG）"
            ref={cadToggle} disabled={!!exporting} aria-expanded={cadOpen} aria-controls={cadOpen?cadMenuId:undefined}
            onClick={()=>setCadOpen(open=>!open)}/>
          {cadOpen&&<div className="ns-cad-options" role="group" aria-label="CAD 导出格式" ref={cadMenu} id={cadMenuId}>
            {([['dwg','DWG'],['cad','DXF']] as const).map(([format,name])=>
              <button key={format} type="button" disabled={!!exporting} aria-label={'导出 '+name}
                aria-haspopup="dialog" onClick={()=>chooseCadVersion(format)}>
                <CadIcon name={format==='dwg'?'draw':'sheet'} size={18}/>导出 {name}
              </button>)}
          </div>}
        </div>
      </div>
      <div className="ns-preview-nav" role="group" aria-label="翻页">
        <button type="button" aria-label="上一页" title="上一页（Page Up）" disabled={page===1} onClick={()=>go(page-1)}><ToolIcon kind="prev"/></button>
        <input aria-label="页码" inputMode="numeric" autoComplete="off" value={editing??page} maxLength={6}
          onFocus={e=>e.currentTarget.select()} onChange={e=>setEditing(e.target.value.replace(/\D/g,''))}
          onKeyDown={e=>{
            if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur();}
            if(e.key==='Escape'&&editing!==undefined){e.preventDefault();setEditing(undefined);}
          }} onBlur={()=>{if(editing!==undefined)go(Number(editing)||page)}}/>
        <span>/</span><span className="ns-preview-total">{pages}</span>
        <button type="button" aria-label="下一页" title="下一页（Page Down）" disabled={page===pages} onClick={()=>go(page+1)}><ToolIcon kind="next"/></button>
      </div>
      <div className="ns-preview-zoom" role="group" aria-label="缩放">
        <button type="button" aria-label="缩小" title="缩小（−）" disabled={scale<=.101} onClick={()=>step(-1)}><ToolIcon kind="minus"/></button>
        <button type="button" className="ns-preview-pct" title="恢复 100%" aria-label="恢复 100%" onClick={()=>setZoom(1)}>{percent}%</button>
        <button type="button" aria-label="放大" title="放大（+）" disabled={scale>=4} onClick={()=>step(1)}><ToolIcon kind="plus"/></button>
      </div>
      <div className="ns-preview-fit" role="group" aria-label="页面适配">
        <button type="button" aria-pressed={zoom==='page'} aria-label="适合整页" title="适合整页" onClick={()=>setZoom('page')}><ToolIcon kind="page"/><span>适合整页</span></button>
        <button type="button" aria-pressed={zoom==='width'} aria-label="适合宽度" title="适合宽度" onClick={()=>setZoom('width')}><ToolIcon kind="width"/><span>适合宽度</span></button>
      </div>
      <button className="ns-preview-exit" type="button" aria-label="关闭" onClick={onClose}>关闭</button>
    </div>
    {exportError&&<div className="ns-preview-error" role="alert">{exportError}</div>}
    <div className="ns-preview-desk" ref={desk} tabIndex={0} role="region" aria-label="报表预览区">
      <div className="ns-preview-frame" style={{width:w*scale,height:h*scale}}>
        <div className="ns-preview-page" ref={sheet} style={{transform:'scale('+scale+')'}}>
          <div className="ns-preview-clip">
            <div ref={flow} className="ns-preview-columns" style={{transform:'translateX('+((1-page)*w)+'px)'}}>
              {children}
            </div>
          </div>
          <footer><b>Nest Studio</b><span>第 {page} 页　/　共 {pages} 页</span></footer>
        </div>
      </div>
    </div>
    <div className="ns-preview-status">
      <span><CadIcon name="sheet" size={15}/>A4　210 × 297 mm</span>
      <span aria-live="polite">第 {page} 页　共 {pages} 页</span>
      <span className="ns-preview-tip">实际分页以打印机设置为准</span>
    </div>
    {pickerFormat&&<CadVersionDialog format={pickerFormat==='dwg'?'dwg':'dxf'} onCancel={()=>closeCadVersion()} onConfirm={closeCadVersion}/>}
  </dialog>;
}
