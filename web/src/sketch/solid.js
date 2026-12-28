export function prismSVG(pts,H,angle=32,showDims=true) {
  if(!Array.isArray(pts)||pts.length<3||!pts.every(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1]))) return '';
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
  for(const [x,y] of pts){left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,y);top=Math.max(top,y);}
  const L=right-left,W=top-bottom;
  if(!L||!W)return '';
  H=Math.max(.01,Math.min(100000,+H||1));
  const ring=pts.map(([x,y])=>[x-left,y-bottom]);
  const area2=ring.reduce((area,[x,y],i)=>{const [a,b]=ring[(i+1)%ring.length];return area+x*b-y*a;},0);
  if(!area2)return '';
  if(area2<0)ring.reverse();
  const edges=ring.map((a,i)=>[a,ring[(i+1)%ring.length]]);
  // Pick a point well inside the actual footprint, even when its centroid
  // falls into a notch. Work in model space so the handle stays put on rotation.
  function handleCenter(){
    let best=-Infinity,inside=[L*.5,W*.5],radius=0;
    const target=.21*Math.min(L,W);
    function sample(x,y){
      if(x<=0||x>=L||y<=0||y>=W)return;
      let odd=false,dist2=Infinity;
      for(const [[ax,ay],[bx,by]] of edges){
        const dx=bx-ax,dy=by-ay;
        if((ay>y)!==(by>y)&&x<ax+dx*(y-ay)/dy)odd=!odd;
        const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
        dist2=Math.min(dist2,(x-ax-t*dx)**2+(y-ay-t*dy)**2);
      }
      if(!odd)return;
      const r=Math.sqrt(dist2),score=Math.min(r,target)+.12*r-.15*Math.hypot(x-L*.5,y-W*.5);
      if(score>best){inside=[x,y];best=score;radius=r;}
    }
    // Midpoints of even-odd scanline spans guarantee interior candidates
    // for very thin or diagonally oriented polygons.
    for(let j=1;j<18;j++){
      const y=j*W/18,cuts=[];
      for(const [[a,b],[c,d]] of edges)if((b>y)!==(d>y))cuts.push(a+(c-a)*(y-b)/(d-b));
      cuts.sort((a,b)=>a-b);
      for(let i=0;i+1<cuts.length;i+=2){
        sample((cuts[i]+cuts[i+1])*.5,y);
        if(cuts[i]<L*.5&&cuts[i+1]>L*.5)sample(L*.5,y);
      }
    }
    for(let i=0;i<5;i++){
      const [x,y]=inside;
      const d=Math.pow(.4,i);
      for(let a=-2;a<=2;a++)for(let b=-2;b<=2;b++)if(a||b)sample(x+a*d*L/12,y+b*d*W/30);
    }
    return [...inside,radius];
  }
  const [hx,hy,hr]=handleCenter();
  const yaw=Math.max(12,Math.min(76,Number.isFinite(+angle)?+angle:32))*Math.PI/180;
  const c=Math.cos(yaw),s=Math.sin(yaw),phi=30*Math.PI/180;
  const u=Math.sin(phi),v=Math.cos(phi);
  const dx=L*c+W*s,depth=(L*s+W*c)*u;
  const k=Math.min(396/dx,374/(depth+H*v),320/(((L-hx)*s+hy*c)*u+H*v));
  const ox=266-dx*k*.5,foot=440-.45*Math.max(0,320-k*(depth+H*v));
  const pt=(x,y,z=0)=>[ox+k*(x*c+y*s),foot+k*((x-L)*s*u-y*c*u-z*v)];
  const a=pt(0,0),b=pt(L,0),d=pt(L,W),e=pt(0,W);
  const [cx,cy]=pt(hx,hy,H), [fx,fy]=pt(L*.5,W*.5);
  const id='prism'+(prismSVG.uid=(prismSVG.uid||0)+1)+'-';
  const url=key=>'url(#'+id+key+')';
  const round=n=>+n.toFixed(3);
  const xy=p=>p.map(round).join(',');
  const poly=(points,paint)=>'<polygon points="'+points.map(xy).join(' ')+'" fill="'+paint+'"/>';
  const line=(p,q)=>'M'+xy(p)+'L'+xy(q);
  const gradient=(key,col,x2=0,y2=1)=>'<linearGradient id="'+id+key+'" x2="'+x2+'" y2="'+y2+'">'+
    col.map((item,i)=>'<stop offset="'+round(i/(col.length-1))+'" stop-color="'+item+'"/>').join('')+'</linearGradient>';
  const clamp=(a,x,b)=>Math.max(a,Math.min(b,x));

  // Keep grid density comfortable as dimensions change, with a slightly stronger fifth line.
  const base=10**Math.floor(Math.log10(36/k));
  const spacing=[1,2,5,10].map(q=>q*base).find(n=>n*k>=25)||10*base;
  const n=Math.ceil(980/(spacing*k));
  const grid=['',''];
  for(let i=-n;i<=n;i++){
    const x=.5*L+i*spacing,y=.5*W+i*spacing,ext=n*spacing;
    grid[i%5===0?1:0]+=line(pt(x,W*.5-ext),pt(x,W*.5+ext))+line(pt(L*.5-ext,y),pt(L*.5+ext,y));
  }

  // Arrow tips and labels in projected screen space so strokes and text stay legible.
  function dimension(p,q,off,name,size,vertical=false,side=0){
    const start=[p[0]+off[0],p[1]+off[1]],end=[q[0]+off[0],q[1]+off[1]];
    const x=end[0]-start[0],y=end[1]-start[1],length=Math.hypot(x,y);
    const tilt=Math.atan2(y,x)*180/Math.PI;
    const text=name+' '+size+' mm',gap=26+String(size).length*4.7;
    const arrow=clamp(1.4,length*.14,9),h=Math.min(3,arrow*.38);
    const ext=Math.hypot(...off);
    const witness=z=>line([z[0]+off[0]*4/ext,z[1]+off[1]*4/ext],[z[0]+off[0]*(1+6/ext),z[1]+off[1]*(1+6/ext)]);
    const inside=length>gap*2+24;
    const rule=inside?'M0 0H'+round(length/2-gap)+'M'+round(length/2+gap)+' 0H'+round(length):'M0 0H'+round(length);
    const label=(tx,ty,rotation)=>'<text transform="translate('+round(tx)+' '+round(ty)+') rotate('+round(rotation)+')" y="5.6" text-anchor="middle" fill="#264d79" stroke="white" stroke-width="4" stroke-linejoin="round" paint-order="stroke" font-size="16" font-weight="500">'+text+'</text>';
    const middle=[(start[0]+end[0])/2,(start[1]+end[1])/2];
    let caption=label(...middle,tilt);
    if(!inside&&vertical)caption=label(start[0]-16,clamp(gap+18,middle[1],522-gap),-90);
    if(!inside&&!vertical){
      const tx=clamp(gap+8,dx*k<174?fx+(side===1?76:-76):middle[0],512-gap);
      const ty=side===1?523:501;
      caption='<path d="'+line(middle,[tx,ty-11])+'" stroke="#92a6bf"/>'+label(tx,ty,0);
    }
    return '<path d="'+witness(p)+witness(q)+'" stroke="#88a0bd"/>'+
      '<g transform="translate('+xy(start)+') rotate('+round(tilt)+')">'+
      '<path d="'+rule+'" stroke="#5a779f"/><path fill="#5a779f" d="M0 0L'+arrow+','+h+'v-'+(2*h)+'Z M'+length+' 0l-'+arrow+' '+h+'v-'+(2*h)+'Z"/></g>'+caption;
  }
  const imageScale=k*v,rise=H*imageScale;
  const baseRing=ring.map(([x,y])=>pt(x,y));
  const cap=baseRing.map(([x,y])=>[x,y-rise]);
  const leftIndex=baseRing.reduce((j,p,i)=>p[0]<baseRing[j][0]?i:j,0);
  const sides=[];
  // A counter-clockwise footprint has outward-facing walls exactly where
  // projected x increases. Two such edges cannot swap depth along a shared
  // x interval without crossing in the original (simple) polygon.
  for(let i=0;i<ring.length;i++){
    const j=(i+1)%ring.length,A=baseRing[i],B=baseRing[j];
    const span=B[0]-A[0];
    if(span<=1e-8)continue;
    const ex=ring[j][0]-ring[i][0],ey=ring[j][1]-ring[i][1],len=Math.hypot(ex,ey);
    const yAt=x=>A[1]+(x-A[0])*(B[1]-A[1])/span;
    sides.push({i,j,A,B,lo:A[0],hi:B[0],span,len,yAt,cos:ex/len,sin:ey/len,near:[],refs:0});
  }
  // Topological painter's order based on actual overlapping intervals.
  // This remains correct for deep U/L shapes where center-depth sorting fails.
  sides.sort((p,q)=>p.lo-q.lo);
  for(let i=0;i<sides.length;i++){
    const p=sides[i];
    for(let j=i+1;j<sides.length&&sides[j].lo<p.hi-1e-8;j++){
      const q=sides[j],x=(q.lo+Math.min(p.hi,q.hi))/2;
      const [far,near]=p.yAt(x)<q.yAt(x)?[p,q]:[q,p];
      far.near.push(near);near.refs++;
    }
  }
  const paint=sides.filter(f=>f.refs===0);
  for(let i=0;i<paint.length;i++)for(const f of paint[i].near)if(--f.refs===0)paint.push(f);
  const score=f=>f.span*(1+.28*f.cos)*f.span/(k*f.len);
  const stamp=paint.filter(f=>f.span>64&&f.span>k*f.len*.48&&rise>47&&!f.near.length)
     .sort((p,q)=>score(q)-score(p))[0];
  const shadeDefs=new Map();
  function wall(f){
    const {i,j,A,B,span,cos,sin,len}=f,U=cap[i],V=cap[j];
    const shade=Math.round(28*clamp(0,.46+.40*cos-.36*sin,1));
    const mix=(dark,bright)=>'rgb('+dark.map((v,i)=>Math.round(v+(bright[i]-v)*shade/28)).join(',')+')';
    const key='tone'+shade;
    if(!shadeDefs.has(key))shadeDefs.set(key,gradient(key,[mix([26,60,110],[58,122,200]),mix([17,47,91],[34,88,163])],.25,1));
    const mark=Math.min(.95,span/160,rise/100);
    const legend=f!==stamp?'':`<g transform="matrix(${span/(len*k)},${(B[1]-A[1])/(len*k)},0,1,${xy(U)})" fill="white">
      <text transform="scale(${mark})" x="16" y="34" font-size="25" font-weight="650">01</text>
      <path transform="translate(${len*k} ${rise}) scale(${mark})" d="M-47 -21V-45m-8 9 8-9 8 9M-26 -21V-45m-8 9 8-9 8 9M-56 -14H-17" fill="none" stroke="white" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" opacity=".84"/>
    </g>`;
    const crease=(p,q,r)=>{
      const dx=ring[q][0]-ring[p][0],dy=ring[q][1]-ring[p][1];
      return (cos*dx+sin*dy)<.976*Math.hypot(dx,dy)||r<1e-8;
    };
    const prev=(i+ring.length-1)%ring.length,next=(j+1)%ring.length;
    const edge1=crease(prev,i,A[0]-baseRing[prev][0]);
    const edge2=crease(j,next,baseRing[next][0]-B[0]);
    const lines=line(A,B)+(edge1?line(U,A):'')+(edge2?line(V,B):'');
    return '<g stroke-linejoin="round">'+
      '<g stroke="'+url(key)+'" stroke-width=".85">'+poly([U,V,B,A],url(key))+'</g>'+
      '<path d="'+lines+'" fill="none" stroke="#163c70" stroke-width="1.24"/>'+
      '<path d="'+line(U,V)+'" stroke="#cbe5ff" opacity=".65" stroke-width="1.35" transform="translate(0 1.58)"/>'+
      (edge2?'<path d="'+line(V,B)+'" stroke="#e2f3ff" opacity=".29" transform="translate(-1.25 0)"/>':'')+
      legend+'</g>';
  }
  const walls=paint.map(wall).join('');
  const anchorScale=clamp(.45,hr*k/21,1);
  const dims=showDims?
    dimension(a,b,[0,37],'长',round(L))+
    dimension(b,d,[0,37],'宽',round(W),false,1)+
    dimension(baseRing[leftIndex],cap[leftIndex],[31-baseRing[leftIndex][0],0],'高',round(H),true):'';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 540" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" style="display:block;user-select:none;touch-action:none" role="img" aria-label="长 ${round(L)}、宽 ${round(W)}、高 ${round(H)} 毫米的异形货物" data-mm-y="${imageScale}" data-height-scale="${imageScale*.78}" font-family="Segoe UI, Microsoft YaHei, Arial, sans-serif">
    <defs>
      ${[...shadeDefs.values()].join('')}
      ${gradient('top',['#91b7e7','#6b98d1'],.28,1)}
      ${gradient('shaft',['#e9790a','#ffb338','#ff930f','#db5a00'],1,0)}
      ${gradient('head',['#ffb13c','#ff8a0a','#e56000'],.82,.42)}
      <radialGradient id="${id}fade">
        <stop offset=".25" stop-color="white"/><stop offset=".67" stop-color="white" stop-opacity=".82"/><stop offset="1" stop-color="white" stop-opacity="0"/>
      </radialGradient>
      <mask id="${id}ground" maskUnits="userSpaceOnUse" x="0" y="0" width="520" height="540">
        <ellipse cx="${fx}" cy="${fy}" rx="266" ry="${Math.min(201,Math.max(138,depth*k*.68+62))}" fill="${url('fade')}"/>
      </mask>
      <filter id="${id}blur" x="-50%" y="-80%" width="200%" height="260%"><feGaussianBlur stdDeviation="6"/></filter>
    </defs>
    <g fill="none" stroke-width=".8" mask="${url('ground')}">
      <path d="${grid[0]}" stroke="#dbe5f1"/><path d="${grid[1]}" stroke="#c7d7e9"/>
    </g>
    <g opacity=".21" transform="translate(5 7)" filter="${url('blur')}">${poly(baseRing,'#17457d')}</g>
    <g opacity=".095" transform="translate(2 4)">${poly(baseRing,'#183e6c')}</g>
    ${showDims?'<g stroke="#94adcc" stroke-width="1" stroke-dasharray="6 4" fill="none">'+poly([a,b,d,e],'none')+'</g>':''}
    ${walls}
    <g stroke="#173c6d" stroke-linejoin="round" stroke-width="1.45">${poly(cap,url('top'))}</g>
    <g fill="none">${dims}</g>
    <g data-lift="" transform="translate(${cx} ${cy}) scale(${anchorScale})" style="cursor:ns-resize">
      <rect x="-28" y="-101" width="56" height="118" fill="transparent" pointer-events="all"/>
      <ellipse cy="2" rx="19" ry="7.4" fill="#235285" opacity=".19"/>
      <ellipse rx="17.5" ry="6.84" fill="#fff5e7" stroke="#df6e06" stroke-width="1.4"/>
      <ellipse rx="11" ry="4.3" fill="#ffbd63" stroke="#ff9021"/>
      <path d="M-6 -60H6V-2C6 1.6-6 1.6-6-2Z" fill="${url('shaft')}" stroke="#c86105" stroke-width="1.05"/>
      <path d="M-3 -49V-4" stroke="#fff0c9" stroke-width="1.4" opacity=".74"/>
      <ellipse cy="-55" rx="18" ry="6" fill="#ca5300" stroke="#bf5000"/>
      <path d="M0-93 18-55C18-47-18-47-18-55Z" fill="${url('head')}" stroke="#c85d02" stroke-linejoin="round" stroke-width="1.15"/>
      <path d="M0-90-12-54Q-9-52-6-52Z" fill="#fff4cb" opacity=".53"/>
      <path d="M0-90 16-55Q16-53 10-52Z" fill="#d05000" opacity=".42"/>
    </g>
  </svg>`;
}
