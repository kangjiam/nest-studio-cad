import { orient2d } from 'robust-predicates';
import { isAlgorithm } from '../algorithms';
import { LIMITS, type Document, type Point, type Ring, type Part, type Placement } from '../model';

export const area = (ring: Ring) => ring.reduce((sum, p, i) => {
  const q = ring[(i + 1) % ring.length]; return sum + p[0] * q[1] - q[0] * p[1];
}, 0) / 2;
export const bounds = (ring: Ring) => ring.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
export const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
const orient = (a: Point, b: Point, c: Point) => orient2d(...a, ...b, ...c);
const on = (a: Point, b: Point, p: Point) => orient(a,b,p) === 0 && p[0] >= Math.min(a[0],b[0]) && p[0] <= Math.max(a[0],b[0]) && p[1] >= Math.min(a[1],b[1]) && p[1] <= Math.max(a[1],b[1]);
export function intersects(a: Point, b: Point, c: Point, d: Point) {
  // Strict separation only: touching boxes still reach the robust orientation tests.
  if(Math.max(a[0],b[0])<Math.min(c[0],d[0]) || Math.max(c[0],d[0])<Math.min(a[0],b[0])
    || Math.max(a[1],b[1])<Math.min(c[1],d[1]) || Math.max(c[1],d[1])<Math.min(a[1],b[1]))return false;
  const x = orient(a,b,c), y = orient(a,b,d), z = orient(c,d,a), w = orient(c,d,b);
  return (Math.sign(x) !== Math.sign(y) && x !== 0 && y !== 0 && Math.sign(z) !== Math.sign(w) && z !== 0 && w !== 0) || on(a,b,c) || on(a,b,d) || on(c,d,a) || on(c,d,b);
}
export function inside(p: Point, ring: Ring): boolean {
  let result = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (on(a,b,p)) return false;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0]-a[0]) * (p[1]-a[1]) / (b[1]-a[1]) + a[0]) result = !result;
  }
  return result;
}
export function ringCrosses(a: Ring, b: Ring) {
  const aa = bounds(a), bb = bounds(b);
  if (aa[2] < bb[0] || bb[2] < aa[0] || aa[3] < bb[1] || bb[3] < aa[1]) return false;
  return a.some((p,i) => b.some((q,j) => intersects(p,a[(i+1)%a.length],q,b[(j+1)%b.length])));
}
export function normalizeRing(value: unknown): Ring {
  if (!Array.isArray(value) || value.length > LIMITS.verticesPerPart + 1) throw Error('轮廓必须用数组表示，顶点不能超过 5,000 个。');
  const ring: Ring = [];
  for (const p of value) {
    if (!Array.isArray(p) || p.length !== 2 || !p.every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= LIMITS.extent)) throw Error('坐标必须是有限数，绝对值不能超过 100,000 mm。');
    if (!ring.length || !same(ring[ring.length-1], p as Point)) ring.push(p as Point);
  }
  if (ring.length && same(ring[0],ring[ring.length-1])) ring.pop();
  if (ring.length < 3 || Math.abs(area(ring)) <= 1e-10) throw Error('轮廓少于 3 个顶点或面积过小。');
  for(let i=0;i<ring.length;i++) {
    const a=ring[(i+ring.length-1)%ring.length],b=ring[i],c=ring[(i+1)%ring.length];
    if(orient(a,b,c)===0 && (b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])<0) throw Error('轮廓在相邻边处折返重叠。');
  }
  // ponytail: O(n²) validation is bounded at 5,000 vertices and runs in a worker;
  // replace with a sweep line if measured import latency requires it.
  for (let i=0;i<ring.length;i++) for (let j=i+1;j<ring.length;j++) {
    if (j === i+1 || (i === 0 && j === ring.length-1)) continue;
    if (intersects(ring[i],ring[(i+1)%ring.length],ring[j],ring[(j+1)%ring.length])) throw Error('轮廓存在自相交或重复边。');
  }
  return area(ring) < 0 ? ring.reverse() : ring;
}
export function normalizePart(part: Part): Part {
  if (typeof part.id !== 'string' || !part.id || typeof part.name !== 'string' || !part.source || !['svg','dxf','sparrow','drawn'].includes(part.source.format)) throw Error('零件标识或来源信息无效。');
  if (!Number.isInteger(part.quantity) || part.quantity < 0 || part.quantity > LIMITS.copies) throw Error('数量必须是 0 到 500 之间的整数。');
  if (!Number.isFinite(part.approximationToleranceMm) || part.approximationToleranceMm < 0 || part.approximationToleranceMm > 100) throw Error('拟合公差无效。');
  if (!Array.isArray(part.preparationPosition) || part.preparationPosition.length !== 2 || !part.preparationPosition.every(Number.isFinite)) throw Error('排样前的零件位置无效。');
  if (!part.rotations || (part.rotations.kind !== 'continuous' && (part.rotations.kind !== 'discrete' || !Array.isArray(part.rotations.degrees) || !part.rotations.degrees.length || !part.rotations.degrees.every(Number.isFinite)))) throw Error('离散旋转至少需要一个角度，且所有角度都必须是有限数。');
  const outer = normalizeRing(part.outer);
  if (!Array.isArray(part.holes)) throw Error('孔洞必须用数组表示。');
  const holes = part.holes.map(normalizeRing);
  if (outer.length + holes.reduce((n,h) => n+h.length,0) > LIMITS.verticesPerPart) throw Error('零件的顶点总数超过 5,000 个，包含孔洞顶点。');
  for (let i=0;i<holes.length;i++) {
    if (!inside(holes[i][0],outer) || ringCrosses(outer,holes[i])) throw Error('孔洞必须完全位于外轮廓内部，且不能接触外轮廓。');
    for(let j=0;j<i;j++) if (ringCrosses(holes[i],holes[j]) || inside(holes[i][0],holes[j]) || inside(holes[j][0],holes[i])) throw Error('孔洞之间存在重叠或包含关系。');
  }
  return { ...part, outer, holes: holes.map(h => [...h].reverse()) };
}
export function scalePart(part:Part,factor:number):Part {
  if(!Number.isFinite(factor)||factor<=0)throw Error('缩放比例必须是有限正数。');
  const scale=(ring:Ring):Ring=>ring.map(([x,y])=>[x*factor,y*factor]);
  return normalizePart({...part,outer:scale(part.outer),holes:part.holes.map(scale),approximationToleranceMm:part.approximationToleranceMm*factor});
}
export function normalizeDocument(doc: Document, allowEmpty=false): Document {
  if (typeof doc.name !== 'string' || !doc.name.trim() || !Array.isArray(doc.parts) || (!allowEmpty&&!doc.parts.length) || doc.parts.length > 500) throw Error('项目需要包含 1 至 500 种零件。');
  const s = doc.settings;
  if (!s || !Number.isFinite(s.materialWidthMm) || s.materialWidthMm <= 0 || s.materialWidthMm > LIMITS.extent || !Number.isFinite(s.clearanceMm) || s.clearanceMm < 0 || s.clearanceMm >= s.materialWidthMm || (s.timeLimitSeconds!==null && ![10,30,60,120,300,600].includes(s.timeLimitSeconds))) throw Error('材料幅宽、零件间距或排样时限无效。');
  if(s.solverPreset!==undefined&&!['standard','fast'].includes(s.solverPreset))throw Error('求解器预设无效。');
  if(s.algorithm!==undefined&&!isAlgorithm(s.algorithm))throw Error('无法识别排样算法。');
  const parts = doc.parts.map(normalizePart);
  if (new Set(parts.map(p=>p.id)).size !== parts.length) throw Error('零件 ID 不能重复。');
  if (parts.reduce((n,p)=>n+p.quantity,0) > LIMITS.copies || parts.reduce((n,p)=>n+p.quantity*(p.outer.length+p.holes.reduce((m,h)=>m+h.length,0)),0) > LIMITS.verticesTotal) throw Error('项目超过 500 件零件，或按数量展开后顶点总数超过 100,000 个。');
  if (doc.placements !== undefined) {
    if (!Array.isArray(doc.placements)) throw Error('排样位置必须用数组表示。');
    const ids = new Set(parts.map(p=>p.id)), seen = new Set<string>();
    for (const placement of doc.placements as Placement[]) {
      if (!placement || typeof placement.partId !== 'string' || !ids.has(placement.partId)
        || !Number.isInteger(placement.copyIndex) || placement.copyIndex < 0
        || !Number.isFinite(placement.xMm) || !Number.isFinite(placement.yMm)
        || Math.abs(placement.xMm) > LIMITS.extent || Math.abs(placement.yMm) > LIMITS.extent
        || !Number.isFinite(placement.angleDeg)) throw Error('副本位置无效。');
      const part = parts.find(p=>p.id===placement.partId)!;
      if (placement.copyIndex >= part.quantity) throw Error('副本序号超出该零件的数量范围。');
      const key = `${placement.partId}:${placement.copyIndex}`;
      if (seen.has(key)) throw Error('同一副本只能记录一个位置。');
      seen.add(key);
    }
  }
  return { ...doc, parts };
}
