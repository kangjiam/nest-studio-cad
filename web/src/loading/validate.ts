import type {Cargo, LoadInput, LoadPlan, Placement, Size} from './solver';
import {baseArea, checkFootprint, overlapArea, orientPrism, prismFrame, sameBase, supported} from './prism';
import {blockedContact, bodiesOverlap, supportIssue} from './sideContact';
import {axesText,validRotation} from './orientation';

const object = (value:unknown) => !!value && typeof value==='object' && !Array.isArray(value);
const natural = (value:number) => Number.isSafeInteger(value) && value>=0;
const dimension = (n:number) => Number.isInteger(n) && n>=1 && n<=100_000;
const size = (s:Size) => dimension(s.length) && dimension(s.width) && dimension(s.height);

// Match the directions independently of the solver. Prefer the original axes
// for equal sides, then the horizontal turn, then the remaining permutations.
const axes = [
  ['length','width','height'], ['width','length','height'],
  ['length','height','width'], ['height','length','width'],
  ['width','height','length'], ['height','width','length'],
] as const;
const label={length:'长',width:'宽',height:'高'};
export function placedAxes(cargo:Cargo, placement:Size & {turn?:number}):string|undefined {
  if(!validRotation(cargo))return;
  if(cargo.footprint){
    const turn=placement.turn;
    const count=cargo.rotation==='fixed'?1:cargo.rotation==='upright'?4:24;
    if(turn===undefined||!Number.isInteger(turn)||turn<0||turn>=count||
      (cargo.rotation==='manual'&&turn!==cargo.manualTurn))return;
    const frame=prismFrame(cargo,turn);
    if(placement.axis!==frame.axis||placement.height!==frame.height||
        placement.length!==frame.length||placement.width!==frame.width)return;
    if(cargo.rotation==='manual')return axesText(turn);
    const label=['水平','倒置','侧放 +X','侧放 -X','侧放 +Y','侧放 -Y'][Math.floor(turn/4)];
    return label+' '+(turn%4*90)+'°';
  }
  if(placement.footprint!==undefined||placement.turn!==undefined||placement.axis!==undefined)return;
  const count=cargo.rotation==='fixed'?1:cargo.rotation==='upright'?2:6;
  for(let i=0;i<count;i++){
    const [x,y,z]=axes[i];
    if(cargo[x]===placement.length && cargo[y]===placement.width && cargo[z]===placement.height)
      return [label[x],label[y],label[z]].join('×');
  }
}

function checkPosition(bin:Placement[], index:number, items:Cargo[], title:string,withSides:boolean){
  const p=bin[index];
  let support=0;
  const nearby:Placement[]=[];
  for(let j=0;j<index;j++){
    const q=bin[j];
    const dx=Math.min(p.x+p.length,q.x+q.length)-Math.max(p.x,q.x);
    const dy=Math.min(p.y+p.width,q.y+q.width)-Math.max(p.y,q.y);
    if(dx<=0 || dy<=0) continue;
    const top=q.z+q.height;
    if(top<p.z||q.z>p.z+p.height)continue;
    if(withSides){
      if(p.z<top&&bodiesOverlap(p,q))throw Error(`${title}与第 ${j+1} 件货物重叠。`);
      if((p.axis||q.axis)&&((!items[q.item].stackable&&blockedContact(p,q))||
         (!items[p.item].stackable&&blockedContact(q,p))))throw Error(title+'与禁止堆叠的货物顶面接触。');
      if(q.z<=p.z)nearby.push(q);
      continue;
    }
    if(q.z===p.z+p.height)continue;
    const area=p.footprint||q.footprint?overlapArea(p,q):dx*dy;
    if(!area)continue;
    if(p.z<top && q.z<p.z+p.height) throw Error(`${title}与第 ${j+1} 件货物重叠。`);
    if(top!==p.z) continue;
    if(!items[q.item].stackable) throw Error(`${title}压在第 ${j+1} 件货物上，该货物顶面禁止堆叠。`);
    // Previous boxes are disjoint, so faces at the same height cannot overlap.
    support+=area;
  }
  const issue=withSides?supportIssue(p,nearby,items):undefined;
  if(issue==='blocked')throw Error(title+'压在禁止堆叠的货物上。');
  if(issue==='unsupported'||(!withSides&&p.z>0 && !supported(baseArea(p),support)))
    throw Error(title+'的底面未得到完整支撑，请检查位置和装载顺序。');
}

