import {
  DxfWriter,HatchBoundaryPaths,HatchPolylineBoundary,HatchPredefinedPatterns,
  LWPolylineFlags,TextHorizontalAlignment,Units,pattern,point2d,point3d,vertex,
} from '@tarikjabiri/dxf';
import {drawModel} from './dxfModel';
import {convertDwg,setDxfVersion,type CadVersion} from './dwgVersions';
import {drawFigures,type Point} from './dxfFigures';
import type {ExcelSource} from './reportExcel';

const layers={
  MODEL_INFO:7,REPORT_FRAME:150,REPORT_GRID:8,REPORT_TITLE:150,
  REPORT_TEXT:7,REPORT_FIGURE:4,REPORT_FILL:9,
};
type Layer=keyof typeof layers;
const trueColor=(hex?:string)=>hex?String(parseInt(hex.slice(1),16)):undefined;
const cssColor=(el:Element)=>{
  const rgb=getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
  if(rgb&&rgb.length>=3&&Number(rgb[3])!==0)
    return '#'+rgb.slice(0,3).map(c=>Number(c).toString(16).padStart(2,'0')).join('');
};

function primitives(dxf:DxfWriter){
  function path(points:Point[],closed:boolean,layerName:Layer,color?:string,fill?:string){
    if(points.length<2)return;
    if(points.some(([x,y])=>!Number.isFinite(x)||!Number.isFinite(y)))throw Error('报表图形坐标无效。');
    if(closed&&fill&&points.length>2){
      const boundary=new HatchBoundaryPaths();
      boundary.addPolylineBoundary(new HatchPolylineBoundary(points.map(([x,y])=>vertex(x,y))));
      dxf.addHatch(boundary,pattern({name:HatchPredefinedPatterns.SOLID}),
        {layerName:'REPORT_FILL',trueColor:trueColor(fill)});
    }
    const opts={layerName,trueColor:trueColor(color)};
    if(points.length===2)dxf.addLine(point3d(...points[0]),point3d(...points[1]),opts);
    else dxf.addLWPolyline(points.map(p=>({point:point2d(...p)})),{...opts,flags:closed?LWPolylineFlags.Closed:0});
  }
  function text(raw:string,[x,y]:Point,height:number,maxWidth:number,layerName:Layer,
    horizontalAlignment=TextHorizontalAlignment.Left,rotation=0,color?:string){
    // A TEXT value is one DXF record. Keep names literal, including CAD control sequences.
    const value=raw.replace(/[\x00-\x1f\x7f\u2028\u2029]/g,' ').replace(/%%/g,'％％').replace(/\\U\+/gi,'＼U+').trim();
    if(!value||height<=0||maxWidth<=0)return;
    const at=point3d(x,y);
    const width=Array.from(value).reduce((w,c)=>w+(c.charCodeAt(0)<128 ? .55 : 1),0)*height*1.46;
    dxf.addText(at,height,value,{
      layerName,horizontalAlignment,rotation,trueColor:trueColor(color),
      secondAlignmentPoint:horizontalAlignment?at:undefined,
      relativeXScaleFactor:Math.max(.01,Math.min(1,maxWidth/width)),
    });
  }
  return {path,text};
}

// Measure individual lines in the browser's actual paginated flow. A wrapped
// part name can cross several print lines, and each needs its own TEXT record.
function reportLines(root:HTMLElement,emit:(value:string,r:DOMRect,height:number,heading:boolean)=>void){
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),range=document.createRange();
  while(walker.nextNode()){
    const node=walker.currentNode as Text,el=node.parentElement!;
    if(!node.data.trim()||el.closest('svg,.lc-track'))continue;
    range.selectNodeContents(node);
    const rects=Array.from(range.getClientRects()).filter(r=>r.width>0&&r.height>0);
    if(!rects.length)continue;
    const height=parseFloat(getComputedStyle(el).fontSize)*.71;
    const heading=!!el.closest('h2,h3,.ns-brand,.ns-readings dd,.ns-bin-head');
    if(rects.length===1){
      emit(node.data,rects[0],height,heading);
      continue;
    }
    let line='',box:DOMRect|undefined,index=0;
    for(const c of node.data){
      range.setStart(node,index);
      index+=c.length;
      range.setEnd(node,index);
      const r=range.getBoundingClientRect();
      if(!r.height)continue;
      if(box&&Math.abs(box.top-r.top)>1){
        emit(line,box,height,heading);line='';box=undefined;
      }
      line+=c;
      box=box?new DOMRect(Math.min(box.left,r.left),box.top,
        Math.max(box.right,r.right)-Math.min(box.left,r.left),box.height):r;
    }
    if(box)emit(line,box,height,heading);
  }
}

