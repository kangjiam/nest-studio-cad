import type {Diagram} from './excelBook';

// Diagrams are embedded PNGs. The measurements, names and quantities
// stay independent of rasterization, screen zoom, pagination and locale.
const width=740;
function drawing(height:number){
  const canvas=document.createElement('canvas');
  canvas.width=2*width;canvas.height=2*height;
  const ctx=canvas.getContext('2d')!;
  ctx.scale(2,2);
  ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
  return ctx;
}
function png(ctx:CanvasRenderingContext2D,label:string):Diagram{
  const binary=atob(ctx.canvas.toDataURL('image/png').split(',')[1]);
  const height=ctx.canvas.height/2;
  ctx.canvas.width=0;
  return {label,width,height,bytes:Uint8Array.from(binary,s=>s.charCodeAt(0))};
}

export function barDrawing(bar:Element):Diagram{
  const ctx=drawing(46);
  const track=bar.querySelector<HTMLElement>('.lc-track')!;
  const percent=(v:string)=>parseFloat(v)/100;
  const size=width*percent(track.style.width);
  ctx.fillStyle='#526e8c';ctx.fillRect(0,2,size,42);
  for(const piece of Array.from(track.children) as HTMLElement[]){
    const w=percent(piece.style.width)*size;
    const x=piece.style.left?percent(piece.style.left)*size:piece.style.right?size*(1-percent(piece.style.right))-w:0;
    const scrap=piece.classList.contains('lc-scrap'),part=piece.classList.contains('lc-segment');
    ctx.save();
    ctx.beginPath();ctx.rect(x,2,w,42);ctx.clip();
    ctx.fillStyle=part?piece.style.backgroundColor:scrap?'#e0e9f4':'#a1b2c4';
    ctx.fillRect(x,2,w,42);
    ctx.fillStyle='#fff';ctx.fillRect(x,2,1,42);
    ctx.textAlign='center';
    const label=(s:string,y:number)=>{
      if(ctx.measureText(s).width<w-4)ctx.fillText(s,x+w/2,y);
    };
    ctx.font='12px "Microsoft YaHei", sans-serif';
    if(part){
      const name=piece.querySelector('span')!.textContent!;
      const fits=ctx.measureText(name).width<w-4;
      if(fits)label(name,19);
      ctx.font='bold 12px "Segoe UI", sans-serif';
      label(piece.querySelector('strong')!.textContent!,fits?35:27);
    }else if(scrap){
      ctx.fillStyle='#405a76';label('余料 '+piece.textContent,27);
    }
    ctx.restore();
  }
  const caption=Array.from(bar.querySelector('.lc-caption')!.children,el=>el.textContent).join('　');
  return png(ctx,'料号 '+caption);
}

export async function svgDrawing(el:Element):Promise<Diagram>{
  const sheet=el.matches('svg.ns-sheet');
  const svg=(sheet?el:el.querySelector('svg')) as SVGSVGElement;
  const box=svg.viewBox.baseVal;
  const height=sheet?Math.round(width*box.height/box.width):226;
  const ctx=drawing(height);
  svg.setAttribute('width',String(width*2));svg.setAttribute('height',String(height*2));
  svg.style.fontFamily='"Microsoft YaHei",sans-serif';
  // The detached SVG does not inherit the report's print stylesheet.
  if(!sheet)svg.querySelectorAll('polygon,polyline').forEach(shape=>{
    const frame=shape.localName==='polyline';
    shape.setAttribute('vector-effect','non-scaling-stroke');
    shape.setAttribute('stroke-width',frame?'2.2':'1.7');
    if(shape.hasAttribute('stroke-dasharray'))shape.setAttribute('stroke-dasharray','6 4');
  });
  const source=new XMLSerializer().serializeToString(svg);
  const url=URL.createObjectURL(new Blob([source],{type:'image/svg+xml;charset=utf-8'}));
  try{
    const img=new Image();
    img.src=url;
    await img.decode();
    ctx.drawImage(img,0,0,width,height);
    const label=sheet?'排样图':[el.querySelector('h3')!.textContent,...Array.from(el.querySelectorAll('dl>div'),
      e=>e.querySelector('dt')!.textContent+' '+e.querySelector('dd')!.textContent)].join('　');
    return png(ctx,label);
  }finally{
    URL.revokeObjectURL(url);
  }
}
