import {prismVolume} from './prism';
import {directions,flatBase} from './directions';
import {solvePrisms} from './prismSolver';

/** Lengths are integer millimetres, weights are integer grams. */
export type Rotation = 'fixed' | 'upright' | 'free' | 'manual';
// The section is local to the placement's minimum corner, in mm.
// Absent axis = XY section swept along Z (including all input cargo).
// X uses a YZ section, Y an XZ section. Dimensions are world-axis extents.
export type Size = {length: number; width: number; height: number; footprint?: [number,number][]; axis?:'x'|'y'};
export type Cargo = Size & {
  quantity: number; weight: number; rotation: Rotation; manualTurn?: number; stackable: boolean; priority?: boolean;
};
export type LoadInput = {
  bin: Size & {limit: number | null; capacity: number | null};
  items: Cargo[];
  goal: 'count' | 'volume';
};
// turn encodes a rigid orientation. See orientPrism for its stable file encoding.
export type Placement = Size & {item: number; x: number; y: number; z: number; turn?: number; locked?:boolean};
export type LoadPlan = {bins: Placement[][]; unplaced: number[]};

type Rect = {x: number; y: number; right: number; back: number};
type Box = {
  planes: Map<number, Rect[]>;
  cargo: Placement[];
  weight: number;
  volume: number;
};
type Kind = {
  id: number; cargo: Cargo; sizes: Size[]; volume: number;
  minBase: number; maxBase: number; minHeight: number; pressure: number;
};
export type Rule = 'low' | 'tight' | 'tile' | 'wall' | 'layer' | 'row' | 'plane' | 'tower' | 'high';

const volume = (s: Size) => s.length * s.width * s.height;
const contains = (a: Rect, b: Rect) =>
  a.x <= b.x && a.y <= b.y && a.right >= b.right && a.back >= b.back;

// At each height, rectangles cover only free, fully supporting surface.
// They may overlap each other. Subtract every placement from ALL intersecting
// rectangles, so a later placement can never occupy the same footprint.
function insert(rects: Rect[], r: Rect) {
  for (const other of rects) if (contains(other, r)) return false;
  for (let i = rects.length - 1; i >= 0; i--) {
    if (contains(r, rects[i])) {
      rects[i] = rects[rects.length - 1];
      rects.pop();
    }
  }
  rects.push(r);
  return true;
}

function subtract(rects: Rect[], p: Rect): Rect[] {
  const kept: Rect[] = [], strips: Rect[] = [];
  for (const r of rects) {
    if (p.right <= r.x || p.x >= r.right || p.back <= r.y || p.y >= r.back) {
      kept.push(r);
      continue;
    }
    if (r.x < p.x) strips.push({...r, right: p.x});
    if (r.y < p.y) strips.push({...r, back: p.y});
    if (r.right > p.right) strips.push({...r, x: p.right});
    if (r.back > p.back) strips.push({...r, y: p.back});
  }
  for (const r of strips) insert(kept, r);
  return kept;
}

// Join adjacent top faces only across the interval they share. For example,
// an L-shaped surface cannot support a box over its missing corner.
function addTop(rects: Rect[], top: Rect) {
  const pending = [top];
  // Bound extra combinations on fragmented layers. Every original face
  // remains covered even if we omit some possible spanning rectangles.
  for (let i = 0; i < pending.length; i++) {
    const a = pending[i];
    if (!insert(rects, a)) continue;
    for (const b of rects) {
      if (pending.length >= 96) break;
      if (a === b) continue;
      const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
      const right = Math.min(a.right, b.right), back = Math.min(a.back, b.back);
      if (x > right || y > back) continue;
      if (y < back && ((a.x < b.x && a.right < b.right) || (b.x < a.x && b.right < a.right))) {
        pending.push({x: Math.min(a.x, b.x), right: Math.max(a.right, b.right), y, back});
      }
      if (x < right && ((a.y < b.y && a.back < b.back) || (b.y < a.y && b.back < a.back))) {
        pending.push({y: Math.min(a.y, b.y), back: Math.max(a.back, b.back), x, right});
      }
    }
  }
}

function emptyBox(bin: Size): Box {
  const floor = {x: 0, y: 0, right: bin.length, back: bin.width};
  return {cargo: [], planes: new Map([[0, [floor]]]), weight: 0, volume: 0};
}

