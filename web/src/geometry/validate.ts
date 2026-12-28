import polygonClipping from 'polygon-clipping';
import { LIMITS, POLICY, type Document, type Part, type Placement, type Point, type Result, type Ring, type Validation } from '../model';
import { area, bounds, intersects, normalizeDocument, normalizePart } from './normalize';

export type WorldPart = { partId: string; copyIndex: number; outer: Ring; holes: Ring[] };
export const transform = (ring: Ring, p: Placement): Ring => {
  const angle = p.angleDeg * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
  return ring.map(([x,y]) => [x*c-y*s+p.xMm, x*s+y*c+p.yMm]);
};
export function worldParts(doc: Document, result: Pick<Result,'placements'>): WorldPart[] {
  const parts = new Map(doc.parts.map(p => [p.id,p]));
  return result.placements.map(p => {
    const part = parts.get(p.partId);
    if (!part) throw Error(`找不到零件 ${p.partId}。`);
    return { partId: p.partId, copyIndex: p.copyIndex, outer: transform(part.outer,p), holes: part.holes.map(h=>transform(h,p)) };
  });
}
export function pointSegmentDistance(p: Point, a: Point, b: Point): number {
  const dx=b[0]-a[0], dy=b[1]-a[1], d=dx*dx+dy*dy;
  const t=d === 0 ? 0 : Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/d));
  return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
}
function distance(a: Ring,b: Ring): number {
  let min=Infinity;
  for(let i=0;i<a.length;i++) for(let j=0;j<b.length;j++) {
    const p=a[i],q=a[(i+1)%a.length],r=b[j],s=b[(j+1)%b.length];
    if(intersects(p,q,r,s)) return 0;
    min=Math.min(min,pointSegmentDistance(p,r,s),pointSegmentDistance(q,r,s),pointSegmentDistance(r,p,q),pointSegmentDistance(s,p,q));
  }
  return min;
}
export function validate(doc: Document, result: Result, serialized?: WorldPart[], requiredEdgeMm?:number): Validation {
  const v: Validation & {overlapAreaMm2:number;maxBoundaryViolationMm:number} = { status:'failed', overlapAreaMm2:0, maxBoundaryViolationMm:0, minClearanceMm:null, errors:[] };
  try {
    doc=normalizeDocument(doc);
    if(!Number.isFinite(result.usedLengthMm) || result.usedLengthMm<=0 || result.usedLengthMm>LIMITS.extent) throw Error('用料长度必须是有限正数，且不能超过 100,000 mm。');
    if(!Array.isArray(result.placements) || result.placements.length!==doc.parts.reduce((n,p)=>n+p.quantity,0)) throw Error('排样方案中的副本数量与需求数量不符。');
    const parts=new Map(doc.parts.map(p=>[p.id,p]));
    const seen=new Set<string>();
    for(const p of result.placements) {
      const part=parts.get(p.partId);
      if(!part || !Number.isInteger(p.copyIndex) || p.copyIndex<0 || p.copyIndex>=part.quantity) throw Error('未知的零件或副本序号。');
      if(Object.keys(p).some(k=>!['partId','copyIndex','xMm','yMm','angleDeg'].includes(k))) throw Error('排样位置仅支持旋转和平移。');
      if(![p.xMm,p.yMm,p.angleDeg].every(Number.isFinite)) throw Error('排样位置中的变换参数含有非有限数值。');
      const key=JSON.stringify([p.partId,p.copyIndex]);
      if(seen.has(key)) throw Error('排样方案中有重复的零件副本。');
      seen.add(key);
      if(part.rotations.kind==='discrete' && !part.rotations.degrees.some(a=>Math.abs(((p.angleDeg-a)%360+540)%360-180)<=POLICY.angleDeg)) throw Error(`零件“${part.name}”的旋转角度不在允许范围内。`);
    }
    const expected=worldParts(doc,result),world=serialized ?? expected;
    const edge=requiredEdgeMm??(doc.settings.algorithm && doc.settings.algorithm!=='sparrow'?doc.settings.clearanceMm:0);
    if(world.length!==result.placements.length) throw Error('导出文件中的轮廓数量与排样方案不一致。');
    const boxes=world.map((p,i)=>{
      const original=parts.get(p.partId);
      if(!original || p.partId!==result.placements[i].partId || p.copyIndex!==result.placements[i].copyIndex || p.holes.length!==original.holes.length) throw Error('导出文件中的零件或孔洞标识与排样方案不一致。');
      if(serialized) {
        const expectedRings=[expected[i].outer,...expected[i].holes];
        if([p.outer,...p.holes].some((ring,j)=>ring.length!==expectedRings[j].length||ring.some((point,k)=>point.length!==2||point.some((coordinate,axis)=>coordinate!==expectedRings[j][k][axis]))))throw Error('导出轮廓与原始零件旋转、平移后的轮廓不一致。');
      }
      normalizePart({...original,outer:p.outer,holes:p.holes});
      const b=bounds(p.outer);
      v.maxBoundaryViolationMm=Math.max(v.maxBoundaryViolationMm,edge-b[0],edge-b[1],b[2]+edge-result.usedLengthMm,b[3]+edge-doc.settings.materialWidthMm);
      return b;
    });
    if(v.maxBoundaryViolationMm>POLICY.linearMm) v.errors.push(`超出材料允许范围 ${v.maxBoundaryViolationMm} mm。`);
    let operations=0;
    for(let i=0;i<world.length;i++) for(let j=0;j<i;j++) {
      const a=boxes[i],b=boxes[j];
      const boxDistance=Math.hypot(Math.max(0,a[0]-b[2],b[0]-a[2]),Math.max(0,a[1]-b[3],b[1]-a[3]));
      if(boxDistance===0) {
        const clipped=polygonClipping.intersection([world[i].outer],[world[j].outer]);
        const overlap=clipped.reduce((total,poly)=>total+Math.abs(area(poly[0]))-poly.slice(1).reduce((n,h)=>n+Math.abs(area(h)),0),0);
        if(!Number.isFinite(overlap)) throw Error('无法计算有效的相交面积。');
        v.overlapAreaMm2=Math.max(v.overlapAreaMm2,overlap);
        if(overlap>POLICY.overlapMm2 && v.errors.length<20) v.errors.push(`第 ${j+1} 件与第 ${i+1} 件零件的重叠面积为 ${overlap} mm²。`);
      }
      if(doc.settings.clearanceMm>0 && (v.minClearanceMm===null || boxDistance<v.minClearanceMm)) {
        operations+=world[i].outer.length*world[j].outer.length;
        if(operations>50_000_000) throw Error('间距校验的线段数量超过上限，请减少顶点或零件数量。');
        const gap=distance(world[i].outer,world[j].outer);
        if(!Number.isFinite(gap)) throw Error('无法计算有效的零件间距。');
        v.minClearanceMm=Math.min(v.minClearanceMm ?? Infinity,gap);
      }
    }
    if(v.minClearanceMm!==null && v.minClearanceMm+POLICY.linearMm<doc.settings.clearanceMm) v.errors.push(`最小零件间距为 ${v.minClearanceMm} mm，要求至少 ${doc.settings.clearanceMm} mm。`);
    v.status=v.errors.length?'failed':'passed';
  } catch(error) { v.errors.push(error instanceof Error?error.message:String(error)); }
  return v;
}
export const netArea = (part: Part) => Math.abs(area(part.outer))-part.holes.reduce((n,h)=>n+Math.abs(area(h)),0);
