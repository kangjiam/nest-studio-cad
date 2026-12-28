import {ellipse} from '../geometry/flatten';
import {bounds} from '../geometry/normalize';
import {newPart, type Part, type Ring, type RotationRule} from '../model';
import type {CargoRow} from '../loading/csv';
import {isTurn} from '../loading/orientation';

type Shape={kind:'circle';x:number;y:number;r:number}|{kind:'poly';pts:Ring;free?:boolean};
export type Sketch={
  name:string; qty:number; outer:Shape; holes:Shape[]; rotation:string;
  height:number; weight:number; stack:boolean; manualTurn?:number; priority?:boolean;
};

function ring(shape:Shape):Ring {
  if(shape.kind==='poly')return shape.pts;
  const {x,y,r}=shape;
  const pts:Ring=[[x+r,y]];
  // Retain all four cardinal points so that a specified diameter is exact.
  for(let i=0;i<4;i++)ellipse([x,y],[r,0],[0,r],i*Math.PI/2,Math.PI/2,.01,pts);
  pts.pop();
  return pts;
}

function partRotations(label:string):RotationRule{
  if(label==='自由旋转')return {kind:'continuous'};
  const degrees=label==='每 90°'?[0,90,180,270]:label==='每 180°'?[0,180]:[0];
  return {kind:'discrete',degrees};
}

// Send ordinary parts to the existing normalization and preparation worker.
// All rings must move together, so that holes keep their exact offsets.
export function sketchPart(sketch:Sketch):Part{
  const outline=ring(sketch.outer);
  const [x,y]=bounds(outline);
  const local=(pts:Ring):Ring=>pts.map(([a,b])=>[a-x,b-y]);
  const part=newPart(local(outline),sketch.name.trim());
  part.quantity=sketch.qty;
  part.rotations=partRotations(sketch.rotation);
  part.holes=sketch.holes.map(hole=>local(ring(hole)));
  if(sketch.outer.kind==='circle'||sketch.holes.some(h=>h.kind==='circle'))part.approximationToleranceMm=.01;
  return part;
}

export function rectangularProfile(points:Ring){
  if(points.length!==4)return false;
  const [x,y,right,back]=bounds(points);
  return points.every(([u,v],i)=>{
    const next=points[(i+1)%4];
    return (u===next[0]||v===next[1])&&(u===x||u===right)&&(v===y||v===back);
  });
}

export function sketchCargo(sketch:Sketch):CargoRow{
  if(sketch.outer.kind!=='poly'||sketch.holes.length)throw Error('请绘制一个不带内孔的货物底面。');
  const points=sketch.outer.pts;
  if(points.length<3||points.length>500)throw Error('货物底面需要 3 至 500 个顶点。');
  const [x,y,right,back]=bounds(points);
  const length=Math.round(right-x),width=Math.round(back-y);
  if(!length||!width||Math.abs(length-(right-x))>1e-6||Math.abs(width-(back-y))>1e-6)
    throw Error('请将货物的长和宽设为整数毫米。');
  const box=rectangularProfile(points);
  const row:CargoRow={
    name:sketch.name.trim(),quantity:String(sketch.qty),length:String(length),width:String(width),
    height:String(sketch.height),weight:String(sketch.weight),stackable:sketch.stack,...(sketch.priority?{priority:true}:{}),
    rotation:sketch.rotation==='固定方向'?'fixed':(sketch.rotation==='任意直角旋转'||sketch.rotation==='自由旋转')?'free':'upright',
  };
  if(!box)row.footprint=points.map(([a,b])=>[a-x,b-y]);
  if(sketch.rotation==='手动旋转'){
    if(box||!isTurn(sketch.manualTurn))throw Error('请检查异形货物的手动旋转方向。');
    row.rotation='manual';
    row.manualTurn=sketch.manualTurn;
  }
  return row;
}