function place(box: Box, kind: Kind, p: Placement, height: number) {
  const footprint = {x: p.x, y: p.y, right: p.x + p.length, back: p.y + p.width};
  const rest = subtract(box.planes.get(p.z)!, footprint);
  if (rest.length) box.planes.set(p.z, rest);
  else box.planes.delete(p.z);
  const top = p.z + p.height;
  if (kind.cargo.stackable && !p.footprint && top < height) {
    const rects = box.planes.get(top)?.slice() ?? [];
    addTop(rects, footprint);
    box.planes.set(top, rects);
  }
  box.cargo.push(p);
  box.volume += kind.volume;
  box.weight += kind.cargo.weight;
}

function precedes(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

function choose(box: Box, kind: Kind, bin: Size, rule: Rule) {
  let best: Placement | undefined, score: number[] = [];
  for (const [z, rects] of box.planes) {
    const height = bin.height - z;
    for (const r of rects) {
      const length = r.right - r.x, width = r.back - r.y;
      if (length * width < kind.minBase) continue;
      for (const size of kind.sizes) {
        const dx = length - size.length, dy = width - size.width;
        if (dx < 0 || dy < 0 || size.height > height || (z && size.axis && !flatBase(size))) continue;
        const edge = Math.min(dx, dy), far = Math.max(dx, dy), top = z + size.height;
        let next: number[];
        switch (rule) {
          case 'tower': next = [-z, edge, far, r.x, r.y, top]; break;
          case 'row': next = [r.x + size.length, r.y + size.width, top, edge]; break;
          case 'plane': next = [z, r.x, r.y, edge, far, top]; break;
          case 'high': next = [-z, r.y, r.x, edge, far]; break;
          case 'low': next = [top, z, edge, far, r.y, r.x]; break;
          case 'tight': next = [edge, far, top, z, r.y, r.x]; break;
          case 'wall': next = [r.y + size.width, r.x + size.length, top, edge]; break;
          case 'layer': next = [z, r.y, r.x, edge, far, top]; break;
          case 'tile': {
            const layers = kind.cargo.stackable ? Math.floor(height / size.height) : 1;
            const tiles = Math.floor(length / size.length) * Math.floor(width / size.width) * layers;
            next = [-tiles, top, edge, far, r.y, r.x];
            break;
          }
        }
        if (!best || precedes(next, score)) {
          score = next;
          best = {item: kind.id, ...size, x: r.x, y: r.y, z};
        }
      }
    }
  }
  return best;
}

const fits = (box: Box, k: Kind, capacity: number, space: number) =>
    box.weight + k.cargo.weight <= capacity && box.volume + k.volume <= space && box.planes.size > 0;

type Batch = {kind?: Kind; quantity:number; rule:Rule};
// A fixed cargo may be supported by more than one box. Build every
// existing top plane before clipping the shadows of all higher objects.
// The prism solver separately considers recesses, steps and overhangs.
function anchoredBox(input:LoadInput,cargo:Placement[]):Box{
  const box=emptyBox(input.bin);
  box.cargo=cargo.slice();
  for(const p of cargo){
    const type=input.items[p.item],z=p.z+p.height;
    box.weight+=type.weight;
    box.volume+=prismVolume(type);
    if(!p.footprint&&type.stackable&&z<input.bin.height){
      const rects=box.planes.get(z)??[];
      addTop(rects,{x:p.x,y:p.y,right:p.x+p.length,back:p.y+p.width});
      box.planes.set(z,rects);
    }
  }
  for(const [z,faces] of box.planes){
    let free=faces;
    for(const p of cargo)if(p.z+p.height>z&&free.length)
      free=subtract(free,{x:p.x,y:p.y,right:p.x+p.length,back:p.y+p.width});
    if(free.length)box.planes.set(z,free);
    else box.planes.delete(z);
  }
  return box;
}

function packBatches(input:LoadInput,order:Batch[],seeds:Box[]=[]) {
    const {bin}=input;
    const capacity=bin.capacity??Infinity,limit=bin.limit??Infinity,space=volume(bin);
    const demand=input.items.map(s=>s.quantity);
    // place() replaces plane entries; never mutate the template's arrays.
    const boxes:Box[]=seeds.map(b=>({...b,planes:new Map(b.planes),cargo:b.cargo.slice()}));
    const left=demand.slice();
    for(const b of boxes)for(const p of b.cargo)left[p.item]--;
    for (const {kind, rule, quantity} of order) {
      if (!kind) continue;
      const remaining = Math.max(0,left[kind.id] - quantity);
      let i = 0;
      while (left[kind.id] > remaining) {
        while (i < boxes.length) {
          const box = boxes[i];
          const p = fits(box, kind, capacity, space) && choose(box, kind, bin, rule);
          if (p) { place(box, kind, p, bin.height); left[kind.id]--; break; }
          i++;
        }
        if (i < boxes.length) continue;
        if (i >= limit) break;
        const box = emptyBox(bin);
        const p = choose(box, kind, bin, rule)!;
        place(box, kind, p, bin.height);
        boxes.push(box);
        left[kind.id]--;
      }
    }
    return {boxes,left};
}

// For global search keep a conservative envelope around each prism. A
// box beneath the envelope supports all its feet. We never use the empty
// corners of a prism's bounding rectangle as an upper support surface.
export type Run = {id:number; quantity:number; rule:Rule};
export function shelfPlanner(input:LoadInput,anchors:Placement[][]=[]) {
  // Start the rectangular search at the nearest corner to the first
  // anchor in each box. Only reflect envelope coordinates. The actual
  // section and signed orientation of every part stay unchanged.
  const origins=anchors.map(load=>{
    const p=load.find(p=>p.locked)??load[0];
    return {flipX:p&&2*p.x+p.length>input.bin.length,flipY:p&&2*p.y+p.width>input.bin.width};
  });
  function mapBox(load:Placement[],b:number){
    const o=origins[b];
    if(!o?.flipX&&!o?.flipY)return load;
    return load.map(p=>({...p,x:o.flipX?input.bin.length-p.length-p.x:p.x,
      y:o.flipY?input.bin.width-p.width-p.y:p.y}));
  }
  const seeds=anchors.map((load,b)=>anchoredBox(input,mapBox(load,b)));
  const kinds=input.items.map((cargo,id):Kind|undefined=>{
    if(cargo.weight>(input.bin.capacity??Infinity))return;
    const sizes = directions(cargo,input.bin);
    if(!sizes.length)return;
    const bases=sizes.map(s=>s.length*s.width);
    const minBase=Math.min(...bases),maxBase=Math.max(...bases);
    return {id,cargo,sizes,minBase,maxBase,minHeight:volume(cargo)/maxBase,volume:volume(cargo),pressure:0};
  });
  return (runs:Run[]):LoadPlan=>{
    const {boxes,left}=packBatches(input,runs.map(r=>({...r,kind:kinds[r.id]})),seeds);
    return {bins:boxes.map((b,i)=>mapBox(b.cargo,i)),unplaced:left};
  };
}

// Stable ordering for an incumbent and arbitrary complete or partial plans.
// Use the original section volume, even when the trial reserved a full box.
export function planGrader(input:LoadInput){
  const volumes=input.items.map(prismVolume);
  return (plan:LoadPlan)=>{
    let count=0,preferred=0,volume=0,height=0;
    for(const [i,item] of input.items.entries()){
      const placed=item.quantity-plan.unplaced[i];
      if(item.priority)preferred+=placed;
      count+=placed;volume+=placed*volumes[i];
    }
    for(const box of plan.bins){
      let h=0;
      for(const p of box)h=Math.max(h,p.z+p.height);
      height+=h;
    }
    const bins=plan.bins.length;
    return {count,preferred,volume,bins,
      rank:[preferred,input.goal==='count'?count:volume,-bins,count,volume,-height]};
  };
}

export const outranks=(candidate:number[],best:number[])=>precedes(best,candidate);

function mixedLoad(input:LoadInput,update?:(plan:LoadPlan)=>void){
  let best=solvePrisms(input,solveLoad,undefined,update);
  if(!input.items.some(s=>s.priority)||!best.unplaced.some(Boolean))return best;
  // A marked prism can break up a regular carton grid. Try a few cheap
  // supported-layer plans in addition to the ordinary contour search.
  const trial=shelfPlanner(input),grade=planGrader(input);
  const ids=input.items.map((s,i)=>i).sort((a,b)=>
    Number(!!input.items[b].priority)-Number(!!input.items[a].priority));
  const rules:Rule[]=['wall','tight','tile','layer','tower','low'];
  for(const rule of rules){
    const candidate=trial(ids.map(id=>({id,quantity:input.items[id].quantity,rule})));
    if(outranks(grade(candidate).rank,grade(best).rank))best=candidate;
  }
  return best;
}

type Grade = {preferred: number; count: number; volume: bigint; bins: number; moment: number; height: number};

export function solveLoad(input: LoadInput,update?:(plan:LoadPlan)=>void): LoadPlan {
  const {bin, items, goal} = input;
  if (items.some(item => item.footprint !== undefined)) return mixedLoad(input,update);
  if (items.some(item=>item.rotation==='manual'||item.manualTurn!==undefined))
    throw Error('手动旋转只适用于异形货物。');
  const limit = bin.limit ?? Infinity, capacity = bin.capacity ?? Infinity;
  const space = volume(bin), floor = bin.length * bin.width;
  const kinds: Kind[] = [];
  let eligible = 0, totalWeight = 0, totalVolume = 0n, topArea = 0;
  for (const [id, cargo] of items.entries()) {
    const sizes = directions(cargo, bin);
    if (!sizes.length || cargo.weight > capacity || !cargo.quantity) continue;
    const bases = sizes.map(s => s.length * s.width);
    const minBase = Math.min(...bases), maxBase = Math.max(...bases), v = volume(cargo);
    // A non-stackable item consumes its horizontal area all the way to the ceiling.
    const pressure = Math.max(v / space, cargo.weight ? cargo.weight / capacity : 0, cargo.stackable ? 0 : minBase / floor);
    kinds.push({id, cargo, sizes, volume: v, minBase, maxBase, minHeight: v / maxBase, pressure});
    eligible += cargo.quantity;
    totalWeight += cargo.quantity * cargo.weight;
    totalVolume += BigInt(v) * BigInt(cargo.quantity);
    if (!cargo.stackable) topArea += minBase * cargo.quantity;
  }
  const demand = items.map(item => item.quantity);
  let plan: LoadPlan = {bins: [], unplaced: demand.slice()};
  if (!eligible || !limit) return plan;
  const lowerBound = Math.max(totalWeight ? Math.ceil(totalWeight / capacity) : 0, Math.ceil(topArea / floor),
    Number((totalVolume + BigInt(space) - 1n) / BigInt(space)));
  let best: Grade = {preferred: 0, count: 0, volume: 0n, bins: 0, moment: 0, height: 0};
  function better(g: Grade) {
    if (g.preferred !== best.preferred) return g.preferred > best.preferred;
    if (goal === 'count' && g.count !== best.count) return g.count > best.count;
    if (goal === 'volume' && g.volume !== best.volume) return g.volume > best.volume;
    if (g.bins !== best.bins) return g.bins < best.bins;
    if (g.count !== best.count) return g.count > best.count;
    if (g.volume !== best.volume) return g.volume > best.volume;
    return g.moment < best.moment || (g.moment === best.moment && g.height < best.height);
  }
  function consider(boxes: Box[], left: number[]) {
    const grade: Grade = {preferred: 0, count: 0, volume: 0n, bins: boxes.length, moment: 0, height: 0};
    for (const box of boxes) {
      grade.count += box.cargo.length;
      // A single container fits within Number's exact integer range, a fleet may not.
      grade.volume += BigInt(box.volume);
      let height = 0;
      for (const p of box.cargo) {
        if (items[p.item].priority) grade.preferred++;
        grade.moment += (2 * p.z + p.height) * (totalWeight ? items[p.item].weight : volume(p));
        height = Math.max(height, p.z + p.height);
      }
      grade.height += height;
    }
    if (!better(grade)) return;
    best = grade;
    plan = {bins: boxes.map(b => b.cargo.slice()), unplaced: left.slice()};
    update?.(plan);
  }
  // Vary the loading order and the orientation/position criterion independently.
  // Within each run, fill existing containers before opening another one.
  const tried = new Set<string>();
  const marked = (a: Kind, b: Kind) => Number(!!b.cargo.priority) - Number(!!a.cargo.priority);
  function pack(rule: Rule, compare: (a: Kind, b: Kind) => number, reserve = true) {
    const order = kinds.slice().sort((a, b) => (reserve && marked(a, b)) || compare(a, b));
    const key = rule + ':' + order.map(k => k.id).join(',');
    if (tried.has(key)) return;
    tried.add(key);
    const {boxes, left} = packBatches(input, order.map(kind => ({kind, rule, quantity: kind.cargo.quantity})));
    consider(boxes, left);
  }
  const supports = (a: Kind, b: Kind) => Number(b.cargo.stackable) - Number(a.cargo.stackable);
  const large = (a: Kind, b: Kind) => b.volume - a.volume || b.cargo.weight - a.cargo.weight;
  const broad = (a: Kind, b: Kind) => supports(a, b) || b.maxBase - a.maxBase || large(a, b);
  const heavy = (a: Kind, b: Kind) => supports(a, b) || b.cargo.weight - a.cargo.weight || large(a, b);
  const priority = (a: Kind, b: Kind) => goal === 'count'
    ? a.pressure - b.pressure || a.volume - b.volume || supports(a, b)
    : b.volume / b.pressure - a.volume / a.pressure || large(a, b);
  pack('low', broad);
  pack('tight', (a, b) => supports(a, b) || large(a, b));
  pack('tight', (a, b) => supports(a, b) || b.minHeight - a.minHeight || large(a, b));
  pack('tile', broad);
  pack('wall', heavy);
  pack('layer', heavy);
  pack('low', heavy);
  pack('tile', priority);
  pack('tight', goal === 'volume' ? large : (a, b) => a.volume - b.volume || supports(a, b));
  if (bin.capacity !== null) {
    pack('low', (a, b) => a.cargo.weight - b.cargo.weight || supports(a, b) || large(a, b));
    pack('tight', (a, b) => b.cargo.weight - a.cargo.weight || broad(a, b));
  }

  // Sometimes a priority item needs an ordinary one underneath it.
  if (kinds.some(k => k.cargo.priority)) {
    pack('low', broad, false);
    pack('layer', (a,b) => supports(a,b) || marked(a,b) || broad(a,b), false);
  }

  // For small hard orders explore alternate item sequences and corners.
  // This is a bounded search, so an incomplete plan is not proof of infeasibility.
  const settled = () => best.count === eligible && best.bins === lowerBound;
  if (eligible > 14 || settled()) return plan;
  const boxes: Box[] = [], left = demand.slice(), seen = new Set<string>();
  let budget = 12_000;
  const order = kinds.slice().sort((a, b) => marked(a, b) || supports(a, b) || priority(a, b));
  function search() {
    if (budget <= 0 || settled()) return;
    budget--;
    const key = boxes.map(box => box.cargo.map(p =>
      [p.item, p.x, p.y, p.z, p.length, p.width].join(',')).sort().join(';')).sort().join('|');
    if (seen.has(key)) return;
    seen.add(key);
    consider(boxes, left);
    for (const kind of order) {
      if (!left[kind.id]) continue;
      for (let i = 0; i <= boxes.length; i++) {
        const existing = boxes[i];
        if (!existing && (i >= limit || (best.count === eligible && i + 1 >= best.bins))) break;
        const box = existing ?? emptyBox(bin);
        if (!fits(box, kind, capacity, space)) continue;
        for (const [z, rects] of box.planes) for (const r of rects) for (const s of kind.sizes) {
          if (z + s.height > bin.height || r.x + s.length > r.right || r.y + s.width > r.back) continue;
          const xs = existing && r.x + s.length < r.right ? [r.x, r.right - s.length] : [r.x];
          const ys = existing && r.y + s.width < r.back ? [r.y, r.back - s.width] : [r.y];
          for (const x of xs) for (const y of ys) {
            if (!budget || settled()) return;
            const next = {...box, planes: new Map(box.planes), cargo: box.cargo.slice()};
            place(next, kind, {item: kind.id, ...s, x, y, z}, bin.height);
            boxes[i] = next;
            left[kind.id]--;
            search();
            left[kind.id]++;
            if (existing) boxes[i] = existing;
            else boxes.pop();
          }
        }
      }
    }
  }
  search();
  return plan;
}
