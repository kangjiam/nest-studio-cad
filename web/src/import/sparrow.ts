import { DEFAULT_SETTINGS, newPart, type Document, type Part, type Ring } from '../model';
import { bounds, normalizeDocument, normalizeRing } from '../geometry/normalize';

export type ImportReview = { document: Document; warnings: string[]; replace: boolean; issues?:string[]; layers?:string[]; result?:import('../model').Result };
export function record(value: unknown): Record<string,unknown> {
  if(!value || typeof value!=='object' || Array.isArray(value)) throw Error('此处需要 JSON 对象。');
  return value as Record<string,unknown>;
}
export function number(value: unknown): number {
  if(typeof value!=='number' || !Number.isFinite(value)) throw Error('此处需要有限数。');
  return value;
}
export function localize(part: Part): Part {
  const [x,y]=bounds(part.outer);
  const shift=(ring: Ring): Ring=>ring.map(p=>[p[0]-x,p[1]-y]);
  return {...part,outer:shift(part.outer),holes:part.holes.map(shift)};
}
export function importSparrow(text: string,fileName: string,scale: number): ImportReview {
  if(!Number.isFinite(scale) || scale<=0) throw Error('每个单位对应的毫米数必须大于零。');
  const input=record(JSON.parse(text));
  if(typeof input.name!=='string' || !Array.isArray(input.items) || input.items.length>500) throw Error('需要包含 name 和 items 字段的 sparrow ExtSPInstance 数据。');
  const ids=new Set<number>();
  const parts=input.items.map((raw,index)=>{
    const item=record(raw),shape=record(item.shape),id=number(item.id);
    if(!Number.isSafeInteger(id) || id<0 || ids.has(id)) throw Error('sparrow 零件 ID 必须是互不重复的非负安全整数。');
    ids.add(id);
    let outer: Ring,holes: Ring[]=[];
    const scaled=(ring: unknown): Ring=>normalizeRing(ring).map(p=>[p[0]*scale,p[1]*scale]);
    if(shape.type==='simple_polygon') outer=scaled(shape.data);
    else if(shape.type==='polygon') {
      const data=record(shape.data);
      outer=scaled(data.outer);
      if(data.inner!==undefined && !Array.isArray(data.inner)) throw Error('多边形的内轮廓必须用数组表示。');
      holes=((data.inner ?? []) as unknown[]).map(scaled);
    } else if(shape.type==='rectangle') {
      const d=record(shape.data),x=number(d.x_min),y=number(d.y_min),w=number(d.width),h=number(d.height);
      if(w<=0 || h<=0) throw Error('矩形的宽和高必须大于零。');
      outer=scaled([[x,y],[x+w,y],[x+w,y+h],[x,y+h]]);
    } else throw Error(`零件 ${id} 的类型 ${String(shape.type)} 不受支持。拆分 JSON 中互不相连的轮廓会改变需求数量。`);
    const orientations=item.allowed_orientations;
    if(orientations!==undefined && orientations!==null && (!Array.isArray(orientations) || !orientations.length || !orientations.every(a=>typeof a==='number' && Number.isFinite(a)))) throw Error(`零件 ${id} 的 allowed_orientations 必须包含至少一个角度。如需自由旋转，请省略此字段。`);
    return localize({...newPart(outer,`零件 ${id}`),holes,quantity:number(item.demand),
      source:{format:'sparrow',fileName,entityId:String(id)},
      rotations: orientations==null?{kind:'continuous'}:{kind:'discrete',degrees:orientations as number[]},
      preparationPosition:[index*50,0]});
  });
  return {document:normalizeDocument({name:input.name,parts,settings:{...DEFAULT_SETTINGS,materialWidthMm:number(input.strip_height)*scale}}),
    replace:false,warnings:[...(input.solution!==undefined?['已忽略原文件中的排样方案，暂不支持在已有方案上继续求解。']:[]),
      `每个坐标单位对应 ${scale} mm。基准数据的坐标本身没有指定实际加工单位。`,
      ...(parts.some(p=>p.holes.length)?['已保留孔洞，暂不支持在孔内排样。']:[])]};
}
export function solverInput(doc: Document): string {
  if(!doc.parts.some(part=>part.quantity>0))throw Error('排样前请至少添加 1 件零件。');
  return JSON.stringify({name:doc.name,strip_height:doc.settings.materialWidthMm,items:doc.parts.filter(part=>part.quantity>0).map((p,id)=>({
    id,demand:p.quantity,allowed_orientations:p.rotations.kind==='continuous'?undefined:p.rotations.degrees,
    shape:{type:'simple_polygon',data:p.outer},
  }))});
}
