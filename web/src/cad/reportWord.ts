import {barDrawing,svgDrawing} from './reportDrawings';
import {WordReport,paragraph,run,table,type Align} from './wordDocument';

const text=(el:Element|null)=>el?.textContent?.trim()??'';
const values=(list:Element)=>Array.from(list.children,el=>[text(el.querySelector('dt')),text(el.querySelector('dd'))]);

function readings(list:Element){
  const fields=values(list);
  const cells=fields.map(([key,value],i)=>
    paragraph(run(key,17,'435D78'),{align:'center',after:20})+
    paragraph(run(value,i===0?22:20,i===0?'205997':'152E48',true),{align:'center'}));
  // The paired counts and lengths need slightly wider columns than piece counts.
  const weights=fields.length===6?[17,19,14,18,17,15]:fields.map(()=>1);
  return table([cells],weights,false);
}

function tableLayout(el:HTMLTableElement){
  if(el.matches('.cad-report-table'))return [9,34,23,17,17];
  if(el.closest('.linear-bar'))return [9,30,14,15,15,17];
  if(el.closest('.ns-bin'))return [7,24,9,9,9,20,10,12];
  if(el.closest('.ns-load'))return el.rows[0].cells.length===7?[8,13,17,15,16,14,17]:[25,23,10,11,11,20];
  return el.rows[0].cells.length===6?[10,20,13,13,19,25]:[34,21,15,15,15];
}

// Keep the part silhouette alongside its editable name. Path2D draws the
// original outline including holes, even on pages outside the current view.
function thumbnail(svg:SVGSVGElement,report:WordReport,label:string){
  const path=svg.querySelector('path')?.getAttribute('d');
  const box=svg.viewBox.baseVal;
  if(!path||box.width<=0||box.height<=0)return '';
  const canvas=document.createElement('canvas');
  canvas.width=174;canvas.height=62;
  const ctx=canvas.getContext('2d')!;
  const k=Math.min(168/box.width,56/box.height);
  ctx.translate(87,31);ctx.scale(k,-k);ctx.translate(-box.x-box.width/2,box.y+box.height/2);
  ctx.fillStyle='#215997';ctx.fill(new Path2D(path),'evenodd');
  const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
  return report.picture({width:174,height:62,bytes,label},685)+run('  ');
}
function marker(cell:Element){
  const rgb=cell.querySelector<HTMLElement>('i.lc-dot')?.style.backgroundColor.match(/\d+/g);
  if(!rgb||rgb.length<3)return '';
  return rgb.slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
}

function details(el:HTMLTableElement,report:WordReport){
  const weights=tableLayout(el);
  const headers=Array.from(el.rows[0].cells,text);
  const rows=Array.from(el.rows,(row,i)=>Array.from(row.cells,(cell,j)=>{
    const key=headers[j],value=text(cell);
    const align:Align=key.includes('名称')?'left':/^(序号|顺序|规格|箱号|朝向)$/.test(key)?'center':'right';
    const svg=cell.querySelector('svg');
    const prefix=svg?thumbnail(svg,report,value):'';
    const color=cell.classList.contains('lc-shortage')?'A73920':i===0?'193F66':'182E47';
    // Keep short cutting lists with their diagram and avoid a lone last row.
    const keep=i<el.rows.length-1&&(i<=1||i===el.rows.length-2||el.rows.length<=8);
    const body=paragraph(prefix+run(value,18,color,i===0),{align,keep});
    return {body,marker:marker(cell)};
  }));
  return table(rows,weights);
}

async function buildReport(article:HTMLElement,title:string,project:string|undefined,signal:AbortSignal){
  const meta=Array.from(article.querySelectorAll('.ns-meta>span'),text).join('　　');
  const report=new WordReport(title,project,meta);
  // Walk the detached print tree in reading order. Native tables can span
  // pages; their contents must never depend on the selected page or zoom.
  const blocks=article.querySelectorAll([
    '.ns-readings','.lc-balance','h3','table','svg.ns-sheet','.linear-bar','.ns-bin-head',
    '.ns-coordinates','.lc-shortage[role="alert"]','.lc-notes','.lc-nodata'
  ].join(','));
  let count=0;
  for(const el of Array.from(blocks)){
    if(signal.aborted)return;
    if(el.matches('.ns-readings,.lc-balance'))report.add(readings(el));
    else if(el.matches('h3')){
      if(!el.closest('.ns-bin-head'))report.heading(text(el));
    }else if(el.matches('table'))report.add(details(el as HTMLTableElement,report));
    else if(el.matches('.linear-bar')){
      const bar=barDrawing(el);
      report.heading(bar.label,true);
      report.add(paragraph(report.picture(bar),{align:'center',keep:true,after:30}));
    }else if(el.matches('svg.ns-sheet')){
      const image=await svgDrawing(el);
      report.add(paragraph(report.picture(image),{align:'center'}));
    }else if(el.matches('.ns-bin-head')){
      const image=await svgDrawing(el);
      report.heading(image.label,true);
      report.add(paragraph(report.picture(image,8570),{align:'center',keep:true,after:35}));
    }else if(el.matches('.lc-notes')){
      const legend=Array.from(el.querySelectorAll('.lc-legend span'),text).join('　');
      report.add(paragraph(run(text(el.querySelector('span'))+'　　　'+legend,17,'45617F'),{keep:true,after:30}));
    }else if(el.matches('.ns-coordinates')){
      report.add(paragraph(run(text(el),17,'45617F'),{keep:true,before:90,after:35}));
    }else{
      report.add(paragraph(run(text(el),18,'A73920',true),{before:90,after:40}));
    }
    if(++count%20===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  return signal.aborted?undefined:report.save();
}

export async function downloadReportWord(article:HTMLElement,title:string,project:string|undefined,signal:AbortSignal){
  const bytes=await buildReport(article,title,project,signal);
  if(!bytes||signal.aborted)return;
  const file=new Blob([bytes.buffer as ArrayBuffer],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  const name=['Nest Studio',title,project].filter(Boolean).join('_')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,100).replace(/[. ]+$/,'');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file);
  link.download=name+'.docx';
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
