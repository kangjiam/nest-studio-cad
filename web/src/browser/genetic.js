// SVGnest and Deepnest placement adapters. See legal/index.html.
const scale=20000;

const deadlineError=new Error('Search time limit reached before a complete layout was found.');
function randomSource(seed) {
  let n=2166136261;
  for (const c of String(seed)) n=Math.imul(n^c.charCodeAt(0),16777619);
  return () => {
    n=(Math.imul(n,1664525)+1013904223)>>>0;
    return n/4294967296;
  };
}
function bounds(ring) {
  let x0=Infinity, y0=Infinity, x1=-Infinity, y1=-Infinity;
  for (const p of ring) {
    x0=Math.min(x0,p.x); y0=Math.min(y0,p.y); x1=Math.max(x1,p.x); y1=Math.max(y1,p.y);
  }
  return {x0,y0,x1,y1,w:x1-x0,h:y1-y0};
}
const rectangle=(x0,y0,x1,y1)=>[{x:x0,y:y0},{x:x1,y:y0},{x:x1,y:y1},{x:x0,y:y1}];
// Intersect supporting half-planes, including the board axes. This never cuts inside
// the source polygon, unlike point decimation or sampling a curved path at large steps.
function envelope(ring,pad,count) {
  const lines=[];
  for(let i=0;i<count;i++) {
    const a=i*2*Math.PI/count, u=Math.cos(a), v=Math.sin(a);
    let h=-Infinity;
    for(const {x,y} of ring)h=Math.max(h,u*x+v*y);
    lines.push({u,v,h:h+pad});
  }
  const result=[];
  for(let i=0;i<count;i++) {
    const a=lines[i],b=lines[(i+1)%count], det=a.u*b.v-b.u*a.v;
    const x=(a.h*b.v-b.h*a.v)/det,y=(a.u*b.h-b.u*a.h)/det;
    result.push({x:Math.round(x*scale)/scale,y:Math.round(y*scale)/scale});
  }
  return result;
}
function simplify(ring,budget) {
  if(ring.length<=budget)return {ring,error:0};
  // Split the chord with the largest maximum deviation. The enclosing offset
  // below uses the residual deviation, and the final contour is checked by a
  // Boolean difference against the original before it is used.
  const n=ring.length;
  function chord(i,j) {
    const a=ring[i],b=ring[j%n],tx=b.x-a.x,ty=b.y-a.y,len2=tx*tx+ty*ty;
    let error=0,split=i;
    for(let k=i+1;k<j;k++){
      const dx=ring[k].x-a.x,dy=ring[k].y-a.y;
      const t=len2?Math.max(0,Math.min(1,(tx*dx+ty*dy)/len2)):0;
      const d=(dx-t*tx)**2+(dy-t*ty)**2;
      if(d>error){error=d;split=k;}
    }
    return {i,j,split,error};
  }
  const chords=[chord(0,n)];
  while(chords.length<budget) {
    let m=0;
    for(let k=1;k<chords.length;k++)if(chords[k].error>chords[m].error)m=k;
    const {i,j,split,error}=chords[m];
    if(error<1e-16)break;
    chords.splice(m,1,chord(i,split),chord(split,j));
  }
  return {ring:chords.map(c=>ring[c.i]),error:Math.sqrt(Math.max(...chords.map(c=>c.error)))};
}
const integerPath=ring=>ring.map(({x,y})=>({X:Math.round(x*scale),Y:Math.round(y*scale)}));
function offsetRing(ring,pad,lib){
  const offset=new lib.ClipperOffset(2);
  offset.AddPath(integerPath(ring),lib.JoinType.jtMiter,lib.EndType.etClosedPolygon);
  const out=new lib.Paths();
  offset.Execute(out,Math.ceil(pad*scale));
  out.sort((a,b)=>Math.abs(lib.Clipper.Area(b))-Math.abs(lib.Clipper.Area(a)));
  return out[0];
}
function boolean(a,b,method,lib) {
  const op=new lib.Clipper(),out=new lib.Paths();
  op.AddPath(a,lib.PolyType.ptSubject,true);
  op.AddPath(b,lib.PolyType.ptClip,true);
  return op.Execute(method,out,lib.PolyFillType.pftNonZero,lib.PolyFillType.pftNonZero)?out:null;
}
function expanded(ring,box,pad,lib,detail) {
  const fallback=()=>envelope(ring,pad,detail.sides);
  const short=simplify(ring,detail.threshold);
  if(short.ring.length<3)return fallback();
  const poly=offsetRing(short.ring,pad+short.error,lib);
  if(!poly)return fallback();
  // Intersect mitered corners with the board-axis supports. This retains exact
  // width fits and prevents an inflated contour from overhanging the strip.
  const cap=integerPath(rectangle(box.x0-pad,box.y0-pad,box.x1+pad,box.y1+pad));
  const clipped=boolean(poly,cap,lib.ClipType.ctIntersection,lib);
  if(!clipped||clipped.length!==1||clipped[0].length<3)return fallback();
  if(short.error>0){
    const missing=boolean(integerPath(ring),clipped[0],lib.ClipType.ctDifference,lib);
    if(!missing||missing.length)return fallback();
  }
  return clipped[0].map(({X,Y})=>({x:X/scale,y:Y/scale}));
}
function anglesFor(part,original,width,core) {
  const continuous=part.rotations.kind==='continuous';
  const choices=continuous?Array.from({length:24},(_,i)=>15*i):part.rotations.degrees;
  const angles=new Map();
  function consider(deg){
    const angle=(deg%360+360)%360;
    if(angles.has(angle)) return;
    const box=bounds(core.rotatePolygon(original,angle));
    if(box.h<=width+1e-8 && box.w<=100000+1e-8) angles.set(angle,box);
  }
  choices.forEach(consider);
  if(continuous&&!angles.size) {
    // If the angular grid misses a narrow fit, include directions of convex hull edges.
    const points=[...original].sort((a,b)=>a.x-b.x||a.y-b.y);
    for(let pass=0;pass<2;pass++) {
      const chain=[];
      for(const p of points) {
        while(chain.length>=2) {
          const a=chain.at(-2),b=chain.at(-1);
          if((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x)>0)break;
          chain.pop();
        }
        chain.push(p);
      }
      for(let i=1;i<chain.length&&!angles.size;i++) {
        const a=chain[i-1],b=chain[i];
        consider(-Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI);
      }
      points.reverse();
    }
  }
  if(!angles.size)throw Error('Part '+(part.name||part.id)+' cannot fit the material width at an allowed rotation.');
  return angles;
}
function svgPlace(core,bin,paths,config,nfpCache,checkTime) {
  const nfps=Object.create(null);
  const rotated=paths.map(p=>core.rotatePolygon(p,p.rotation));
  for(let i=0;i<paths.length;i++) {
    checkTime();
    const b=paths[i],B=rotated[i];
    nfps[JSON.stringify({A:-1,B:b.id,inside:true,Arotation:0,Brotation:b.rotation})]=core.GeometryUtil.noFitPolygonRectangle(bin,B);
    for(let j=0;j<i;j++) {
      const a=paths[j];
      const lookup=JSON.stringify([a.source,b.source,a.rotation,b.rotation]);
      let nfp=nfpCache.get(lookup);
      if(!nfp) {
        nfp=core.minkowskiDifference(rotated[j],B);
        for(const p of nfp)if(core.GeometryUtil.polygonArea(p)>0)p.reverse();
        if(nfpCache.size>=32000)nfpCache.clear();
        nfpCache.set(lookup,nfp);
      }
      nfps[JSON.stringify({A:a.id,B:b.id,inside:false,Arotation:a.rotation,Brotation:b.rotation})]=nfp;
    }
  }
  return core.place(bin,paths,config,nfps);
}
export function genetic(job,send,core) {
  for(const result of geneticSteps(job,core))send(result);
}

