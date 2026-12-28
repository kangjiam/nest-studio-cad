// Browser port of the project's 2D-Irregular-Packing-Algorithm adapter.
// BottomLeftFill / NFPAssistant (c) Sean Yang and Prinway, MIT. See legal/.
import {hull,rotate,box,area,angles} from './polygons.js';
const S=100000;
const points=ring=>ring.map(([X,Y])=>({X,Y}));
const tuples=ring=>ring.map(({X,Y})=>[X,Y]);
const rectangle=(a,b,c,d)=>[{X:a,Y:b},{X:c,Y:b},{X:c,Y:d},{X:a,Y:d}];
function pairHull(a,b){
  const n=a.length,m=b.length,out=[];
  for(let i=0,j=0;i<n||j<m;){
    const [x,y]=a[i%n],[u,v]=b[j%m];
    out.push({X:x+u,Y:y+v});
    const [x2,y2]=a[(i+1)%n],[u2,v2]=b[(j+1)%m];
    const cross=(x2-x)*(v2-v)-(y2-y)*(u2-u);
    const ni=i<n&&(j===m||cross>=0),nj=j<m&&(i===n||cross<=0);
    if(ni)i++;if(nj)j++;
  }
  return out;
}

export function bottomLeft(job,send,C){
  const {settings,parts}=job,gap=Math.ceil(settings.clearanceMm*S),width=settings.materialWidthMm;
  const until=performance.now()+settings.timeLimitSeconds*1000;
  const timeout={};
  const check=()=>{if(performance.now()>until)throw timeout;};
  let seed=1,key=0,best=Infinity;
  for(const ch of job.seed)seed=Math.imul(seed^ch.charCodeAt(0),16777619);
  const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const runBoolean=(a,b,type)=>{
    const op=new C.Clipper(),result=new C.Paths(),fill=C.PolyFillType.pftNonZero;
    op.AddPaths(a,C.PolyType.ptSubject,true);
    if(b.length)op.AddPaths(b,C.PolyType.ptClip,true);
    if(!op.Execute(type,result,fill,fill))throw Error('轮廓布尔运算失败。');
    return result;
  };
  const external=path=>C.Clipper.Orientation(path);
  function cover(ring,h,depth=0){
    const total=area(ring);
    if(depth>=2||total>=area(h)*.965)return [h];
    const path=points(ring);
    if(!external(path))path.reverse();
    let pivot,largest=0;
    const index=new Map(path.map(({X,Y},i)=>[X+','+Y,i]));
    for(let i=0;i<h.length;i++){
      const a=h[i],b=h[(i+1)%h.length],start=index.get(a.join(','));
      let end=index.get(b.join(','));
      if(end<=start)end+=path.length;
      for(let j=start+1;j<end;j++){
        const q=path[j%path.length];
        const d=(b[0]-a[0])*(q.Y-a[1])-(b[1]-a[1])*(q.X-a[0]);
        if(d>largest){largest=d;pivot=q;}
      }
    }
    if(!pivot)return [h];
    const {X,Y}=pivot,{x0,y0,x1,y1}=box(h),sets=[];
    if(X>x0&&X<x1)sets.push([rectangle(x0,y0,X,y1),rectangle(X,y0,x1,y1)]);
    if(Y>y0&&Y<y1)sets.push([rectangle(x0,y0,x1,Y),rectangle(x0,Y,x1,y1)]);
    let cost=area(h),winner;
    for(const cuts of sets){
      const pieces=cuts.flatMap(b=>runBoolean([path],[b],C.ClipType.ctIntersection).filter(external).map(tuples));
      if(pieces.length<2||pieces.length>4||pieces.reduce((n,p)=>n+area(p),0)<.99999*total)continue;
      const hs=pieces.map(hull),candidate=hs.reduce((n,p)=>n+area(p),0);
      if(candidate<cost){winner=pieces.map((p,k)=>[p,hs[k]]);cost=candidate;}
    }
    if(!winner)return [h];
    return winner.length>2?winner.map(pair=>pair[1]):winner.flatMap(([p,v])=>cover(p,v,depth+1));
  }
  const cache=new Map();
  function obstacle(a,b){
    const k=a.key+':'+b.key;
    const cached=cache.get(k);if(cached)return cached;
    let paths;
    if(a.ring.length*b.ring.length<=512&&(!a.convex||!b.convex)){
      const v=C.Clipper.MinkowskiSum(points(b.ring.map(([x,y])=>[-x,-y])),points(a.ring),true).filter(external);
      if(v.length===1)paths=v;
    }
    if(!paths){
      a.pieces??=cover(a.ring,a.hull);
      b.pieces??=cover(b.ring,b.hull);
      b.flip??=b.pieces.map(part=>hull(part.map(([x,y])=>[-x,-y])));
      paths=a.pieces.flatMap(u=>b.flip.map(v=>pairHull(u,v)));
      if(paths.length>1)paths=runBoolean(paths,[],C.ClipType.ctUnion).filter(external);
    }
    const delta=gap+(a.rect&&b.rect?0:12);
    if(delta){
      const offset=new C.ClipperOffset();
      offset.AddPaths(paths,C.JoinType.jtSquare,C.EndType.etClosedPolygon);
      const padded=new C.Paths();
      offset.Execute(padded,delta);paths=padded.filter(external);
    }
    if(!paths.length)throw Error('无法构建零件临界多边形。');
    if(cache.size>1600)cache.clear();
    cache.set(k,paths);return paths;
  }
  function variants(p){
    const continuous=p.rotations.kind==='continuous';
    const allowed=continuous?Array.from({length:24},(_,j)=>j*15):p.rotations.degrees;
    const out=[];
    function add(angle){
      check();
      const bounds=box(rotate(p.outer,angle));
      if(bounds.h<=width+1e-8&&bounds.w<=100000+1e-8)out.push({...bounds,angle,key:key++,outer:p.outer});
    }
    for(const deg of allowed)add(deg);
    if(continuous&&!out.length)for(const {deg} of angles(hull(p.outer))){add(deg);if(out.length)break;}
    if(!out.length)throw Error('Part '+p.id+' cannot fit at the permitted angles.');
    return out;
  }
  function prepare(q){
    if(q.ring)return q;
    const ring=rotate(q.outer,q.angle).map(([x,y])=>[Math.round((x-q.x0)*S),Math.round((y-q.y0)*S)]);
    const h=hull(ring);
    q.rect=h.length===4&&ring.length===4&&h.every(([x,y],i)=>x===h[(i+1)%4][0]||y===h[(i+1)%4][1]);
    q.hull=h;q.convex=h.length===ring.length;q.ring=ring;return q;
  }
  const demand=parts.flatMap(p=>{
    const shapes=variants(p),size=area(p.outer);
    return Array.from({length:p.quantity},(_,copyIndex)=>({partId:p.id,copyIndex,shapes,size}));
  });
  const done=new Set();
  for(let trial=0;trial<12;trial++){
    try{
      check();
      const order=demand.map(item=>{
        const {size,shapes:v}=item;
        const score=trial%3===0?size:trial%3===1?Math.max(v[0].w,v[0].h):size*(.25+1.75*rnd());
        const shape=trial===0?v.reduce((a,b)=>a.w<=b.w+1e-8?a:b):
          trial===1?v[0]:trial===2?v.reduce((a,b)=>a.h<=b.h+1e-8?a:b):v[Math.floor(rnd()*v.length)];
        return {...item,score,q:prepare(shape)};
      }).sort((a,b)=>b.score-a.score);
      const sig=order.map(p=>p.q.key).join('/');
      if(done.has(sig))continue;
      done.add(sig);
      const placed=[],placements=[];
      let length=0;
      for(const {partId,copyIndex,q} of order){
        check();
        // Compute feasible translations relative to each shape's lower-left corner.
        const hi=Math.max(1,Math.round((width-q.h)*S)+1);
        const right=Math.round((100000-q.w)*S)+1;
        let free=[rectangle(0,0,right,hi)];
        for(const p of placed){
          check();
          const blocked=obstacle(p.q,q).map(path=>path.map(({X,Y})=>({X:X+p.x,Y:Y+p.y})));
          free=runBoolean(free,blocked,C.ClipType.ctDifference);
          if(!free.length)throw Error('no space');
        }
        let x=Infinity,y=Infinity;
        for(const path of free)if(external(path))for(const {X,Y} of path)if(X<x||X===x&&Y<y){x=X;y=Y;}
        if(!Number.isFinite(x))throw Error('no location');
        y=Math.max(0,Math.min(y,Math.round((width-q.h)*S)));
        placed.push({q,x,y});
        const px=x/S,py=Math.max(0,Math.min(y/S,width-q.h));
        length=Math.max(length,px+q.w);
        if(length>=best-1e-8)break;
        placements.push({partId,copyIndex,xMm:px-q.x0,yMm:py-q.y0,angleDeg:q.angle});
      }
      if(placements.length===demand.length&&length<=100000+1e-8&&length<best-1e-8){
        send({usedLengthMm:Math.min(length,100000),placements});best=length;
      }
    }catch(e){if(e===timeout)break;if(trial===11&&!Number.isFinite(best))throw e;}
  }
  if(!Number.isFinite(best))throw Error('未找到满足旋转和间距要求的左下填充方案。');
}
