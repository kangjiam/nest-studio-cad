import {area,inside} from '../geometry/normalize';
import {baseArea, overlapArea, rectangle, supported, type Footprint} from './prism';
import type {Cargo, Placement} from './solver';

type Axis = 'x'|'y'|'z';
type Span = [number,number];
const extent = {x:'length',y:'width',z:'height'} as const;
const plane = {x:['y','z'],y:['x','z'],z:['x','y']} as const;

// A parallel pair reduces to one 2D intersection in the section plane.
function section(p:Placement,axis:Axis):Placement {
  if(axis==='z')return p;
  const [u,v]=plane[axis];
  return {...p,axis:undefined,x:p[u],y:p[v],length:p[extent[u]],width:p[extent[v]]};
}

// Small rectilinear sections are common in mixed loads. Partition each
// into disjoint rectangular strips once, including gaps in C and U parts.
type Rect=[number,number,number,number];
const strips=new WeakMap<Footprint,Rect[]|null>();
function rectangles(p:Placement):Rect[]|null {
  const ring=p.footprint;
  if(!ring)return [[0,0,p.length,p.width]];
  if(ring.length>32)return null;
  const cached=strips.get(ring);
  if(cached!==undefined)return cached;
  const vertical:[number,number,number][]=[];
  for(let i=0;i<ring.length;i++){
    const [x,y]=ring[i],[u,v]=ring[(i+1)%ring.length];
    if(y===v)continue;
    if(x!==u){strips.set(ring,null);return null;}
    vertical.push([x,Math.min(y,v),Math.max(y,v)]);
  }
  vertical.sort((a,b)=>a[0]-b[0]);
  const levels=[...new Set(ring.map(p=>p[1]))].sort((a,b)=>a-b);
  const result:Rect[]=[];
  for(let i=1;i<levels.length;i++){
    const lo=levels[i-1],hi=levels[i];
    let left:number|undefined;
    for(const [x,bottom,top] of vertical){
      if(top<=lo||bottom>=hi)continue;
      if(left===undefined)left=x;
      else{result.push([left,lo,x,hi]);left=undefined;}
    }
  }
  strips.set(ring,result);
  return result;
}

function contactArea(p:Placement,q:Placement):number {
  if(!p.footprint&&!q.footprint)return overlapArea(p,q);
  const a=rectangles(p), b=rectangles(q);
  if(!a||!b)return overlapArea(p,q);
  // Use the same origin in either argument order. For decimal steps,
  // (70.1 - 20) can round differently from 50.1.
  const x=Math.min(p.x,q.x),y=Math.min(p.y,q.y);
  const ax=p.x-x,ay=p.y-y,bx=q.x-x,by=q.y-y;
  let sum=0;
  for(const u of a)for(const v of b){
    const w=Math.min(ax+u[2],bx+v[2])-Math.max(ax+u[0],bx+v[0]);
    const h=Math.min(ay+u[3],by+v[3])-Math.max(ay+u[1],by+v[1]);
    if(w>0&&h>0)sum+=w*h;
  }
  return sum;
}

// Dense profiles often overlap by most of their area during the search.
// A vertex strictly inside is conclusive. Everything else still goes
// through exact clipping, including touching edges and tiny clearances.
function vertexInside(a:Placement,b:Placement):boolean {
  const ring=a.footprint??rectangle(a);
  const dx=a.x-b.x,dy=a.y-b.y,step=Math.ceil(ring.length/8);
  for(let i=0;i<ring.length;i+=step){
    const x=ring[i][0]+dx,y=ring[i][1]+dy;
    if(x>0&&x<b.length&&y>0&&y<b.width&&(!b.footprint||inside([x,y],b.footprint)))return true;
  }
  return false;
}

// For perpendicular sweeps, clip each profile to the other's extrusion
// interval. On the remaining common axis the projections may have gaps.
// A slice through the open strip either contains an edge inside the strip
// or spans the full strip. One midline scan accounts for the latter case.
function spans(p:Placement,q:Placement):Span[] {
  const axes=plane[p.axis??'z'], strip=q.axis??'z';
  const u=axes[0]===strip?0:1, v=1-u, common=axes[v];
  const lo=q[strip]-p[strip], hi=lo+q[extent[strip]];
  const origin=p[common];
  if(lo<=0&&hi>=p[extent[strip]])return [[origin,origin+p[extent[common]]]];
  const mid=(lo+hi)/2, cuts:number[]=[], result:Span[]=[];
  const ring=p.footprint!;
  for(let i=0;i<ring.length;i++){
    let a=ring[i], b=ring[(i+1)%ring.length];
    if(a[u]>b[u]){const swap=a;a=b;b=swap;}
    if(a[u]>=hi||b[u]<=lo)continue;
    // Divide last so integral profiles with complementary slopes agree
    // at contact, even if a fractional edge parameter rounds (e.g. 29/100).
    const at=(s:number)=>(a[v]*(b[u]-s)+b[v]*(s-a[u]))/(b[u]-a[u]);
    // Endpoints are evaluated directly so a shared edge stays a contact.
    const left=a[u]<lo?at(lo):a[v], right=b[u]>hi?at(hi):b[v];
    if(left!==right)result.push([origin+Math.min(left,right),origin+Math.max(left,right)]);
    if(a[u]<=mid&&mid<b[u])cuts.push(a[u]===mid?a[v]:at(mid));
  }
  cuts.sort((a,b)=>a-b);
  for(let i=1;i<cuts.length;i+=2){
    if(cuts[i]>cuts[i-1])result.push([origin+cuts[i-1],origin+cuts[i]]);
  }
  return result.sort((a,b)=>a[0]-b[0]);
}

