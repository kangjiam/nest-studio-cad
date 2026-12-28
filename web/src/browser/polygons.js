// Local numerical primitives shared by the NFP and BLF adapters.
export function hull(points){
  const ordered=[...points].sort(([x,y],[a,b])=>x-a||y-b);
  const half=list=>{
    const out=[];
    for(const p of list){
      while(out.length>=2){
        const a=out.at(-2),b=out.at(-1);
        if((b[0]-a[0])*(p[1]-a[1])>(p[0]-a[0])*(b[1]-a[1]))break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();return out;
  };
  const h=[...half(ordered),...half(ordered.reverse())];
  if(h.length<3)throw Error('轮廓过小或顶点共线，无法排样。');
  const min=h.reduce((k,a,i)=>a[1]<h[k][1]||a[1]===h[k][1]&&a[0]<h[k][0]?i:k,0);
  return [...h.slice(min),...h.slice(0,min)];
}
export function rotate(ring,deg){
  const a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  return ring.map(([x,y])=>[x*c-y*s,x*s+y*c]);
}
export function box(ring){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const [x,y] of ring){
    x0=Math.min(x,x0);x1=Math.max(x,x1);
    y0=Math.min(y,y0);y1=Math.max(y,y1);
  }
  return {x0,y0,x1,y1,w:x1-x0,h:y1-y0};
}
export function area(ring){
  let value=0;
  for(let i=0,n=ring.length;i<n;i++){
    const a=ring[i],b=ring[(i+1)%n];
    value+=a[0]*b[1]-b[0]*a[1];
  }
  return Math.abs(value/2);
}
export const angles=ring=>ring.map(([x,y],i)=>{
  const [a,b]=ring[(i+1)%ring.length];
  return {deg:(-Math.atan2(b-y,a-x)*180/Math.PI+360)%360,len:(a-x)**2+(b-y)**2};
}).sort((a,b)=>b.len-a.len);