function makeDrawing(paper:HTMLElement,source:ExcelSource,pages:number,title:string,year:CadVersion){
  const root=paper.querySelector<HTMLElement>('article.ns-report')!;
  const origin=paper.getBoundingClientRect();
  if(!root||!origin.width||!origin.height||pages<1)throw Error('无法读取打印预览，请重新打开预览。');
  const dxf=new DxfWriter();
  setDxfVersion(dxf,year);
  dxf.setUnits(Units.Millimeters);
  // The Windows Chinese DengXian font includes both Chinese and m²/m³.
  dxf.document.styleStandard.fontFileName='Deng.ttf';
  for(const [name,aci] of Object.entries(layers))dxf.addLayer(name,aci);
  const {path,text}=primitives(dxf);
  const model=drawModel(dxf,source,(s,x,y,h,w)=>text(s,[x,y],h,w,'MODEL_INFO'));
  if(model){
    const span=Math.max(model.maxX-model.minX,model.maxY-model.minY),h=span/55;
    const info=source.mode==='linear'?'长度 1:1 mm（条宽示意）':source.mode==='load'?'三维线框  1:1 mm':'1:1 mm';
    text(title+'    '+info,[model.minX,model.maxY+h],h,span,'MODEL_INFO');
    model.maxY+=2.5*h;
    model.maxX=Math.max(model.maxX,model.minX+span*.75);
  }

  // All geometry on MODEL_* remains in real millimetres. Only the A4 frames
  // are enlarged or reduced to fit beside it, at a convenient plotting scale.
  const cols=Math.min(pages,Math.ceil(Math.sqrt(pages*1.35))),rows=Math.ceil(pages/cols);
  const w=(cols-1)*224+210,h=(rows-1)*311+297;
  const ratio=model?Math.max((model.maxX-model.minX)/w,(model.maxY-model.minY)/h):1;
  const power=10**Math.floor(Math.log10(ratio));
  const scale=Number(([1,2,2.5,5,10].map(n=>n*power)
    .reduce((a,b)=>Math.abs(a-ratio)<=Math.abs(b-ratio)?a:b)).toPrecision(3));
  const left=model?model.maxX+24*scale:0;
  const top=model?(model.maxY+model.minY+h*scale)/2:h*scale;
  const unit=210/origin.width*scale,center=TextHorizontalAlignment.Center;
  function pagePoint(i:number,x:number,y:number):Point{
    return [left+(i%cols*224+x)*scale,top-(Math.floor(i/cols)*311+y)*scale];
  }
  function project([x,y]:Point):Point{
    const offset=(x-origin.left)/origin.width;
    const page=Math.max(0,Math.min(pages-1,Math.floor(offset)));
    return pagePoint(page,(offset-page)*210,(y-origin.top)*297/origin.height);
  }
  for(let i=0;i<pages;i++){
    const p=(x:number,y:number)=>pagePoint(i,x,y);
    path([p(0,0),p(210,0),p(210,297),p(0,297)],true,'REPORT_FRAME');
    path([p(12,284),p(198,284)],false,'REPORT_FRAME');
    text('Nest Studio',p(12,290),2.5*scale,50*scale,'REPORT_TITLE');
    text('A4    '+(scale>=1?'1:'+scale:Number((1/scale).toPrecision(4))+':1'),p(105,290),2.2*scale,45*scale,'REPORT_TEXT',center);
    text(`第 ${i+1} 页 / 共 ${pages} 页`,p(198,290),2.2*scale,60*scale,'REPORT_TEXT',TextHorizontalAlignment.Right);
  }
  const box=(r:DOMRect,layer:Layer,color?:string,fill?:string)=>{
    if(r.width<=0||r.height<=0)return;
    path([project([r.left,r.top]),project([r.right,r.top]),project([r.right,r.bottom]),
      project([r.left,r.bottom])],true,layer,color,fill);
  };
  root.querySelectorAll('th,td,.ns-readings>div,.lc-balance>div,.ns-bin-head,.lc-track').forEach(el=>
    box(el.getBoundingClientRect(),'REPORT_GRID'));
  const titleRect=root.querySelector('.ns-title')!.getBoundingClientRect();
  path([project([titleRect.left,titleRect.bottom]),project([titleRect.right,titleRect.bottom])],false,'REPORT_FRAME');
  const logo=root.querySelector('.ns-brand svg')!.getBoundingClientRect();
  box(logo,'REPORT_FRAME');
  text('N',project([logo.left+logo.width/2,logo.top+logo.height*.76]),logo.height*.54*unit,
    logo.width*unit,'REPORT_TITLE',center);
  // The on-screen ruler uses CSS pseudo-elements, which have no DOM boxes.
  root.querySelectorAll('.lc-scale').forEach(el=>{
    const r=el.getBoundingClientRect();
    if(!r.width)return;
    path([project([r.left,r.bottom]),project([r.right,r.bottom])],false,'REPORT_GRID');
    for(let i=0;i<=60;i++){
      const x=r.left+r.width*i/60;
      path([project([x,r.bottom]),project([x,r.bottom-(i%10===0?9:4)])],false,'REPORT_GRID');
    }
  });
  root.querySelectorAll('.lc-dot,.lc-legend i,.lc-track>div').forEach(el=>{
    const r=el.getBoundingClientRect(),segment=el.matches('.lc-segment');
    const fill=cssColor(el)??(el.matches('.lc-trim')?'#c5c9d0':el.matches('.lc-scrap')?'#d8e6d9':'#8797ab');
    box(r,'REPORT_FIGURE',segment?'#edf3fa':'#8190a3',fill);
    if(r.width<16||!el.closest('.lc-track'))return;
    const lines=Array.from(el.children).map(c=>c.textContent??'');
    lines.forEach((v,i)=>{
      const height=Math.min(7.6,(r.width-4)/Math.max(1,Array.from(v).length));
      if(height>=4)text(v,project([r.left+r.width/2,r.top+r.height*(i+.5)/lines.length+height*.46]),
        height*unit,(r.width-4)*unit,'REPORT_TEXT',center,0,segment?'#ffffff':'#24394e');
    });
  });
  drawFigures(root,{
    path:(points,closed,color,fill)=>path(points.map(project),closed,'REPORT_FIGURE',color,fill),
    text:(s,at,height,rotation)=>text(s,project(at),height*unit*.71,100*scale,'REPORT_TEXT',center,rotation),
  });
  reportLines(root,(value,r,height,heading)=>{
    const baseline=r.top+r.height/2+height*.47;
    text(value,project([r.left+r.width/2,baseline]),height*unit,r.width*unit,
      heading?'REPORT_TITLE':'REPORT_TEXT',center);
  });

  const x0=model?.minX??0,x1=left+w*scale;
  const y0=Math.min(model?.minY??top,top-h*scale),y1=Math.max(model?.maxY??top,top);
  dxf.setVariable('$EXTMIN',{10:x0,20:y0,30:0});
  dxf.setVariable('$EXTMAX',{10:x1,20:y1,30:model?.maxZ??0});
  Object.assign(dxf.modelSpace,{
    centerView:()=>point3d((x0+x1)/2,(y0+y1)/2),
    viewHeight:()=>Math.max(y1-y0,(x1-x0)/1.6)*1.12,
  });
  const data=dxf.stringify().replace(/\r?\n/g,'\r\n');
  return year==='2004'
    ?new Blob([encodeDxf2004(data)],{type:'application/dxf;charset=gbk'})
    :new Blob([data],{type:'application/dxf;charset=utf-8'});
}

