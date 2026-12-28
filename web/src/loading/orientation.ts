import type {Rotation} from './solver';

export type Axis='X'|'Y'|'Z';
export type RotationChoice={rotation:Rotation; manualTurn?:number};
export const rotationText={fixed:'固定方向',upright:'仅水平旋转',free:'任意直角旋转',manual:'手动旋转'} as const;

// Each value is the signed world axis of an original local axis. These
// six bases have the same extrusion order as orientPrism (+Z,-Z,+X,-X,+Y,-Y).
// A quarter turn in the original XY plane maps [u,v,w] to [v,-u,w].
type Basis=[number,number,number];
const bases:Basis[]=[];
for(const [u,v,w] of [[1,2,3],[1,-2,-3],[2,3,1],[2,-3,-1],[1,-3,2],[1,3,-2]]){
  bases.push([u,v,w],[v,-u,w],[-u,-v,w],[-v,u,w]);
}
const positive:Record<Axis,Basis>={X:[1,3,-2],Y:[-3,2,1],Z:[2,-1,3]};

export function isTurn(value:unknown):value is number {
  return typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<bases.length;
}
function basis(turn:number){
  if(!isTurn(turn))throw Error('手动旋转的方向无效。');
  return bases[turn];
}

// Compose on the left: buttons always turn about the container axes, even
// if a previous turn has already tipped the original extrusion sideways.
export function quarterTurn(turn:number,axis:Axis):number {
  const move=positive[axis];
  const after=basis(turn).map(n=>Math.sign(n)*move[Math.abs(n)-1]);
  const next=bases.findIndex(b=>b.every((v,i)=>v===after[i]));
  if(next<0)throw Error('旋转轴无效。');
  return next;
}

export function axesText(turn:number):string {
  return basis(turn).map((n,i)=>'长宽高'[i]+(n<0?'-':'+')+'XYZ'[Math.abs(n)-1]).join(' ');
}

export function rotationLabel(choice:RotationChoice){
  return choice.rotation==='manual'?'手动旋转 '+axesText(choice.manualTurn!):rotationText[choice.rotation];
}

export function validRotation(r:RotationChoice&{footprint?:unknown}){
  if(r.rotation==='manual')return Array.isArray(r.footprint)&&isTurn(r.manualTurn);
  return r.manualTurn===undefined&&(r.rotation==='fixed'||r.rotation==='upright'||r.rotation==='free');
}

export function withRotation<T extends RotationChoice>(row:T,rotation:Rotation,turn=0):T{
  const next={...row,rotation};
  if(rotation==='manual')next.manualTurn=turn;
  else delete next.manualTurn;
  return next;
}
