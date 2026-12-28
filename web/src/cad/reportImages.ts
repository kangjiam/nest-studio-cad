import {zip,type ZipEntry} from '../zip';

// A4 at 300 dpi, independent of monitor density, screen size or preview zoom.
const width=2480,height=3508;
type Geometry={w:number;h:number;pages:number};

// Reuse the loaded local print and preview rules. Never fetch fonts or
// resources when serializing the isolated page into an SVG image.
function reportStyles(){
  const styles:string[]=[];
  function collect(rules:CSSRuleList){
    for(const rule of Array.from(rules)){
      if(rule instanceof CSSMediaRule){
        if(matchMedia(rule.conditionText).matches)collect(rule.cssRules);
      }else if(rule instanceof CSSStyleRule&&
        /(^:root|^\*|\.ns-|\.lc-|\.linear-bar|\.cad-report-table)/.test(rule.selectorText)&&
        !/url\s*\(/i.test(rule.cssText)){
        styles.push(rule.cssText);
      }
    }
  }
  for(const style of Array.from(document.styleSheets)){
    if(style.disabled||style.href&&new URL(style.href).origin!==location.origin)continue;
    collect(style.cssRules);
  }
  const element=document.createElement('style');
  element.textContent=styles.join('\n');
  return new XMLSerializer().serializeToString(element);
}

// Browsers normally label canvas PNGs as 96 dpi. Replace their pHYs chunk
// (or insert it after IHDR) with 11811 pixels/metre on both axes, including CRC.
const resolution=Uint8Array.of(0,0,0,9,112,72,89,115,0,0,46,35,0,0,46,35,1,120,165,63,118);
function atPrintResolution(bytes:Uint8Array){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  for(let at=33;at+12<=bytes.length;at+=12+view.getUint32(at)){
    const type=view.getUint32(at+4);
    if(type===0x70485973&&view.getUint32(at)===9){
      bytes.set(resolution,at);
      return bytes;
    }
    if(type===0x49444154)break;
  }
  const out=new Uint8Array(bytes.length+resolution.length);
  out.set(bytes.subarray(0,33));out.set(resolution,33);out.set(bytes.subarray(33),33+resolution.length);
  return out;
}

async function renderPage(context:CanvasRenderingContext2D,svg:string,signal:AbortSignal){
  const image=new Image();
  // A self-contained data URL keeps the canvas origin-clean with foreignObject.
  image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  await image.decode();
  signal.throwIfAborted();
  context.fillStyle='#fff';
  context.fillRect(0,0,width,height);
  context.drawImage(image,0,0,width,height);
  image.removeAttribute('src');
}

export async function renderReportPages(paper:HTMLElement,{w,h,pages}:Geometry,signal:AbortSignal,
  next:(canvas:HTMLCanvasElement,number:number)=>Promise<void>){
  signal.throwIfAborted();
  const columns=paper.querySelector<HTMLElement>('.ns-preview-columns')!;
  const counter=paper.querySelector('footer span')!;
  paper.style.transform='none';
  const styles=reportStyles();
  const serializer=new XMLSerializer();
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{alpha:false})!;

  try{
    for(let i=0;i<pages;i++){
      signal.throwIfAborted();

      // Move the copy only. Page, scale and scroll on the live preview stay put.
      columns.style.transform=`translateX(${-i*w}px)`;
      counter.textContent=`第 ${i+1} 页　/　共 ${pages} 页`;
      const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
        <foreignObject width="${w}" height="${h}">
          <div xmlns="http://www.w3.org/1999/xhtml" lang="zh-CN" class="ns-preview">${styles}${serializer.serializeToString(paper)}</div>
        </foreignObject></svg>`;
      await renderPage(ctx,svg,signal);
      await next(canvas,i+1);
    }
  }finally{
    canvas.width=canvas.height=0;
  }
  signal.throwIfAborted();
} 

export async function downloadReportImages(paper:HTMLElement,geometry:Geometry,title:string,
  project:string|undefined,signal:AbortSignal,onPage:(index:number)=>void){
  const name=['Nest Studio',title,project].filter(Boolean).join('_')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,100).replace(/[. ]+$/,'');
  const files:ZipEntry[]=[];
  const pages=geometry.pages;
  await renderReportPages(paper,geometry,signal,async(canvas,i)=>{
    onPage(i);
    const file=await new Promise<Blob>((resolve,reject)=>{
      canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG')),'image/png');
    });
    const data=atPrintResolution(new Uint8Array(await file.arrayBuffer()));
    const number=String(i).padStart(Math.max(2,String(pages).length),'0');
    files.push({name:name+'_第'+number+'页.png',data});
  });
  const bytes=pages===1?files[0].data as Uint8Array:zip(files);
  const blob=new Blob([bytes.buffer as ArrayBuffer],{type:pages===1?'image/png':'application/zip'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download=name+(pages===1?'.png':'.zip');
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