// TextEncoder only writes UTF-8. For 2004, build the inverse Windows
// Chinese code page once from the browser's GBK decoder. Symbols outside
// that code page use DXF's Unicode escape, e.g. \U+00B3 for cubic metres.
let gbkBytes:Map<string,string>|undefined;
function encodeDxf2004(data:string){
  if(!gbkBytes){
    const decoder=new TextDecoder('gbk'),pair=new Uint8Array(2);
    const table=new Map<string,string>();
    for(let lead=0x81;lead<=0xfe;lead++){
      pair[0]=lead;
      for(let trail=0x40;trail<=0xfe;trail++){
        if(trail===0x7f)continue;
        pair[1]=trail;
        const character=decoder.decode(pair);
        if(character.length===1&&!/[\ue000-\uf8ff\ufffd]/.test(character)&&!table.has(character))
          table.set(character,String.fromCharCode(lead,trail));
      }
    }
    gbkBytes=table;
  }
  const table=gbkBytes;
  const binary=data.replace(/[^\x00-\x7f]/g,c=>table.get(c)??'\\U+'+c.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0'));
  const bytes=new Uint8Array(binary.length);
  for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
  return bytes;
}

export async function downloadReportCad(paper:HTMLElement,dialog:HTMLElement,source:ExcelSource,
  pages:number,title:string,project:string|undefined,format:'cad'|'dwg',signal:AbortSignal,
  year:CadVersion=format==='dwg'?'2013':'2007'){
  // Attach the snapshot at 100% zoom and first-column origin. Off-screen
  // columns still have layout boxes and SVG transformation matrices.
  Object.assign(paper.style,{position:'absolute',left:'0',top:'0',transform:'none',
    visibility:'hidden',pointerEvents:'none'});
  paper.querySelector<HTMLElement>('.ns-preview-columns')!.style.transform='none';
  paper.setAttribute('aria-hidden','true');
  dialog.append(paper);
  // DWG conversion always takes a UTF-8 2007 DXF as its intermediate file.
  let dxf:Blob;
  try{dxf=makeDrawing(paper,source,pages,title,format==='dwg'?'2007':year);}
  finally{paper.remove();}
  const report=format==='dwg'?await convertDwg('report',dxf,year,signal):dxf;
  if(signal.aborted)return;
  const link=document.createElement('a');
  const file=['Nest Studio',title,project].filter(Boolean).join('_')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,100).replace(/[. ]+$/,'');
  link.download=file+(format==='dwg'?'.dwg':'.dxf');
  link.href=URL.createObjectURL(report);
  try{link.click();}
  finally{window.setTimeout(()=>URL.revokeObjectURL(link.href),60000);}
}
