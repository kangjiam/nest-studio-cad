import {LWPolylineFlags,point2d,point3d,type DxfWriter} from '@tarikjabiri/dxf';
import {documentPlacements} from '../geometry/placements';
import {worldParts} from '../geometry/validate';
import {segments} from '../linear/model';
import type {Size} from '../loading/solver';
import {endRings} from '../loading/prismMesh';
import type {Ring} from '../model';
import type {ExcelSource} from './reportExcel';

type Extents={minX:number;minY:number;maxX:number;maxY:number;maxZ:number};
type Label=(value:string,x:number,y:number,height:number,maxWidth:number)=>void;
const colors=[150,4,30,94,174,6,14,84,214,54];
const color=(i:number)=>colors[i%colors.length];

// All model coordinates are millimetres. The caller positions the separate
// report sheets using these bounds, including the reserved space for labels.
export function drawModel(dxf:DxfWriter,source:ExcelSource,label:Label):Extents|undefined{
  const box:Extents={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity,maxZ:0};
  function include(x:number,y:number,z=0){
    if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))throw Error('DXF 模型坐标无效。');
    box.minX=Math.min(box.minX,x);box.minY=Math.min(box.minY,y);
    box.maxX=Math.max(box.maxX,x);box.maxY=Math.max(box.maxY,y);
    box.maxZ=Math.max(box.maxZ,z);
  }
  function note(text:string,x:number,y:number,h:number,width:number){
    label(text,x,y,h,width);
    include(x,y-.3*h);include(x+width,y+1.25*h);
  }
  function outline(layerName:string,ring:Ring,colorNumber?:number){
    if(ring.length<3)throw Error('DXF 模型轮廓无效。');
    const vertices=ring.map(([x,y])=>{include(x,y);return {point:point2d(x,y)};});
    dxf.addLWPolyline(vertices,{layerName,colorNumber,flags:LWPolylineFlags.Closed});
  }
  function rectangle(layer:string,left:number,right:number,bottom:number,top:number,aci?:number){
    if(right>left&&top>bottom)outline(layer,[[left,bottom],[right,bottom],[right,top],[left,top]],aci);
  }
  function wireframe(layerName:string,x:number,y:number,z:number,size:Size,colorNumber?:number){
    const {length,width,height}=size;
    include(x,y,z);include(x+length,y+width,z+height);
    if(size.footprint){
      const [lower,upper]=endRings(size,x,y,z).map(ring=>ring.map(pt=>point3d(...pt)));
      const options={layerName,colorNumber};
      for(let i=0;i<lower.length;i++){
        const next=(i+1)%lower.length;
        dxf.addLine(lower[i],lower[next],options);
        dxf.addLine(upper[i],upper[next],options);
        dxf.addLine(lower[i],upper[i],options);
      }
      return;
    }
    // The three bits select each corner's X, Y and Z endpoint. Flip one
    // unset bit for each edge so every prism has exactly twelve 3D lines.
    const corners=Array.from({length:8},(_,i)=>point3d(
      x+((i&1)?length:0),y+((i&2)?width:0),z+((i&4)?height:0)));
    for(let i=0;i<8;i++)for(const axis of [1,2,4]){
      if(!(i&axis))dxf.addLine(corners[i],corners[i|axis],{layerName,colorNumber});
    }
  }

  if(source.mode==='linear'){
    const {input,plan,labels}=source.layout;
    if(!plan.bars.length)return;
    dxf.addLayer('MODEL_STOCK',8);
    dxf.addLayer('MODEL_PARTS',4);
    dxf.addLayer('MODEL_KERF',1);
    dxf.addLayer('MODEL_TRIM',9);
    dxf.addLayer('MODEL_REMAINDER',3);
    // Keep integer micrometres right up to each X endpoint. Only the
    // transverse strip height and row spacing are schematic.
    const longest=plan.bars.reduce((v,b)=>Math.max(v,input.stocks[b.stock].length),0)/1000;
    const h=longest/90;
    plan.bars.forEach((bar,i)=>{
      const size=input.stocks[bar.stock].length,end=size-input.trimEnd;
      const y=(plan.bars.length-1-i)*6*h,low=y+.3*h,high=y+2.7*h;
      const strip=(layer:string,left:number,right:number,aci?:number)=>
        rectangle(layer,left/1000,right/1000,low,high,aci);
      rectangle('MODEL_STOCK',0,size/1000,y,y+3*h);
      strip('MODEL_TRIM',0,input.trimStart);
      for(const piece of segments(input,bar)){
        strip('MODEL_PARTS',piece.start,piece.end,color(piece.part));
        const width=piece.length/1000,pad=.18*h;
        // Keep the cutting outline clear on very short parts. The printed
        // table still identifies every piece and its exact endpoints.
        if(width>=2*h){
          const lengthText=String(width),name=labels[piece.part];
          const line=width>=h*(lengthText.length*.55+name.length+1)?name+'  '+lengthText:lengthText;
          label(line,piece.start/1000+pad,y+1.1*h,.8*h,width-2*pad);
        }
        if(!piece.cut)continue;
        if(piece.loss>0)strip('MODEL_KERF',piece.end,piece.end+piece.loss);
        else{
          const x=piece.end/1000;
          dxf.addLine(point3d(x,y),point3d(x,y+3*h),{layerName:'MODEL_KERF'});
        }
      }
      strip('MODEL_REMAINDER',end-bar.remainder,end);
      strip('MODEL_TRIM',end,size);
      const id=String(i+1).padStart(2,'0');
      note(`料号 ${id}   长度 ${size/1000} mm   ${bar.pieces.length} 件   ${bar.cuts} 刀   余料 ${bar.remainder/1000} mm`,
        0,y+3.8*h,h,longest);
    });
  }else if(source.mode==='sheet'){
    const {doc,result,used,passed,checked,running}=source;
    const parts=worldParts(doc,result??{placements:documentPlacements(doc)});
    const length=used??result?.usedLengthMm,width=doc.settings.materialWidthMm;
    const hasSheet=length!==undefined&&Number.isFinite(length)&&length>0&&Number.isFinite(width)&&width>0;
    if(!parts.length&&!hasSheet)return;
    dxf.addLayer('MODEL_SHEET',8);
    dxf.addLayer('MODEL_PARTS',7);
    dxf.addLayer('MODEL_HOLES',4);
    if(hasSheet)rectangle('MODEL_SHEET',0,length,0,width);
    for(const part of parts){
      outline('MODEL_PARTS',part.outer);
      for(const hole of part.holes)outline('MODEL_HOLES',hole);
    }
    const span=Math.max(box.maxX-box.minX,box.maxY-box.minY);
    const h=span/70;
    const status=passed?'几何校验通过':checked||result?.validation.status==='failed'
      ?'未通过几何校验，仅供核对':'待校验，仅供核对';
    note([result?'算法排样':'手动排布',status,running?'正在搜索，方案可能变化':'',
      hasSheet?`${length} × ${width} mm`:'未确定材料边界'].filter(Boolean).join('   '),
      box.minX,box.maxY+h,h,span);
  }else{
    const {input:{bin},plan}=source.layout;
    if(!plan.bins.length)return;
    dxf.addLayer('MODEL_BIN',8);
    dxf.addLayer('MODEL_CARGO',4);
    const h=Math.max(bin.length,bin.width)/55;
    const labelWidth=Math.max(bin.length,40*h);
    plan.bins.forEach((boxes,i)=>{
      const offset=i*(labelWidth+4*h);
      wireframe('MODEL_BIN',offset,0,0,bin);
      for(const b of boxes)wireframe('MODEL_CARGO',offset+b.x,b.y,b.z,b,color(b.item));
      note(`第 ${i+1} 箱   ${bin.length} × ${bin.width} × ${bin.height} mm   ${boxes.length} 件`,
        offset,bin.width+h,h,labelWidth);
    });
  }
  return box;
}
