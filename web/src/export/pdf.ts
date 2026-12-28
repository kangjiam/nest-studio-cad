import {jsPDF} from 'jspdf';
import 'svg2pdf.js';
import {STUDIO_NAME} from '../labels';

type Point=[number,number];
type Glyph={advance:number, path:string};
const em=160, tile=256, originX=32, baseline=184;

// Simplify the sampled glyph boundary to within one pixel at 160 pixels/em.
// These coordinates are used only for the captions, never for the parts.
function outline(points:Point[]):string {
  const keep=new Set([0]), stack=[[0,points.length-1]];
  while(stack.length) {
    const [i,j]=stack.pop()!, [x,y]=points[i], dx=points[j][0]-x, dy=points[j][1]-y;
    const square=dx*dx+dy*dy;
    let farthest=-1, limit=0.8**2;
    for(let k=i+1;k<j;k++){
      const u=points[k][0]-x, v=points[k][1]-y;
      const t=square?Math.max(0,Math.min(1,(u*dx+v*dy)/square)):0;
      const deviation=(u-t*dx)**2+(v-t*dy)**2;
      if(deviation>limit){limit=deviation;farthest=k;}
    }
    if(farthest>0) {
      keep.add(farthest);
      stack.push([i,farthest],[farthest,j]);
    }
  }
  return keep.size<3?'':'M'+points.filter((_,i)=>keep.has(i)).join('L')+'Z';
}

// jsPDF's built-in fonts do not contain Chinese glyphs. Use a small reusable
// offscreen canvas to sample local glyphs, then trace the exposed edges. Only
// vector paths go into the PDF. The browser need not download or embed a font.
function glyph(ctx:CanvasRenderingContext2D, char:string):Glyph {
  const advance=ctx.measureText(char).width;
  if(!char.trim())return {advance,path:''};
  ctx.clearRect(0,0,tile,tile);
  ctx.fillText(char,originX,baseline);
  const pixels=ctx.getImageData(0,0,tile,tile).data;
  const edges=new Map<number,number[]>(), stride=tile+1;
  const add=(a:number,b:number)=>{
    const list=edges.get(a);
    if(list)list.push(b);else edges.set(a,[b]);
  };
  const ink=(x:number,y:number)=>x>=0 && y>=0 && x<tile && y<tile && pixels[4*(y*tile+x)+3]>=128;
  for(let y=0;y<tile;y++)for(let x=0;x<tile;x++){
    if(!ink(x,y))continue;
    const p=y*stride+x;
    if(!ink(x,y-1))add(p,p+1);
    if(!ink(x+1,y))add(p+1,p+1+stride);
    if(!ink(x,y+1))add(p+1+stride,p+stride);
    if(!ink(x-1,y))add(p+stride,p);
  }
  let path='';
  for(const first of edges.keys()){
    while(edges.has(first)) {
      const ring:Point[]=[];
      let point=first;
      do {
        ring.push([point%stride-originX,Math.floor(point/stride)-baseline]);
        const previous=point, next=edges.get(previous)!;
        point=next.pop()!;
        if(!next.length)edges.delete(previous);
      } while(point!==first);
      ring.push(ring[0]);
      path+=outline(ring);
    }
  }
  return {advance,path};
}

function outlineCaptions(root:Element) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=tile;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw Error('无法读取本机字体，请尝试导出 SVG。');
  ctx.font=`${em}px "Consolas", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif`;
  const cache=new Map<string,Glyph>();
  for(const text of Array.from(root.querySelectorAll('[data-sparrow-decoration] text'))){
    const caption=text.textContent??'';
    const shapes=Array.from(caption,char=>{
      if(!cache.has(char))cache.set(char,glyph(ctx,char));
      return cache.get(char)!;
    });
    const [,,pageWidth]=root.getAttribute('viewBox')!.split(' ').map(Number);
    const advance=shapes.reduce((total,g)=>total+g.advance,0);
    const scale=Math.min(Number(text.getAttribute('font-size'))/em,pageWidth/(1.1*Math.max(1,advance)));
    const group=root.ownerDocument.createElementNS(root.namespaceURI,'g');
    group.setAttribute('fill',text.getAttribute('fill')??'#334155');
    group.setAttribute('transform',`translate(${text.getAttribute('x')} ${text.getAttribute('y')}) scale(${scale})`);
    let x=0;
    for(const shape of shapes){
      if(shape.path){
        const path=root.ownerDocument.createElementNS(root.namespaceURI,'path');
        path.setAttribute('d',shape.path);
        path.setAttribute('fill-rule','evenodd');
        path.setAttribute('transform',`translate(${x} 0)`);
        group.appendChild(path);
      }
      x+=shape.advance;
    }
    text.replaceWith(group);
  }
}

export async function exportPDF(svg:string):Promise<ArrayBuffer> {
  const root=new DOMParser().parseFromString(svg,'image/svg+xml').documentElement;
  const width=parseFloat(root.getAttribute('width')!),height=parseFloat(root.getAttribute('height')!);
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw Error('PDF 页面尺寸无效。');
  // PDF pages are limited to 14,400 points; UserUnit preserves physical scale for larger layouts.
  const userUnit=Math.max(1,Math.max(width,height)/5080);
  const pageWidth=width/userUnit,pageHeight=height/userUnit;
  root.removeAttribute('style');
  outlineCaptions(root);
  const pdf=new jsPDF({orientation:width>=height?'landscape':'portrait',unit:'mm',format:[pageWidth,pageHeight],userUnit,compress:true,floatPrecision:16});
  pdf.setProperties({title:root.querySelector('title')?.textContent??STUDIO_NAME,
    subject:root.querySelector('desc')?.textContent??'',creator:STUDIO_NAME});
  await pdf.svg(root,{x:0,y:0,width:pageWidth,height:pageHeight});
  return pdf.output('arraybuffer');
}
