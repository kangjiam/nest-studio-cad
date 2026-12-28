import type {Placement,Size} from './solver';
import {movement,type Axis,type Problem} from './manualPlan';
import {supportLevels} from './sideContact';

export type Preview={p:Placement;issue?:Problem;hint:string};
const span={x:'length',y:'width',z:'height'} as const;
type Motion=ReturnType<typeof movement>;

// Distances scale with the view. Each axis snaps independently, so a
// corner can simultaneously meet a wall and the edge of another carton.
export function snapMove(bin:Size,motion:Motion,raw:Placement,axes:readonly Axis[],
  scale:number,snap:boolean,settle:boolean):Preview{
  const p={...raw};
  const hints:string[]=[];
  for(const a of axes){
    const key=span[a];
    const target=p[a];
    p[a]=Math.round(target);
    if(!snap)continue;
    const radius=Math.min(10/scale,bin[key]*.06);
    let distance=radius,tag='';
    const take=(value:number,name:string)=>{
      const d=Math.abs(value-target);
      if(value<0||value+p[key]>bin[key]||d>distance||(tag&&d===distance))return;
      p[a]=value;distance=d;tag=name;
    };
    take(0,a==='z'?'箱底':'箱壁');
    take(bin[key]-p[key],a==='z'?'箱顶':'箱壁');
    for(const q of motion.neighbors){
      if(a==='z'){
        if(q.x>=p.x+p.length||p.x>=q.x+q.length||q.y>=p.y+p.width||p.y>=q.y+q.width)continue;
        for(const level of supportLevels(q))take(level,'顶面');
        take(q.z-p.height,'底面');
        continue;
      }
      const b=a==='x'?'y':'x';
      if(p[b]>q[b]+q[span[b]]+radius||p[b]+p[span[b]]+radius<q[b])continue;
      if(!settle&&(q.z+q.height<p.z||p.z+p.height<q.z))continue;
      take(q[a]+q[key],'贴边');take(q[a]-p[key],'贴边');
      take(q[a],'对齐');take(q[a]+q[key]-p[key],'对齐');
    }
    if(tag)hints.push(a.toUpperCase()+' '+tag);
  }
  const issue=motion.issue(p);
  // Near a notch, the closest envelope edge may point into solid material.
  // Keep any compatible alignments before trying a different height.
  if(snap&&issue){
    const changed=axes.filter(a=>p[a]!==Math.round(raw[a]));
    const alternatives=changed.map(a=>[a]);
    if(changed.length>1)alternatives.push(changed);
    for(const release of alternatives){
      const loose={...p};
      for(const a of release)loose[a]=Math.round(raw[a]);
      if(!motion.issue(loose)){
        const kept=hints.filter(h=>!release.some(a=>h.startsWith(a.toUpperCase()+' ')));
        return {p:loose,hint:kept.join(' · ')||'按当前位置放置'};
      }
    }
  }
  if(snap&&settle&&!axes.includes('z')&&issue){
    // A floor is always a candidate. Higher planes come from true upward
    // faces, not the bounding top of a curved profile.
    const heights=motion.levels.filter(z=>z!==p.z&&z+p.height<=bin.height)
      .sort((a,b)=>Math.abs(p.z-a)-Math.abs(p.z-b)||a-b);
    for(const z of heights){
      const placed={...p,z};
      if(!motion.issue(placed)){
        hints.push(z?'贴合顶面':'落到箱底');
        return {p:placed,hint:hints.join(' · ')};
      }
    }
  }
  return {p,issue,hint:hints.join(' · ')};
}