// Yield improved layouts to the local V8 host without delaying them until the time limit.
export function* geneticSteps(job,core) {
  const {settings,engine,seed}=job;
  if(!['svgnest','deepnest-next'].includes(engine))throw Error('Unknown SVG/Deepnest engine.');
  Math.random=randomSource(job.seed);
  core.reset?.();
  const automatic=settings.timeLimitSeconds==null;
  const start=Date.now(), deadline=start+Math.max(1,Math.min(600,settings.timeLimitSeconds??30))*1000;
  const checkTime=()=>{if(Date.now()>=deadline)throw deadlineError;};
  const width=settings.materialWidthMm, gap=settings.clearanceMm;
  if(!Number.isFinite(width)||width<=0||width>100000||!Number.isFinite(gap)||gap<0||gap>=width)throw Error('Invalid material width or spacing.');
  const pad=gap/2+0.001;
  const parts=job.parts.filter(p=>p.quantity>0);
  const count=parts.reduce((s,p)=>s+p.quantity,0);
  if(count<1||count>500||parts.some(p=>!Number.isInteger(p.quantity)))throw Error('Expected 1–500 copies.');
  const originals=[], copies=[], nfpCache=new Map();
  let lengthBound=0, vertices=0;
  for(const [source,p] of parts.entries()) {
    checkTime();
    if(!Array.isArray(p.outer)||p.outer.length<3||p.outer.length>5000)throw Error('Invalid part contour.');
    const ring=p.outer.map(([x,y])=>({x,y}));
    if(ring.some(({x,y})=>![x,y].every(q=>Number.isFinite(q)&&Math.abs(q)<=100000)))throw Error('Invalid part coordinates.');
    if(core.GeometryUtil.polygonArea(ring)>0)ring.reverse();
    vertices+=p.quantity*ring.length;
    if(vertices>100000)throw Error('Too many vertices.');
    const angles=anglesFor(p,ring,width,core);
    const allowed=[...angles.keys()].sort((a,b)=>angles.get(a).w-angles.get(b).w);
    const area=Math.abs(core.GeometryUtil.polygonArea(ring));
    const longest=angles.get(allowed.at(-1)).w;
    if(!Number.isFinite(longest))throw Error('Invalid part size.');
    originals.push({ring,angles,partId:p.id,cache:new Map()});
    for(let copyIndex=0;copyIndex<p.quantity;copyIndex++) {
      copies.push({id:copies.length,source,copyIndex,allowed,area});
      lengthBound+=longest+2*pad+1;
    }
  }
  const bin=rectangle(0,0,Math.min(lengthBound+width+1,100005+2*pad),width+2*pad+0.0002);
  bin.id=bin.source=-1;
  const config={populationSize:10,mutationRate:10,rotations:1,clipperScale:scale,checkTime};
  const detail=vertices>1400?{threshold:12,sides:12}:vertices>500?{threshold:22,sides:16}:{threshold:96,sides:20};
  const first=[...copies].sort((a,b)=>b.area-a.area);
  const ga=new core.GeneticAlgorithm(first,bin,config);
  ga.population[0].rotation=first.map(p=>p.allowed[0]);
  function pathAt(copy,angle){
    const part=originals[copy.source];
    if(!part.cache.has(angle)) {
      const turned=core.rotatePolygon(part.ring,angle);
      const grown=expanded(turned,part.angles.get(angle),pad,core.ClipperLib,detail);
      part.cache.set(angle,core.rotatePolygon(grown,-angle));
    }
    const path=part.cache.get(angle).slice();
    path.rotation=angle; path.source=copy.source; path.id=copy.id;
    return path;
  }
  function decode(raw) {
    if(!raw||raw.length!==copies.length)return null;
    let xMin=Infinity,xMax=-Infinity;
    const placements=raw.map(({id,rotation,x,y})=>{
      const copy=copies[id],part=originals[copy.source],box=part.angles.get(rotation);
      xMin=Math.min(xMin,x+box.x0);
      xMax=Math.max(xMax,x+box.x1);
      const yMm=Math.max(-box.y0,Math.min(width-box.y1,y-pad));
      return {partId:part.partId,copyIndex:copy.copyIndex,xMm:x,yMm,angleDeg:rotation};
    });
    const usedLengthMm=xMax-xMin;
    if(!Number.isFinite(usedLengthMm)||usedLengthMm>100000||usedLengthMm<=0)return null;
    for(const p of placements)p.xMm-=xMin;
    return {placements,usedLengthMm};
  }
  const seen=new Map();
  let best=Infinity,stale=0,duplicate=0,failure='';
  try {
    for(;;) {
      for(const individual of ga.population) {
        checkTime();
        const {placement,rotation}=individual;
        const key=JSON.stringify(placement.map((c,i)=>[c.source,rotation[i]]));
        if(seen.has(key)) {
          individual.fitness=seen.get(key);
          duplicate++;
          continue;
        }
        duplicate=0;
        const paths=placement.map((c,i)=>pathAt(c,rotation[i]));
        let result;
        try {
          const raw=engine==='svgnest'?svgPlace(core,bin,paths,config,nfpCache,checkTime):core.place(bin,paths,config);
          result=decode(raw);
        } catch(e) {
          if(e===deadlineError)throw e;
          if(!failure)failure=e.message;
          
        }
        individual.fitness=result?.usedLengthMm??1e12;
        if(seen.size>=16000)seen.clear();
        seen.set(key,individual.fitness);
        if(result&&result.usedLengthMm<best-1e-8) {
          best=result.usedLengthMm;
          yield result;
          stale=0;
        } else stale++;
        
        if(stale>(automatic?32:160)&&Number.isFinite(best))break;
      }
      if(duplicate>=120 || stale>(automatic?32:160) || (stale>=16&&!Number.isFinite(best))) break;
      ga.generation();
    }
  } catch(e) {
    if(e!==deadlineError||!Number.isFinite(best))throw e;
  }
  if(!Number.isFinite(best))throw Error('No complete layout found for '+engine+'.'+(failure?' '+failure:''));
}