/** Validate untrusted saved plans as well as newly solved ones, in loading order. */
export function checkLoadPlan(input:LoadInput, plan:LoadPlan):void {
  if(!object(input)||!object(input.bin)||!size(input.bin)) throw Error('容器长、宽、高须为 1 至 100,000 mm 的整数。');
  const {bin,items,goal}=input;
  if(bin.footprint!==undefined||bin.axis!==undefined)throw Error('容器必须是长方体。');
  if(bin.limit!==null && (!natural(bin.limit)||bin.limit===0||bin.limit>1000))
    throw Error('容器数量须为 1 至 1,000 的整数或不限。');
  if(bin.capacity!==null && (!natural(bin.capacity)||bin.capacity===0||bin.capacity>1_000_000_000_000))
    throw Error('单箱载重上限须大于 0 且不超过 1,000,000,000 kg，或选择不限。');
  if(goal!=='count'&&goal!=='volume') throw Error('装载目标无效。');
  if(!Array.isArray(items)||!items.length||items.length>100) throw Error('请填写 1 至 100 种货物。');
  const missing:number[]=[];
  let total=0;
  for(const item of items){
    const title=`第 ${missing.length+1} 种货物`;
    if(!object(item)||!size(item)) throw Error(title+'的长、宽、高须为 1 至 100,000 mm 的整数。');
    if(!natural(item.quantity)||!item.quantity) throw Error(title+'的数量须为正整数。');
    if(!natural(item.weight)||item.weight>1_000_000_000) throw Error(title+'的单重须在 0 至 1,000,000 kg 之间，最多 3 位小数。');
    if(item.priority!==undefined&&typeof item.priority!=='boolean')throw Error(title+'的优先装载设置无效。');
    if(!validRotation(item)||typeof item.stackable!=='boolean')
      throw Error(title+'的旋转或堆叠设置无效。');
    if(item.axis!==undefined)throw Error(title+'的原始截面必须位于水平面内。');
    if(item.footprint!==undefined){
      checkFootprint(item.footprint,item.length,item.width);
    }
    total+=item.quantity;
    if(total>1000) throw Error('货物总数不能超过 1,000 件。');
    missing.push(item.quantity);
  }
  if(!object(plan)||!Array.isArray(plan.bins)||!Array.isArray(plan.unplaced)||plan.unplaced.length!==items.length)
    throw Error('装载方案格式无效，请检查分箱和未装数量。');
  if(plan.bins.length>(bin.limit??Infinity)) throw Error('所用容器数量超出库存。');
  if(plan.bins.length>total) throw Error('容器数量超过货物总数。');
  for(let b=0;b<plan.bins.length;b++){
    const placements=plan.bins[b];
    if(!Array.isArray(placements)||!placements.length||placements.length>total)
      throw Error(`第 ${b+1} 箱的装载明细为空或数量无效。`);
    let weight=0,withSides=false;
    for(let i=0;i<placements.length;i++){
      const p=placements[i], title=`第 ${b+1} 箱第 ${i+1} 件货物`;
      if(!object(p)||!natural(p.item)||p.item>=items.length) throw Error(title+'的货物编号无效。');
      if(p.locked!==undefined&&typeof p.locked!=='boolean')throw Error(title+'的位置锁定设置无效。');
      const item=items[p.item];
      if(--missing[p.item]<0) throw Error(title+'超出该种货物的需求数量。');
      if(!size(p)||!placedAxes(item,p)) throw Error(title+'的尺寸或朝向不符合旋转限制。');
      if(item.footprint&&(!Array.isArray(p.footprint)||!sameBase(orientPrism(item,p.turn!).footprint,p.footprint)))
        throw Error(title+'的底面轮廓与货物或方向不符。');
      if(!natural(p.x)||!natural(p.y)||!natural(p.z)) throw Error(title+'的起点坐标须为非负整数毫米。');
      if(p.x>bin.length-p.length||p.y>bin.width-p.width||p.z>bin.height-p.height)
        throw Error(title+'超出容器边界。');
      weight+=item.weight;
      if(bin.capacity!==null&&weight>bin.capacity) throw Error(title+'使本箱超出载重上限。');
      withSides=withSides||p.axis!==undefined;
      checkPosition(placements,i,items,title,withSides);
    }
  }
  for(let i=0;i<missing.length;i++){
    if(plan.unplaced[i]!==missing[i]) throw Error(`第 ${i+1} 种货物的未装数量与装载明细不一致。`);
  }
}
