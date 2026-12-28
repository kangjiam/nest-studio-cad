function shape(ring) {
  const points = ring.map(([x,y])=>({x,y}));
  return {type:'general',elements:points.map((start,i)=>({
    type:'LineSegment',start,end:points[(i+1)%points.length]
  }))};
}
function instance({parts,settings:{materialWidthMm:h,clearanceMm:gap}}) {
  const w = Math.min(100000,parts.reduce((length,p)=>{
    const extent=Math.max(...p.outer.map(([x,y])=>Math.hypot(x,y)));
    return length + (2*extent + gap + 1) * p.quantity;
  },1));
  return {
    objective:'open-dimension-x',
    parameters:{item_item_minimum_spacing:gap},
    bin_types:[{...shape([[0,0],[w,0],[w,h],[0,h]]),copies:1,item_bin_minimum_spacing:0}],
    item_types:parts.map(p=>({
      shapes:[shape(p.outer)],copies:p.quantity,profit:1,
      allowed_rotations:p.rotations.kind==='continuous'?[{start:0,end:360,mirror:false}]:
        [...new Set(p.rotations.degrees.map(d=>(d%360+360)%360))].map(a=>({start:a,end:a,mirror:false}))
    }))
  };
}
function convert(parts,cert) {
  if(cert?.bins?.length!==1 || cert.bins[0].copies!==1) return;
  const counts=parts.map(()=>0);
  let usedLengthMm=0;
  const placements=cert.bins[0].items.map(({id,x,y,angle,mirror})=>{
    if(mirror || !parts[id]) throw Error('Unexpected reflection or part identifier.');
    const theta=angle*Math.PI/180;
    for(const [u,v] of parts[id].outer)
      usedLengthMm=Math.max(usedLengthMm,x+u*Math.cos(theta)-v*Math.sin(theta));
    return {partId:parts[id].id,copyIndex:counts[id]++,xMm:x,yMm:y,angleDeg:angle};
  });
  if(counts.every((n,i)=>n===parts[i].quantity)) return {placements,usedLengthMm};
}

export {instance,convert};
