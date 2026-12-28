import {cadIcons as icons, cadDefs} from '../cad/icons';
import {boxSVG} from './box.js';
import {prismSVG} from './solid.js';
import {rectangularProfile} from './sketchModel';
import {axesText,quarterTurn} from '../loading/orientation';
import {prismFrame} from '../loading/prism';
import {poseArt} from '../loading/poseArt';
import manualCss from '../loading/manual.css?raw';
import {reviewSketch} from './geom.js';
import css from './workspace.css?raw';
import shell from './shell.html?raw';

export function mountSketch(root,cargo,submit,close){
 const theme=document.documentElement.dataset.theme;
 root.host.classList.toggle('dark',theme==='dark'||(theme!=='light'&&matchMedia('(prefers-color-scheme:dark)').matches));
 root.innerHTML='<style>'+css+(cargo?manualCss:'')+'</style>'+cadDefs+shell;
 const workspace=root.querySelector('.sketch-workspace');
 let submitting=false;
const $=id=>root.getElementById(id), fmt=(n,d=2)=>Number(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}), round=n=>Math.round(n*100)/100, esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const extra={
 free:'<path d="M2 25Q12 31 11 19T19 22Q23 28 28 22" fill="none" stroke="#155fae" stroke-width="2.1"/><path d="M9 21l1-6L23 2q2-2 6 3L16 19Z" fill="url(#gold)" stroke="#9c540c" stroke-width="1.2"/><path d="M9 21l1-6 6 4Z" fill="white" stroke="#8c5c34"/><path d="M22 4l5 5" stroke="#a75d0d" stroke-width="2"/>' ,
 select:'<path d="M5 2l22 17-10 .6 5.6 9-5.4 2.6-5-10.1-7 6Z" fill="url(#sheet)" stroke="#205182" stroke-width="1.5"/>',
 rect:'<rect x="4" y="6" width="24" height="20" fill="#d4e9ff" stroke="#266db6" stroke-width="2"/><path fill="#fff" stroke="#205182" d="M2 4h5v5H2zM25 23h5v5h-5z"/>',
 poly:'<path d="M4 23L9 5l16 4 3 14-10 5Z" fill="#d1e8fc" stroke="#1866b4" stroke-width="2"/><path d="M2 21h4v4H2zM7 3h4v4H7zM23 7h4v4h-4zM26 21h4v4h-4zM16 26h4v4h-4z" fill="white" stroke="#14467b"/>',
 circle:'<circle cx="16" cy="16" r="12" fill="#d3e9fc" stroke="#1462ab" stroke-width="2"/><path d="M16 16l9-9M11 16h10M16 11v10" stroke="#2c679d" stroke-width="1.4"/><circle cx="25" cy="7" r="2.4" fill="#fff" stroke="#16467a"/>',
 inner:'<path d="M3 3H29V29H3Z M9 16a7 7 0 1 0 14 0a7 7 0 1 0 -14 0Z" fill="#86b6ea" stroke="#1a558c" stroke-width="1.5" fill-rule="evenodd"/><circle cx="16" cy="16" r="7" fill="white" stroke="#cd690a" stroke-width="2"/>',
 outer:'<rect x="3" y="4" width="26" height="24" fill="#c4e0fb" stroke="#0e5ca7" stroke-width="2.5" rx="1.5"/>',
 lift:'<path d="M1 22l13-6 17 6-13 8Z" fill="#80b5e2" stroke="#27558a"/><path d="M13 24V13H8L16 1l8 12h-5v11Z" fill="url(#gold)" stroke="#b75200"/>',
 flat:'<rect x="2" y="7" width="28" height="18" fill="#d9edfe" stroke="#215889" stroke-width="1.7"/><path fill="none" d="M16 3V29M0 16H32" stroke="#3776ac" stroke-dasharray="4 2"/>',
};
function icon(k,n=18){return `<svg viewBox="0 0 32 32" width="${n}" height="${n}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${extra[k]||icons[k]}</svg>`}
const rect=(w,h,x=0,y=0)=>({kind:'poly',pts:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]}), circle=(x,y,r)=>({kind:'circle',x,y,r});
function bounds(sh){
 if(!sh)return [0,0,0,0];if(sh.kind==='circle')return [sh.x-sh.r,sh.y-sh.r,sh.r*2,sh.r*2];
 const xs=sh.pts.map(p=>p[0]),ys=sh.pts.map(p=>p[1]),x=Math.min(...xs),y=Math.min(...ys);return [x,y,Math.max(...xs)-x,Math.max(...ys)-y]
}
function scale(sh,mx,my,x=0,y=0){
 if(sh.kind==='circle')return circle((sh.x-x)*mx,(sh.y-y)*my,sh.r*Math.min(mx,my));
 return {...sh,pts:sh.pts.map(([a,b])=>[(a-x)*mx,(b-y)*my])}
}
function initial(c,empty=false){
 const outer=empty?null:c?rect(600,400):{kind:'poly',pts:[[0,50],[18,32],[73,32],[105,0],[215,0],[247,32],[302,32],[320,50],[320,150],[302,168],[247,168],[215,200],[105,200],[73,168],[18,168],[0,150]]};
 return {name:empty?(c?'自定义货物':'自定义零件'):c?'设备周转箱':'轴承安装板',outer,holes:c||empty?[]:[circle(160,100,45),circle(35,138,11),circle(285,138,11),circle(35,62,11),circle(285,62,11)],height:360,qty:empty?1:c?12:8,weight:empty?0:18.5,rotation:c?'仅水平旋转':'每 90°',stack:true};
}
function view(c){
 return {doc:initial(c,true),sel:0,inner:false,tool:'free',grid:true,snap:true,dims:true,step:c?10:5,zoom:1,past:[],future:[],angle:32};
}
const s=view(cargo);
let tip='',d=s.doc,poly=[],drag=null,hover=null,transform,check;
const selected=()=>s.sel?d.holes[s.sel-1]:d.outer;
function remember(doc=d){s.past.push(structuredClone(doc));if(s.past.length>60)s.past.shift();s.future=[]}
function btn(doit,k,name,on=false,dis=false,cl='tool'){
 return `<button class="${cl} ${on?'sel':''}" data-do="${doit}" ${dis?'disabled':''} title="${name}">${icon(k,cl==='tool'?30:18)}${name}</button>`
}
const group=(name,html)=>'<div class="group"><div class="tools">'+html+'</div><div class="groupTitle">'+name+'</div></div>',col=(a,b)=>'<div class="col">'+a+b+'</div>';
function ribbon(){
 const compact=(...a)=>btn(a[0],a[1],a[2],a[3],a[4],'mini');
 $('ribbon').innerHTML=group('草图',btn('blank','new','新建草图')+col(compact('organic','free','异形示例'),compact('example','folder','标准示例')))+
 group(cargo?'底面绘制':'绘图工具',btn('select','select','选择',s.tool==='select')+btn('free','free','自由绘制',s.tool==='free')+btn('poly','poly','多边形',s.tool==='poly')+btn('rect','rect','矩形',s.tool==='rect')+(cargo?'':btn('circle','circle','圆形',s.tool==='circle')))+
 (cargo?group('立体编辑',btn('lift','lift','调整高度')+btn('rotate','rotate','旋转视角')):group('绘制对象',btn('outer','outer','外轮廓',!s.inner)+btn('inner','inner','内孔',s.inner,!d.outer)))+
 group('编辑',btn('undo','undo','撤销',false,!s.past.length&&!poly.length)+btn('redo','redo','重做',false,!s.future.length||!!poly.length)+btn('delete','remove',cargo?'清除底面':'删除',false,!d.outer))+
 group('视图控制',btn('fit','fit','适应窗口')+btn('dims','dims','尺寸标注',s.dims)+col(compact('grid','grid','显示网格',s.grid),compact('snap','snap','网格捕捉',s.snap&&s.tool!=='free',s.tool==='free')));
}
function tree(){
 if(cargo)return;
 let names=['中心孔','安装孔 1','安装孔 2','安装孔 3','安装孔 4'];
 const demo=d.outer?.pts?.length===16&&d.holes.length===5;
 const line=(sh,index)=>{
 let txt=sh.kind==='circle'?'Ø '+round(2*sh.r):sh.pts.length+' 点';
 return `<button data-do="choose-${index}" class="${s.sel===index?'sel':''} ${index?'hole':''}">${icon(sh.kind==='circle'?'circle':sh.free?'free':'poly',17)}<span>${!index?(sh.free?'自由轮廓':'外轮廓'):demo?names[index-1]:'内孔 '+index}</span><small>${txt}</small></button>`};
 $('tree').innerHTML='<div class="panelTitle">'+icon('list')+'轮廓结构</div><div class="nodes"><div class="node">'+icon('folder')+'<span>'+esc(d.name)+'</span></div>'+(d.outer?line(d.outer,0)+'<div class="node">'+icon('inner',16)+'内部轮廓 ('+d.holes.length+')</div>'+d.holes.map((h,i)=>line(h,i+1)).join(''):'<div class="node">尚未绘制</div>')+'</div><div class="treeInfo"><div class="panelTitle">'+icon('properties')+'几何信息</div><div id="geo"></div></div>';
}
function field(name,key,val,unit='',t='number',max=100000,min=.01,step=.01){
 const limits=t==='number'?`min="${min}" max="${max}" step="${step}"`:'maxlength="60"';
 return `<label class="field">${name}<span><input data-field="${key}" aria-label="${name}" type="${t}" value="${esc(val)}" ${limits} required>${unit?'<i>'+unit+'</i>':''}</span></label>`
}
const row=(a,b)=>'<div class="infoRow"><span>'+a+'</span><strong>'+b+'</strong></div>';
const fields=(a,b)=>'<div class="head2">'+a+'</div><div class="block">'+b+'</div>';
function props(){
 const irregular=cargo&&d.outer&&!isBox(d.outer);
 if(cargo&&!irregular&&!drag&&d.rotation==='手动旋转'){
  d.rotation='仅水平旋转';delete d.manualTurn;
 }
 const [x,y,w,h]=bounds(d.outer),p=selected(),len=(label,key,value)=>field(label,key,round(value),'mm','number',100000,cargo?1:.01,cargo?1:.01);
 let html=fields('基本信息',field(cargo?'货物名称':'零件名称','name',d.name,'','text')+field('数量','qty',d.qty,'件','number',cargo?1000:500,1,1));
 if(d.outer)html+=fields(cargo?'外形尺寸':'轮廓尺寸',d.outer.kind==='circle'?len('直径','width',w):len(cargo?'长度':'宽度','width',w)+len(cargo?'宽度':'高度','depth',h)+(cargo?len('高度','height',d.height):''));
 if(!cargo&&!s.sel&&d.outer?.pts){
  const sh=d.outer;
  html+='<div class="head2">外轮廓</div>'+row('类型',sh.free?'自由曲线':isBox(sh)?'矩形':'多边形')+row('顶点数',sh.pts.length+' 个')+'<div class="point-help"><button data-do="select" class="editVertices">'+icon('move',17)+'调整顶点</button></div>';
 }
 if(cargo){html+=fields('装载设置',field('单件重量','weight',d.weight,'kg','number',1000000,0,.001)+orient(['固定方向','仅水平旋转','任意直角旋转',...(irregular?['手动旋转']:[])])+'<label class="option"><input type="checkbox" data-field="stack" '+(d.stack?'checked':'')+'>允许顶面堆叠</label><label class="option"><input type="checkbox" data-field="priority" '+(d.priority?'checked':'')+'>优先装载</label>')+'<div class="head2">货物统计</div><div id="cargoInfo"></div>'}
 else{
 if(s.sel&&p){
 let [a,b,ww,hh]=bounds(p);
 html+=fields('选中内孔　'+(p.kind==='circle'?'圆形':'多边形'),len('中心 X','cx',a+ww/2-x)+len('中心 Y','cy',b+hh/2-y)+(p.kind==='circle'?len('直径','dia',2*p.r):len('孔宽','hw',ww)+len('孔高','hh',hh)))
 }
 html+=fields('排样设置',orient(['固定角度','每 90°','每 180°','自由旋转']));
 }
 $('editor').innerHTML=html;
 function orient(arr){return '<label class="field">旋转方式<select aria-label="旋转方式" data-field="rotation">'+arr.map(k=>'<option '+(d.rotation===k?'selected':'')+'>'+k+'</option>').join('')+'</select></label>'}
}
function stats(){
 check=reviewSketch(d.outer,d.holes);
 const v=check.area*d.height/1e9;
 if(cargo&&d.outer?.pts?.length>500)check.error='货物底面不能超过 500 个顶点。';
 const vol=n=>check.error?'—':(n>0&&n<.0001?(n*1e6).toLocaleString('zh-CN',{maximumSignificantDigits:5})+' cm³':fmt(n,4)+' m³');
 if(cargo)$('cargoInfo').innerHTML=row('底面面积',check.error?'—':fmt(check.area)+' mm²')+row('单件体积',vol(v))+row('总体积',vol(v*d.qty))+row('总重量',fmt(d.qty*d.weight)+' kg');
 else $('geo').innerHTML=row('外轮廓',d.outer?'1 个':'0 个')+row('内孔数量',d.holes.length+' 个')+row('净面积',check.error?'—':fmt(check.area)+' mm²')+row('轮廓总长',check.error?'—':fmt(check.perimeter)+' mm');
 const invalid=$('editor').querySelector('input:invalid');
 if(invalid)check.error='请检查'+invalid.getAttribute('aria-label')+'。';
 if(!d.name.trim())check.error='请填写名称。';
 if(tip)check.error=tip;
 const message=$('validation');
 const unfinished=poly.length||drag||!d.outer;
 message.className=tip||(!unfinished&&check.error)?'bad':unfinished?'waiting':'';
 if(tip)message.textContent=tip;
 else if(unfinished)message.textContent=poly.length?'已选 '+poly.length+' 个顶点，按 Enter 闭合。':drag?'正在绘制…':cargo?'请绘制货物底面。':'请绘制零件外轮廓。';
 else if(check.error)message.textContent=check.error;
 else message.innerHTML=icon('check',18)+(cargo?(isBox(d.outer)?'长方体尺寸有效':'异形底面已闭合，可添加到装载清单'):d.holes.length?'轮廓已闭合，内孔检查通过':'外轮廓已闭合');
 $('apply').disabled=submitting||!!check.error||!!unfinished;
}
function render(){
 workspace.classList.toggle('cargo',cargo);
 $('modeName').innerHTML=icon(cargo?'carton':'draw',20)+(cargo?'三维装载':'二维排样');
 $('project').textContent=(cargo?'绘制货物':'绘制零件')+'　—　'+d.name;
 $('planTitle').innerHTML=icon(cargo?'flat':'draw')+(cargo?'底面草图 · 俯视图':'零件草图 · 正视图')+'<div class="small">网格<select aria-label="网格间距" id="step">'+[1,2,5,10,20,50,100].map(n=>'<option '+(s.step===n?'selected':'')+' value="'+n+'">'+n+' mm</option>').join('')+'</select></div>';
 $('solidTitle').innerHTML=icon('view3')+'立体预览<div class="small"><button data-do="resetView">'+icon('refresh',16)+'重置视角</button></div>';
 $('boxhint').innerHTML='<i class="info">i</i><div>拖动<b>橙色箭头</b>调整高度，左右拖动模型旋转视角。</div>';
 $('propTitle').innerHTML=icon('properties')+(cargo?'货物属性':'零件属性');
 $('apply').innerHTML='<span aria-hidden="true" style="font-size:20px;font-weight:400">＋</span> '+(cargo?'添加到装载清单':'添加到排样清单');
 ribbon();tree();props();stats();paint();
}
// The preview stores closed rings without a duplicated first point.
function isBox(sh){
 const p=sh?.pts;
 if(cargo&&p)return rectangularProfile(p);
 return p?.length===4&&p[0][1]===p[1][1]&&p[0][0]===p[3][0]&&p[2][0]===p[1][0]&&p[2][1]===p[3][1];
}
function organic(c){
 const base=initial(c);
 if(c)return {...base,name:'异形支座',height:180,weight:12,qty:6,
 outer:{kind:'poly',pts:[[0,50],[50,0],[185,0],[185,125],[390,125],[390,0],[550,0],[600,50],[600,240],[475,240],[475,400],[55,400],[0,345]]}};
 const pts=[[0,68]];
 function curve(x1,y1,x2,y2,x3,y3,n=10){
  const [x0,y0]=pts.at(-1);
  for(let i=1;i<=n;i++){
   const t=i/n,q=1-t;
   const interp=(a,b,c,d)=>round(q*q*q*a+3*q*q*t*b+3*q*t*t*c+t*t*t*d);
   pts.push([interp(x0,x1,x2,x3),interp(y0,y1,y2,y3)])
  }
 }
 curve(0,30.45,30.45,0,68,0);
 curve(92,0,109,11,126,32);
 curve(178,95,210,109,281,110,17);
 curve(314,110,336,130,336,160);
 curve(336,187.62,313.62,210,286,210);
 curve(259,210,248,190,223,177);
 curve(160,144,117,141,62,136,16);
 curve(26,133,0,105,0,68);
 pts.pop();
 return {...base,name:'异形摇臂',qty:6,outer:{kind:'poly',pts,free:true},
 holes:[circle(68,68,31),circle(286,160,22),...[[68,18],[18,68],[68,118],[118,68]].map(([x,y])=>circle(x,y,6))]};
}
function leanStroke(pts,tolerance){
 // Iterative Ramer–Douglas–Peucker simplification, in screen units.
 let end=pts.length-1;if(end<2)return pts;
 const todo=[[0,end]],keep=new Uint8Array(pts.length);keep[0]=keep[end]=1;
 while(todo.length){
  const [i,j]=todo.pop(),[x,y]=pts[i],dx=pts[j][0]-x,dy=pts[j][1]-y,ll=dx*dx+dy*dy;
  let best=tolerance*tolerance,split=-1;
  for(let k=i+1;k<j;k++){
   const a=pts[k][0]-x,b=pts[k][1]-y,r=ll?Math.max(0,Math.min(1,(a*dx+b*dy)/ll)):0;
   const d=(a-r*dx)**2+(b-r*dy)**2;
   if(d>best){best=d;split=k}
  }
  if(split>i){keep[split]=1;todo.push([i,split],[split,j])}
 }
 return pts.filter((p,i)=>keep[i])
}
const dist2d=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function addInk(ev){
 const stroke=drag.ink;
 const b=boardEl.getBoundingClientRect(),T=drag.T;
 const events=ev.getCoalescedEvents?.()||[];
 for(const e of events.length?events:[ev]){
  const x=Math.min(b.width,Math.max(0,e.clientX-b.left)),y=Math.min(b.height,Math.max(0,e.clientY-b.top));
  const p=[(x-T.x)/T.k,(T.y-y)/T.k];
  if(dist2d(p,stroke.at(-1))*T.k>=1.4)stroke.push(p);
 }
 if(stroke.length>3000)drag.ink=stroke.filter((p,i)=>!(i%2)||i===stroke.length-1)
}
function finishInk(pts,k){
 let p=pts.slice(),unit=1/k;
 if(p.length<3)return null;
 // Absorb a short overshoot where a user has traced back over the start point.
 let far=p.findIndex(a=>dist2d(a,p[0])>22*unit),near=far;
 if(far>0){
  for(let i=far+1;i<p.length;i++)if(dist2d(p[i],p[0])<dist2d(p[near],p[0]))near=i;
  if(dist2d(p[near],p[0])<9*unit&&p.slice(near).every(v=>dist2d(v,p[0])<23*unit))p=p.slice(0,near+1);
 }
 while(p.length>2&&dist2d(p.at(-1),p[0])<4*unit)p.pop();
 let tolerance=1.5*unit;
 const raw=p.concat([p[0]]);
 do{p=leanStroke(raw,tolerance).slice(0,-1);tolerance*=1.35}while(p.length>240);
 if(p.length<3)return null;
 // Round the bounding dimensions, retaining the true shape in between.
 const shape={kind:'poly',pts:p,free:true},[x,y,w,h]=bounds(shape);
 if(Math.min(w,h)*k<4)return null;
 const size=n=>cargo?Math.max(1,Math.round(n)):Math.max(.01,round(n));
 return {kind:'poly',free:true,pts:p.map(([a,b])=>[round(x)+(a-x)*size(w)/w,round(y)+(b-y)*size(h)/h])};
}
function inkPath(pts,map){
 const [x,y]=map(pts[0]),[a,b]=map(pts.at(-1)),near=pts.length>5&&dist2d([x,y],[a,b])<11;
 return `<g pointer-events="none"><polyline points="${pts.map(p=>map(p).map(round).join(',')).join(' ')}" fill="#2488ef29" stroke="#0b65ba" stroke-width="2.3" stroke-linejoin="round" stroke-linecap="round"/><path d="M${x} ${y} L${a} ${b}" fill="none" stroke="#d37414" stroke-dasharray="6 5" stroke-width="1.4"/><circle cx="${x}" cy="${y}" r="${near?9:5}" fill="${near?'#69c99a':'#fff'}" stroke="${near?'#128249':'#cb690c'}" stroke-width="2"/><circle cx="${a}" cy="${b}" r="3.5" fill="#095daa" stroke="white"/></g>`
}