/** Positive volume only. Coplanar faces and shared edges may touch. */
export function bodiesOverlap(a:Placement,b:Placement):boolean {
  if(a.x+a.length<=b.x||b.x+b.length<=a.x||
     a.y+a.width<=b.y||b.y+b.width<=a.y||
     a.z+a.height<=b.z||b.z+b.height<=a.z)return false;
  if(!a.footprint&&!b.footprint)return true;
  if(!a.footprint||!b.footprint||a.axis===b.axis){
    const axis=(a.footprint?a.axis:b.axis)??'z';
    const p=section(a,axis),q=section(b,axis);
    if((p.footprint?.length??0)+(q.footprint?.length??0)>24&&
       (vertexInside(p,q)||vertexInside(q,p)))return true;
    return contactArea(p,q)>0;
  }
  const left=spans(a,b), right=spans(b,a);
  for(let i=0,j=0;i<left.length&&j<right.length;){
    if(left[i][1]<=right[j][0])i++;
    else if(right[j][1]<=left[i][0])j++;
    else return true;
  }
  return false;
}

type Ledges = {tops:Map<number,Span[]>; bottoms:Map<number,Span[]>};
const cachedLedges=new WeakMap<Footprint,Ledges>();

// Each horizontal section edge sweeps a rectangular contact patch. Winding
// can reverse when changing reference planes; only outward normals count.
function ledges(ring:Footprint):Ledges {
  const cached=cachedLedges.get(ring);
  if(cached)return cached;
  const result:Ledges={tops:new Map(),bottoms:new Map()}, ccw=area(ring)>0;
  for(let i=0;i<ring.length;i++){
    const [u,z]=ring[i], [v,h]=ring[(i+1)%ring.length];
    if(z!==h||u===v)continue;
    const edge:Span=[Math.min(u,v),Math.max(u,v)];
    const faces=(u>v)===ccw?result.tops:result.bottoms;
    const row=faces.get(z);
    if(row)row.push(edge);
    else faces.set(z,[edge]);
  }
  cachedLedges.set(ring,result);
  return result;
}

export function supportLevels(p:Placement):number[] {
  if(!p.axis||!p.footprint)return [p.z+p.height];
  return [...ledges(p.footprint).tops.keys()].filter(Number.isInteger).map(z=>p.z+z).sort((a,b)=>a-b);
}

function patches(p:Placement,edges:Span[]):Placement[] {
  return edges.map(([lo,hi])=>({
    item:p.item,x:p.x+(p.axis==='y'?lo:0),y:p.y+(p.axis==='x'?lo:0),
    length:p.axis==='x'?p.length:hi-lo,width:p.axis==='y'?p.width:hi-lo,
    z:p.z,height:0
  }));
}

/** A no-stack face can meet an arch's ceiling even when both parts sit on
 * the floor. Check all downward faces, including non-integral ledge heights.
 * The caller decides which of the two parts prohibits stacking. */
export function blockedContact(above:Placement,below:Placement):boolean {
  if(above.z>below.z+below.height||above.z+above.height<=below.z||
     above.x>=below.x+below.length||below.x>=above.x+above.length||
     above.y>=below.y+below.width||below.y>=above.y+above.width)return false;
  const bottoms=above.axis&&above.footprint?ledges(above.footprint).bottoms:undefined;
  const tops=below.axis&&below.footprint?ledges(below.footprint).tops:undefined;
  const dz=above.z-below.z;
  if(!bottoms&&!tops)return dz===below.height&&contactArea(above,below)>0;
  if(!bottoms){
    const edges=tops!.get(dz);
    return !!edges&&patches(below,edges).some(t=>contactArea(above,t)>0);
  }
  if(!tops){
    const edges=bottoms.get(below.height-dz);
    return !!edges&&patches(above,edges).some(b=>contactArea(b,below)>0);
  }
  for(const [z,down] of bottoms){
    const target=z+dz;
    let up=tops.get(target);
    // Translating a fractional height can introduce a few ulps of error.
    if(!up&&!Number.isInteger(z)){
      const tol=4*Number.EPSILON*Math.max(1,z,Math.abs(dz));
      for(const [h,edges] of tops)if(Math.abs(h-target)<=tol){up=edges;break;}
    }
    if(!up)continue;
    const faces=patches(below,up);
    if(patches(above,down).some(b=>faces.some(t=>contactArea(b,t)>0)))return true;
  }
  return false;
}

/** Nearby bodies have already passed pairwise collision checks. Their
 * upward faces at one level thus have disjoint interiors and areas add. */
export function supportIssue(p:Placement,nearby:Placement[],items:Cargo[]):'blocked'|'unsupported'|undefined {
  if(p.z===0)return;
  const feet=p.axis&&p.footprint?patches(p,ledges(p.footprint).bottoms.get(0)??[]):[p];
  if(!feet.length)return 'unsupported';
  const covered=feet.map(()=>0);
  for(const q of nearby){
    if(q.z>=p.z||q.z+q.height<p.z||
       q.x>=p.x+p.length||p.x>=q.x+q.length||
       q.y>=p.y+p.width||p.y>=q.y+q.width)continue;
    let tops:Placement[];
    if(q.axis&&q.footprint){
      const edges=ledges(q.footprint).tops.get(p.z-q.z);
      if(!edges)continue;
      tops=patches(q,edges);
    }else if(q.z+q.height===p.z)tops=[q];
    else continue;
    for(const top of tops)for(let i=0;i<feet.length;i++){
      const contact=contactArea(feet[i],top);
      if(contact>0&&!items[q.item].stackable)return 'blocked';
      covered[i]+=contact;
    }
  }
  if(feet.some((foot,i)=>!supported(baseArea(foot),covered[i])))return 'unsupported';
}
