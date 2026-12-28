export function boxSVG(L,W,H,angle=32) {
  // Orthographic projection. The three model coordinates and grid share one scale.
  const positive=v=>Math.max(1,Math.min(100000,Math.round(+v)||1));
  L=positive(L??600); W=positive(W??400); H=positive(H??360);
  const yaw=Math.max(12,Math.min(76,Number.isFinite(+angle)?+angle:32))*Math.PI/180;
  const c=Math.cos(yaw),s=Math.sin(yaw),phi=23*Math.PI/180;
  const u=Math.sin(phi),v=Math.cos(phi);
  const dx=L*c+W*s,depth=(L*s+W*c)*u;
  const k=Math.min(396/dx,374/(depth+H*v),320/(depth*.5+H*v));
  const ox=266-dx*k*.5,foot=440-.45*Math.max(0,320-k*(depth+H*v));
  const pt=(x,y,z=0)=>[ox+k*(x*c+y*s),foot+k*((x-L)*s*u-y*c*u-z*v)];
  const a=pt(0,0),b=pt(L,0),d=pt(L,W),e=pt(0,W);
  const A=pt(0,0,H),B=pt(L,0,H),D=pt(L,W,H),E=pt(0,W,H);
  const [cx,cy]=pt(L*.5,W*.5,H), [fx,fy]=pt(L*.5,W*.5);
  const id='bx'+(boxSVG.uid=(boxSVG.uid||0)+1)+'-';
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
    const witness=z=>line([z[0]+off[0]*.11,z[1]+off[1]*.11],[z[0]+off[0]*1.16,z[1]+off[1]*1.16]);
    const inside=length>gap*2+24;
    const rule=inside?'M0 0H'+round(length/2-gap)+'M'+round(length/2+gap)+' 0H'+round(length):'M0 0H'+round(length);
    const label=(tx,ty,rotation)=>'<text transform="translate('+round(tx)+' '+round(ty)+') rotate('+round(rotation)+')" y="5.6" text-anchor="middle" fill="#264d79" stroke="white" stroke-width="4" stroke-linejoin="round" paint-order="stroke" font-size="16" font-weight="500">'+text+'</text>';
    const middle=[(start[0]+end[0])/2,(start[1]+end[1])/2];
    let caption=label(...middle,tilt);
    if(!inside&&vertical)caption=label(start[0]-16,clamp(gap+18,middle[1],522-gap),-90);
    if(!inside&&!vertical){
      const tx=clamp(gap+8,dx*k<174?cx+(side===1?76:-76):middle[0],512-gap);
      const ty=side===1?523:501;
      caption='<path d="'+line(middle,[tx,ty-11])+'" stroke="#92a6bf"/>'+label(tx,ty,0);
    }
    return '<path d="'+witness(p)+witness(q)+'" stroke="#88a0bd"/>'+
      '<g transform="translate('+xy(start)+') rotate('+round(tilt)+')">'+
      '<path d="'+rule+'" stroke="#5a779f"/><path fill="#5a779f" d="M0 0L'+arrow+','+h+'v-'+(2*h)+'Z M'+length+' 0l-'+arrow+' '+h+'v-'+(2*h)+'Z"/></g>'+caption;
  }
  const markScale=Math.min(1,k*L/150,k*v*H/88);
  const imageScale=k*v;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 540" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" style="display:block;user-select:none;touch-action:none" role="img" aria-label="长 ${L}、宽 ${W}、高 ${H} 毫米的长方体货物" data-mm-y="${imageScale}" data-height-scale="${imageScale*.78}" font-family="Segoe UI, Microsoft YaHei, Arial, sans-serif">
    <defs>
      ${gradient('face',['#356fb9','#2863ac','#2459a0'],.42,1)}
      ${gradient('right',['#204f8f','#163e76'],.24,1)}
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
    <g opacity=".21" transform="translate(5 7)" filter="${url('blur')}">${poly([a,b,d,e],'#17457d')}</g>
    <g opacity=".095" transform="translate(2 4)">${poly([a,b,d,e],'#183e6c')}</g>
    <g stroke="#173c6d" stroke-linejoin="round" stroke-width="1.35">
      ${poly([A,B,b,a],url('face'))}
      ${poly([B,D,d,b],url('right'))}
      ${poly([A,E,D,B],url('top'))}
    </g>
    <g fill="none" stroke="#fff" stroke-width="1.1" opacity=".44">
      <path transform="translate(0 1.45)" d="${line(A,B)+line(B,D)}"/>
      <path transform="translate(-1.3 1)" d="${line(B,b)}" opacity=".52"/>
      <path transform="translate(0 1.5)" d="${line(A,E)+line(E,D)}" opacity=".84"/>
    </g>
    <g transform="matrix(${c},${s*u},0,1,${xy(A)})" fill="white">
      <text transform="scale(${markScale})" x="16" y="34" font-size="25" font-weight="650">01</text>
      <path transform="translate(${k*L} ${k*H*v}) scale(${markScale})" d="M-47 -21V-45m-8 9 8-9 8 9M-26 -21V-45m-8 9 8-9 8 9M-56 -14H-17" fill="none" stroke="white" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" opacity=".84"/>
    </g>
    <g fill="none">
      ${dimension(a,b,[0,37],'长',L)}
      ${dimension(b,d,[0,37],'宽',W,false,1)}
      ${dimension(a,A,[-37,0],'高',H,true)}
    </g>
    <g data-lift="" transform="translate(${cx} ${cy})" style="cursor:ns-resize">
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