function paint(){
 if(!s)return;
 if(cargo){
  const [x,y,l,w]=bounds(d.outer),box=isBox(d.outer),valid=l&&w&&!reviewSketch(d.outer,[]).error;
  const manual=!box&&d.rotation==='手动旋转'&&d.manualTurn!==undefined;
  $('poseBar').hidden=!d.outer||!!box;
  for(const button of $('poseBar').querySelectorAll('button'))
    button.disabled=!valid||!!poly.length||(button.dataset.do==='turn-reset'&&!d.manualTurn);
  if(valid&&manual){
   const source={length:l,width:w,height:d.height,footprint:d.outer.pts.map(([a,b])=>[a-x,b-y])};
   const frame=prismFrame(source,d.manualTurn);
   $('box').innerHTML=poseArt(source,d.manualTurn,{angle:s.angle,lift:true,dimensions:s.dims});
   $('boxhint').innerHTML='<div class="pose-readout" aria-live="polite"><b>方向已锁定</b><span>'+axesText(d.manualTurn)+'</span><span>装载 '+[frame.length,frame.width,frame.height].map(round).join(' × ')+' mm</span></div>';
  }else{
   $('box').innerHTML=valid?(box?boxSVG(round(l),round(w),d.height,s.angle):prismSVG(d.outer.pts,d.height,s.angle,s.dims)):'<div style="display:grid;place-items:center;height:100%;color:#68809b">'+(d.outer?'调整底面轮廓后即可预览':'绘制底面后在此预览')+'</div>';
   $('boxhint').innerHTML='<i class="info">i</i><div>拖动<b>橙色箭头</b>调整高度，左右拖动模型旋转视角。</div>';
  }
  if(box&&!s.dims){const svg=$('box').querySelector('svg');svg?.querySelectorAll('text').forEach(t=>{if(t.textContent!=='01')t.parentNode.style.opacity=0})}
 }
 board();status()
}
function status(){
 const x=hover?.[0]??0,y=hover?.[1]??0;
 const helper=s.tool==='free'?'按住鼠标左键描边，松开自动闭合。'+(d.outer&&!s.inner?'重新绘制将替换原图，可撤销。':'按 Esc 取消。'):s.tool==='select'?(cargo?'拖动<b>蓝色顶点</b>调整底面，也可输入尺寸。':s.sel?'拖动修改孔位，或在右侧输入精确尺寸。':'拖动顶点调整外形，选择「内孔」可以继续开孔。'):s.tool==='poly'?'单击添加顶点，点击起点或按 <b>Enter</b> 闭合，<b>Esc</b> 取消。':s.tool==='circle'?'按住圆心并向外拖动，松开确定直径。':'从任意角拖至对角，松开确定'+(cargo?'底面。':'矩形。');
 $('hints').innerHTML='<i class="info">i</i><div>'+(s.tool==='select'?'':(cargo?'':s.inner?'<b>绘制内孔</b>　':'<b>绘制外轮廓</b>　'))+helper.replace('右侧',innerWidth<=970?'下方':'右侧')+'</div>'+(poly.length?'<button class="sel" data-do="finish" style="padding:2px 9px" '+(poly.length<3?'disabled':'')+'>闭合</button>':'');
 $('status').innerHTML=icon(cargo?'carton':'draw')+'<b>'+(cargo?'三维装载':'二维排样')+'</b><i class="sep"></i><span>'+(s.tool==='select'?(cargo?'编辑底面':'选择图元'):((s.inner?'内孔':'外轮廓')+' · '+({free:'自由绘制',poly:'多边形',rect:'矩形',circle:'圆形'})[s.tool]))+'</span><i class="sep"></i><span class="coords" id="coords">X　'+fmt(x)+'　 Y　'+fmt(y)+' mm</span><div class="grow"></div><span>单位　mm</span><i class="sep"></i><button data-do="snap" '+(s.tool==='free'?'disabled':'')+' class="'+(s.snap&&s.tool!=='free'?'sel':'')+'">'+icon('snap',16)+'网格捕捉</button><i class="sep"></i><button aria-label="缩小" data-do="out">−</button><button data-do="fit">'+round(s.zoom*100)+'%</button><button aria-label="放大" data-do="in">＋</button>';
}
function board(){
 $('draw').dataset.mode=s.tool;
 const W=$('draw').clientWidth,H=$('draw').clientHeight;if(!W||!H)return;
 const [a,b,w,h]=bounds(d.outer),small=W<500,r=small?0.76:1;
 const dx=w|| (cargo?600:320),dy=h||(cargo?400:200);
 const k=Math.min((W-155*r)/dx,(H-178*r)/dy)*s.zoom;
 const T=drag?.T||{k,x:W/2+10*r-(a+dx/2)*k,y:H/2+3*r+(b+dy/2)*k};
 transform=T;
 const X=m=>T.x+m*T.k,Y=n=>T.y-n*T.k,map=([x,y])=>[X(x),Y(y)];
 const u=X(a),v=Y(b+h),right=X(a+w),bottom=Y(b),midX=(u+right)/2,midY=(v+bottom)/2;
 const ink='#265788',blue='#185da2',orange='#e5841b',thin='#5d80a5';
 function line(x,y,x2,y2,col=thin,ext=''){return `<path d="M${x} ${y}L${x2} ${y2}" fill="none" stroke="${col}" stroke-width="1" ${ext}/>`}
 function txt(x,y,t,c=ink,sz=14,extra=''){return `<text x="${x}" y="${y}" fill="${c}" font-size="${sz}" font-weight="500" text-anchor="middle" dominant-baseline="central" ${extra}>${t}</text>`}
 const outlined='stroke="white" stroke-width="6" stroke-linejoin="round" paint-order="stroke"';
 const square=(x,y,idx,point,col=blue)=>`<rect x="${x-4.4}" y="${y-4.4}" width="8.8" height="8.8" fill="#fff" stroke="${col}" stroke-width="1.8" data-no="${idx}" data-point="${point}" style="cursor:${point%2?'nesw-resize':'nwse-resize'}"/>`;
 const grid=s.step*T.k, space=grid*Math.max(1,Math.ceil(7/grid)),g5=space*5;
 let svg=`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><defs>
 <pattern id="sm" width="${space}" height="${space}" patternUnits="userSpaceOnUse"><path d="M${space} 0H0V${space}" fill="none" stroke="#e6edf5" stroke-width="1.1"/></pattern>
 <pattern id="bg" width="${g5}" height="${g5}" patternUnits="userSpaceOnUse" x="${T.x}" y="${T.y}"><rect width="${g5}" height="${g5}" fill="url(#sm)"/><path d="M${g5} 0H0V${g5}" fill="none" stroke="#cadaeb" stroke-width="1.45"/></pattern>
 <linearGradient id="material" x2="0" y2="1"><stop stop-color="#c4dffb" stop-opacity=".84"/><stop offset="1" stop-color="#98c5f2" stop-opacity=".88"/></linearGradient>
 <marker id="a1" viewBox="0 0 11 7" refX="10" refY="3.5" markerWidth="10" markerHeight="7" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M0 0L11 3.5L0 7Z" fill="#55799d"/></marker></defs>
 <rect width="100%" height="100%" fill="${s.grid?'url(#bg)':'white'}"/>`;
 function dim(x1,y1,x2,y2,vertical,t){
 const mx=(x1+x2)/2,my=(y1+y2)/2;
 return line(x1,y1,x2,y2,thin,'marker-start="url(#a1)" marker-end="url(#a1)"')+txt(mx,my,t,ink,small?12:15,outlined+(vertical?' transform="rotate(-90 '+mx+' '+my+')"':''))
 }
 function path(sh){
 if(sh.kind==='circle'){const rr=sh.r*T.k;return `M${X(sh.x)-rr} ${Y(sh.y)}a${rr} ${rr} 0 1 0 ${2*rr} 0a${rr} ${rr} 0 1 0 ${-2*rr} 0Z`}
 return 'M'+sh.pts.map(pt=>map(pt).join(',')).join('L')+'Z';
 }
 function callout(sh,endX,endY,text,col=ink,anchor=1){
 const x=X(sh.x),y=Y(sh.y),r=sh.r*T.k,ax=endX-x,ay=endY-y,n=Math.max(.1,Math.hypot(ax,ay));
 return line(x+ax*r/n,y+ay*r/n,endX,endY,thin,'marker-start="url(#a1)"')+line(endX,endY,endX+anchor*46,endY)+txt(endX+anchor*24,endY-12,text,col,small?12:14,outlined);
 }
 if(d.outer&&!(drag?.ink&&!s.inner)){
 const all=[d.outer,...d.holes];
 svg+='<path d="'+all.map(path).join(' ')+'" fill="url(#material)" fill-rule="evenodd" stroke="'+blue+'" stroke-width="2.1" stroke-linejoin="round" data-no="0"/>';
 if((cargo&&isBox(d.outer))||d.outer.pts?.length===16){
  const opt='stroke-dasharray="17 5 3 5" opacity=".8" pointer-events="none"';
  svg+=line(midX,v-18,midX,bottom+18,'#6090b8',opt)+line(u-18,midY,right+18,midY,'#6090b8',opt);
 }
 all.forEach((sh,i)=>{
 const active=s.sel===i&&s.tool==='select'&&!(drag?.ink),color=i?orange:blue;
 if(i)svg+='<path d="'+path(sh)+'" fill="'+(active?'#ffedca80':'transparent')+'" stroke="'+(active?color:blue)+'" stroke-width="'+(active?2.6:1.6)+'" data-no="'+i+'" style="cursor:'+(s.tool==='select'?'move':'crosshair')+'"/>';
 if(sh.kind==='circle'){
 const x=X(sh.x),y=Y(sh.y),rad=sh.r*T.k,rr=rad+7,attrs='pointer-events="none" stroke-dasharray="13 3 2 3"';
 svg+=line(x-rr,y,x+rr,y,active?'#bd6512':'#5680a6',attrs)+line(x,y-rr,x,y+rr,active?'#bd6512':'#5680a6',attrs);
 if(active){
 svg+=' <circle cx="'+x+'" cy="'+y+'" r="3.4" fill="'+color+'" stroke="#fff" pointer-events="none"/>';
 [[x+rad,y],[x,y-rad],[x-rad,y],[x,y+rad]].forEach(([tx,ty],j)=>svg+=square(tx,ty,i,j,color));
 }
 }else if(active){sh.pts.forEach((pt,j)=>svg+=square(...map(pt),i,j,color))}
 });
 if(s.dims){
 const ty=v-47*r,tx=u-48*r;
 svg+=line(u,v-6,u,ty-9)+line(right,v-6,right,ty-9)+dim(u,ty,right,ty,false,(cargo?'长  ':'')+fmt(w));
 svg+=line(u-6,v,tx-9,v)+line(u-6,bottom,tx-9,bottom)+dim(tx,v,tx,bottom,true,(cargo?'宽  ':'')+fmt(h));
 const focus=selected();
 if(focus?.kind==='circle'&&focus!==d.outer&&w>0){
 const left=focus.x>a+w*.64,sign=left?-1:1;
 const ex=Math.min(W-65,Math.max(65,X(focus.x)+sign*(focus.r*T.k+46*r)));
 svg+=callout(focus,ex,Math.min(H-31,bottom+37*r),'Ø'+round(2*focus.r),'#a84c08',sign);
 }
 if(!small&&d.outer.free&&d.holes.length===6&&d.holes.every(p=>p.kind==='circle')&&!s.sel){
  svg+=callout(d.holes[0],X(a+w*.055),Y(b+h*.8),'Ø'+round(d.holes[0].r*2),ink,1);
  svg+=callout(d.holes[1],X(a+w*.91),Y(b+h*.31),'Ø'+round(d.holes[1].r*2),ink,-1);
 }
 if(!small&&d.holes.length===5&&d.holes.slice(1).every(p=>p.kind==='circle'&&p.r===d.holes[1].r)&&s.sel===1&&d.outer.pts?.length===16){
 const p=d.holes[2];svg+=callout(p,right-16,v+5,'4 × Ø'+round(2*p.r));
 }
 }
 }else if(!drag?.ink&&!poly.length&&!drag?.outline){
 svg+=txt(W/2,H/2-18,s.tool==='free'?'按住鼠标左键，自由描绘'+(cargo?'底面':'轮廓'):'在网格上绘制'+(cargo?'货物底面':'外轮廓'),'#4c759f',16,outlined);
 }
 if(drag?.ink)svg+=inkPath(drag.ink,map);
 if(drag?.outline)svg+='<path d="'+path(drag.outline)+'" fill="#4b9cf329" stroke="#1075c6" stroke-width="2" stroke-dasharray="6 3"/>';
 if(poly.length){
 svg+='<polyline points="'+[...poly,...(hover?[hover]:[])].map(pt=>map(pt).join(',')).join(' ')+'" fill="#176cc822" stroke="#146db9" stroke-width="2"/>';
 poly.forEach(([x,y],i)=>svg+='<circle cx="'+X(x)+'" cy="'+Y(y)+'" r="'+(i?3:5)+'" fill="white" stroke="'+(i?blue:orange)+'" stroke-width="2"/>')
 }
 if(hover&&s.tool!=='select'&&!drag?.ink){
 const [px,py]=map(hover);
 svg+=line(px,0,px,H,'#d17d32','stroke-dasharray="4 4"')+line(0,py,W,py,'#d17d32','stroke-dasharray="4 4"');
 let t='X '+round(hover[0])+'   Y '+round(hover[1]);
 if(drag?.outline){let [,,w,h]=bounds(drag.outline);t=(s.tool==='circle'?'Ø '+round(w):round(w)+' × '+round(h))+' mm'}
 svg+=txt(Math.min(W-80,Math.max(80,px+60)),Math.max(22,py-20),t,ink,13,outlined);
 }
 svg+=`<g transform="translate(${small?20:36} ${H-(small?18:30)}) scale(${small?0.58:1})" pointer-events="none"><path d="M0 0h34m-7-3 7 3-7 3" stroke="#cf5341" fill="none" stroke-width="1.5"/><path d="M0 0v-34m-3 7 3-7 3 7" stroke="#148055" fill="none" stroke-width="1.5"/><circle r="3" fill="white" stroke="#5b789b"/>${txt(42,0,'X','#ba3d32',12)}${txt(0,-43,'Y','#0d7043',12)}</g></svg>`;
 $('draw').innerHTML=svg;
}
function setDoc(next,sel=0){
 d=s.doc=next;s.sel=sel;s.inner=!!sel;tip='';s.tool=d.outer?'select':'free';poly=[];hover=null;drag=null;s.zoom=1;render()
}
function cancel(){
 if(drag?.old)d=s.doc=drag.old;
 tip='';drag=null;poly=[];hover=null;s.tool='select';render()
}
function append(sh){
 if(!sh)return;
 const [x,y,w,h]=bounds(sh);if(w<.01||h<.01){tip='轮廓过小，请重新绘制。';poly=[];render();return}
 tip='';
 remember();
 if(s.inner&&d.outer){d.holes.push(sh);s.sel=d.holes.length}
 else{d.outer=scale(sh,1,1,x,y);d.holes=[];s.sel=0;s.inner=false}
 s.tool='select';s.zoom=1;hover=null;poly=[];render()
}
function panel(title,html){
 $('dialogTitle').textContent=title;$('dialogBody').innerHTML=html;
 if(!$('modal').open)$('modal').showModal()
}
async function apply(){
 stats();
 if(submitting||$('apply').disabled)return;
 submitting=true;
 workspace.inert=true;
 $('apply').disabled=true;
 $('apply').textContent='正在添加…';
 try{
   await submit(structuredClone(d));
 }catch(error){
   if(!root.host.isConnected)return;
   tip=error instanceof Error?error.message:'无法添加，请检查图形及数量。';
   workspace.inert=false;submitting=false;render();
   $('validation').scrollIntoView({block:'nearest'});
 }
}
function command(k){
 if(submitting||drag)return;
 if(k==='exit'){close();return}
 tip='';
 if(k==='dismiss'){$('modal').close();return}
 if(k==='help'){
 panel('绘图操作','<p><b>自由绘制</b><br>点击「新建草图」，在网格上按住鼠标左键描边，松开自动闭合。自由绘制时暂时关闭网格捕捉。画出的边不能互相交叉。用「选择」拖动顶点修正。</p><p><b>多边形</b><br>逐点点击可精确绘制直边和凹角，点击起点或按 Enter 闭合。Esc 取消，Ctrl+Z 撤销，Ctrl+Y 重做。新画外轮廓会替换旧图和孔。</p><p><b>二维内孔</b><br>先选「内孔」，再选自由绘制、圆形、矩形或多边形。每个孔都应在外轮廓内，不能互相接触。</p><p><b>三维异形底面</b><br>拖动橙色箭头调整高度，左右拖动模型旋转视角。按底面实际面积计算体积。默认仅水平旋转。选「任意直角旋转」可让算法尝试侧放和倒置，共 24 种朝向。装载时会检查旋转后的轮廓与支撑面。</p><p><b>手动指定方向</b><br>异形底面闭合后，点立体预览上方的 X、Y、Z 按钮，每次绕容器的固定坐标轴按右手定则旋转 90°。方向按点击顺序累积。橙色箭头仍调节原始高度。拖动模型只改变视角。点「复位」回到原始方向。改选其他旋转方式可解除锁定。</p><p>绘图单位为毫米。确认添加后返回项目，在清单中核对数量，再启动排样或装载。</p><div class="dlgActions"><button class="primary" data-do="dismiss">知道了</button></div>');return
 }
 if(k==='apply'){void apply();return}
 if(cargo&&k.startsWith('turn-')&&d.outer&&!isBox(d.outer)&&!poly.length){
  remember();
  d.manualTurn=k==='turn-reset'?0:quarterTurn(d.manualTurn??0,k.slice(5));
  d.rotation='手动旋转';
  const field=$('editor').querySelector('[data-field="rotation"]');
  field.value=d.rotation;delete field.dataset.dirty;
  stats();ribbon();paint();return
 }
 if(k==='organic'){remember();setDoc(organic(cargo));s.tool='free';render();return}
 if(k==='blank'||k==='example'){
 $('modal').close();remember();setDoc(initial(cargo,k==='blank'),!cargo&&k==='example'?1:0);return
 }
 if(k==='undo'||k==='redo'){
 if(poly.length){if(k==='undo')poly.pop();render();return}
 let [a,b]=k==='undo'?[s.past,s.future]:[s.future,s.past];
 if(a.length){b.push(structuredClone(d));setDoc(a.pop())}return
 }
 if(k==='delete'){if(!d.outer)return;remember();if(s.sel)d.holes.splice(s.sel-1,1);else{d.outer=null;d.holes=[]}setDoc(d);return}
 if(k.startsWith('choose-')){s.sel=Number(k.slice(7));s.inner=!!s.sel;s.tool='select';poly=[]}
 if(k==='inner'||k==='outer'){s.inner=k==='inner';s.tool=['free','rect','circle','poly'].includes(s.tool)?s.tool:s.inner?'circle':'free';s.sel=0;poly=[]}
 if(['select','rect','circle','poly','free'].includes(k)){s.tool=k;poly=[]}
 if(k==='finish'){if(poly.length>=3)append({kind:'poly',pts:poly});return}
 if(['grid','snap','dims'].includes(k))s[k]=!s[k];
 if(k==='in'||k==='out'||k==='fit'){s.zoom=k==='fit'?1:Math.max(.3,Math.min(4,s.zoom*(k==='in'?1.15:1/1.15)))}
 if(k==='rotate'||k==='resetView')s.angle=k==='rotate'?(d.rotation==='手动旋转'?s.angle+15:s.angle>=62?16:s.angle+15):32;
 if(k==='lift'){
  const el=$('editor').querySelector('[data-field="height"]');if(el){el.focus();el.select()}else command('free');return;
 }
 render()
}
workspace.addEventListener('click',e=>{
 let action=e.target.closest('[data-do]');if(action&&!action.disabled)command(action.dataset.do)
});
workspace.addEventListener('keydown',e=>{
 e.stopPropagation();
 if($('modal').open)return;
 if(e.key==='Escape'){
   e.preventDefault();
   if(drag||poly.length)cancel();else close();
   return;
 }
 if(submitting||drag)return;
 if(e.target.matches('input,select')){if(e.key==='Enter')e.target.blur();return}

 if(e.ctrlKey||e.metaKey){if(['z','y'].includes(e.key.toLowerCase())){e.preventDefault();command(e.key.toLowerCase()==='y'||e.shiftKey?'redo':'undo')}return}
 if(e.key==='Enter'&&poly.length){e.preventDefault();command('finish')}
 if(['Backspace','Delete'].includes(e.key)){e.preventDefault();command(poly.length?'undo':'delete')}
});
$('planTitle').addEventListener('change',e=>{if(e.target.id==='step'){s.step=+e.target.value;paint()}});
// Use the original geometry for the whole edit. Transient values such as
// "2" and "20" while typing "200" must not permanently shrink a round hole.
function resize(source,w,h){
 const [x,y,W,H]=bounds(source.outer);
 if(!W||!H||w<=0||h<=0)return;
 d.outer=scale(source.outer,w/W,h/H,x,y);
 d.holes=source.holes.map(sh=>scale(sh,w/W,h/H,x,y))
}
function offset(sh,dx,dy){return scale(sh,1,1,-dx,-dy)}
$('editor').addEventListener('input',e=>{
 const el=e.target,key=el.dataset.field;if(!key)return;tip='';
 if(!el.checkValidity()){stats();return}
 if(!el.dataset.dirty){remember();el.dataset.dirty='1'}
 const value=el.type==='number'?+el.value:el.type==='checkbox'?el.checked:el.value;
 const [x,y,w,h]=bounds(d.outer),sh=selected();
 if(key==='width')resize(s.past.at(-1),value,d.outer.kind==='circle'?value:h);
 else if(key==='depth')resize(s.past.at(-1),w,value);
 else if(['dia','cx','cy','hw','hh'].includes(key)&&s.sel){
 const [a,b,ww,hh]=bounds(sh);
 if(key==='dia')sh.r=value/2;
 else if(key==='cx'||key==='cy')d.holes[s.sel-1]=offset(sh,key==='cx'?value+x-a-ww/2:0,key==='cy'?value+y-b-hh/2:0);
 else{
 const cx=a+ww/2,cy=b+hh/2;
 d.holes[s.sel-1]=offset(scale(sh,key==='hw'?value/ww:1,key==='hh'?value/hh:1,cx,cy),cx,cy)
 }
 }else d[key]=value;
 if(cargo&&key==='rotation'){
  if(value==='手动旋转')d.manualTurn=0;
  else{delete d.manualTurn;if(s.angle<12||s.angle>76)s.angle=32}
  delete el.dataset.dirty;
 }
 $('project').textContent=(cargo?'绘制货物':'绘制零件')+'　—　'+d.name;
 tree();stats();paint();ribbon()
});
$('editor').addEventListener('focusout',e=>{
 const el=e.target;
 if(!el.dataset.field)return;delete el.dataset.dirty;
 if(['width','depth'].includes(el.dataset.field)&&s.sel){
 let [a,b,w,h]=bounds(selected());
 const updated={cx:a+w/2,cy:b+h/2,dia:w,hw:w,hh:h};
 for(const [key,v] of Object.entries(updated)){
 let f=$('editor').querySelector('[data-field="'+key+'"]');if(f)f.value=round(v)
 }
 stats()
 }
});
function loc(e){
 const rect=$('draw').getBoundingClientRect(),T=drag?.T||transform;
 if(!T)return [0,0];
 const grid=s.tool==='free' ? .01 : s.snap?s.step:cargo?1:.01;
 return [(e.clientX-rect.left-T.x)/T.k,(T.y-e.clientY+rect.top)/T.k].map(v=>round(Math.round(v/grid)*grid))
}
const boardEl=$('draw');
boardEl.onpointerdown=e=>{
 if(submitting||e.button!==0||drag)return;
 tip='';boardEl.focus({preventScroll:true});
 const p=hover=loc(e),idx=e.target.dataset.no,point=e.target.dataset.point;
 if(s.tool==='free'){
 boardEl.setPointerCapture(e.pointerId);
 drag={start:p,ink:[p],T:transform,old:structuredClone(d)};
 board();stats();return
 }
 if(s.tool==='poly'){
 if(poly.length>=3&&Math.hypot(p[0]-poly[0][0],p[1]-poly[0][1])*transform.k<11){command('finish');return}
 if(poly.length>=(cargo?500:5000)){tip='已达顶点上限，请闭合或撤销。';stats();return}
 if(!poly.length||String(p)!==String(poly.at(-1)))poly.push(p);
 board();status();ribbon();stats();return
 }
 if(s.tool==='select'){
 if(idx==null)return;
 s.sel=+idx;s.inner=!!s.sel;
 }
 boardEl.setPointerCapture(e.pointerId);
 drag={start:p,T:transform,old:structuredClone(d),index:idx==null?0:+idx,point:point===undefined?null:+point};
};
function rectBy(p,q){
 const x=Math.min(p[0],q[0]),y=Math.min(p[1],q[1]);
 return rect(Math.abs(p[0]-q[0]),Math.abs(p[1]-q[1]),x,y)
}
boardEl.onpointermove=e=>{
 const p=hover=loc(e);
 if($('coords'))$('coords').textContent='X　'+fmt(p[0])+'　　 Y　'+fmt(p[1])+' mm';
 if(!drag){if(s.tool!=='select')board();return}
 if(!drag.start)return;
 if(drag.ink){addInk(e);board();return}
 const q=drag.start,dx=p[0]-q[0],dy=p[1]-q[1];
 if(!dx&&!dy&&!drag.changed)return;
 drag.changed=true;
 if(s.tool==='select'){
 const idx=drag.index,j=drag.point,prev=idx?drag.old.holes[idx-1]:drag.old.outer;
 let sh=structuredClone(prev);
 if(j!=null){
 if(sh.kind==='circle')sh.r=Math.max(.01,round(Math.hypot(p[0]-sh.x,p[1]-sh.y)));
 else if(sh.pts.length===4&&sh.pts[0][1]===sh.pts[1][1]&&sh.pts[0][0]===sh.pts[3][0]&&sh.pts[2][0]===sh.pts[1][0]&&sh.pts[2][1]===sh.pts[3][1])sh=rectBy(p,sh.pts[(j+2)%4]);
 else sh.pts[j]=p
 }else if(idx)sh=offset(prev,dx,dy);
 if(idx)d.holes[idx-1]=sh;else d.outer=sh;
 if(cargo&&j!=null){let [,,w,h]=bounds(sh);if(!w||!h)d.outer=prev}
 }else{
 drag.outline=s.tool==='circle'?circle(q[0],q[1],round(Math.hypot(dx,dy))):rectBy(p,q);
 if(cargo){const [,,w,h]=bounds(drag.outline);if(w&&h)d.outer=drag.outline}
 }
 if(cargo||s.tool==='select'){props();tree();stats();paint()}else board()
};
boardEl.onpointerup=e=>{
 if(!drag?.start)return;
 if(drag.ink){
  addInk(e);
  const shape=finishInk(drag.ink,drag.T.k);drag=null;hover=null;
  if(shape)append(shape);
  else{tip='轨迹太短，请按住鼠标画出有面积的轮廓。';render()}
  return
 }
 const end=drag;drag=null;
 if(end.outline){
 if(cargo)d=s.doc=end.old;
 append(end.outline)
 }else if(end.changed){
 if(JSON.stringify(d)!==JSON.stringify(end.old))remember(end.old);
 }
 render();
};
boardEl.onpointercancel=cancel;
boardEl.onpointerleave=()=>{if(!drag){hover=null;board()}};
$('box').onpointerdown=e=>{
 if(submitting||!d.outer||e.button!==0||drag||poly.length)return;
 const svg=$('box').querySelector('svg');if(!svg||drag)return;
 const factor=Number(svg.dataset.heightScale)*svg.getScreenCTM().d;
 $('box').setPointerCapture(e.pointerId);
 drag={old:structuredClone(d),factor,angle:s.angle,x:e.clientX,y:e.clientY,lift:!!e.target.closest('[data-lift]')}
};
$('box').onpointermove=e=>{
 if(drag?.factor==null)return;
 if(drag.lift){
 d.height=Math.max(1,Math.min(100000,Math.round(drag.old.height+(drag.y-e.clientY)/drag.factor)));
 props();stats()
 }else{
  const angle=drag.angle+(e.clientX-drag.x)*.3;
  s.angle=d.rotation==='手动旋转'?angle:Math.max(12,Math.min(76,angle));
 }
 paint()
};
$('box').onpointerup=()=>{
 if(drag?.lift&&d.height!==drag.old.height)remember(drag.old);
 drag=null;stats();ribbon();paint()
};
$('box').onpointercancel=cancel;
const observer=new ResizeObserver(()=>paint());
 render();
 observer.observe(boardEl);
 if(cargo)observer.observe($('box'));
 boardEl.focus({preventScroll:true});
 return ()=>{observer.disconnect();root.replaceChildren()};
}
