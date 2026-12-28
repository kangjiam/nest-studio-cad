import parseString from 'dxf/lib/parseString';
import bSpline from 'dxf/lib/util/bSpline';
import {pointSegmentDistance} from '../geometry/validate';
import {DEFAULT_SETTINGS,SHEET_LAYER,type Point,type Ring} from '../model';
import {apply,multiply,append,ellipse,type Matrix} from '../geometry/flatten';
import {bounds,normalizeDocument,normalizeRing,ringCrosses} from '../geometry/normalize';
import {contoursToParts} from './svg';
import type {ImportReview} from './sparrow';

type DxfPoint={x:number;y:number;z?:number;bulge?:number};
type DxfEntity={type:string;handle:string;layer?:string;x?:number;y?:number;z?:number;
  start?:DxfPoint;end?:DxfPoint;vertices?:DxfPoint[];closed?:boolean;r?:number;
  startAngle?:number;endAngle?:number;majorX?:number;majorY?:number;axisRatio?:number;
  block?:string;scaleX?:number;scaleY?:number;rotation?:number;rowCount?:number;columnCount?:number;rowSpacing?:number;columnSpacing?:number;
  extrusionZ?:number;controlPoints?:DxfPoint[];knots?:number[];degree?:number;weights?:number[]};
type DxfFile={entities:DxfEntity[];blocks:{name:string;x?:number;y?:number;entities:DxfEntity[]}[]};
type Group=[number,string];
type DxfRecord={type:string;groups:Group[];children:DxfRecord[];id:string;layer:string};
type Contour={ring:Ring;entityId:string;curved:boolean};
type Chain={points:Ring;id:string;curved:boolean};
export type DXFOptions={scale:number;tolerance:number;enclosed:'holes'|'parts';layers?:string[]};
const value=(r:DxfRecord,code:number)=>r.groups.find(g=>g[0]===code)?.[1];
function finite(text:string|undefined,fallback?:number):number {
  if(text===undefined&&fallback!==undefined)return fallback;
  if(text===undefined||!text.trim()||!Number.isFinite(Number(text)))throw Error('DXF 数值缺失或不是有限数。');
  return Number(text);
}
function scan(text:string):{records:DxfRecord[];units:number;text:string} {
  if(text.startsWith('AutoCAD Binary DXF')||text.includes('\0'))throw Error('暂不支持二进制 DXF。请导出 ASCII 格式的 DXF。');
  const lines=text.replace(/^\uFEFF/,'').trimEnd().split(/\r\n|\n|\r/);
  if(lines.length%2)throw Error('ASCII DXF 的组码和值必须成对出现。');
  const groups:Group[]=[];
  for(let i=0;i<lines.length;i+=2) {
    const code=Number(lines[i].trim());
    if(!lines[i].trim()||!Number.isInteger(code)||code<0||code>1071)throw Error(`DXF 第 ${i+1} 行的组码无效。`);
    groups.push([code,lines[i+1].trim()]);
  }
  if(groups[groups.length-1]?.[0]!==0||groups[groups.length-1]?.[1]!=='EOF')throw Error('DXF 缺少文件结束标记 EOF。');
  let section='',units=0;const raw:DxfRecord[]=[];
  for(let i=0;i<groups.length;i++) {
    const [code,v]=groups[i];
    if(code===0&&v==='SECTION') {if(groups[i+1]?.[0]!==2)throw Error('DXF 区段格式错误。');section=groups[++i][1];continue;}
    if(code===0&&v==='ENDSEC') {section='';continue;}
    if(section==='HEADER'&&code===9&&v==='$INSUNITS')units=finite(groups[i+1]?.[1]);
    if(!['ENTITIES','BLOCKS'].includes(section)||code!==0)continue;
    // Stable handles let conversion diagnostics refer back to the guarded source record.
    groups.splice(i+1,0,[5,`studio-${raw.length+1}`]);
    const body:Group[]=[];while(groups[i+1]&&groups[i+1][0]!==0){const group=groups[++i];if(group[0]===5)group[1]=`studio-${raw.length+1}`;body.push(group);}
    const r:DxfRecord={type:v,groups:body,children:[],id:'',layer:''};r.id=value(r,5)??`${v} ${raw.length+1}`;r.layer=value(r,8)??'0';raw.push(r);
    if(raw.length>10_000)throw Error('DXF 实体超过 10,000 个，包含顶点。');
  }
  const records:DxfRecord[]=[];
  for(let i=0;i<raw.length;i++) {
    const r=raw[i];
    if(r.type==='POLYLINE') {
      while(raw[i+1]?.type==='VERTEX')r.children.push(raw[++i]);
      if(raw[i+1]?.type!=='SEQEND')throw Error(`${r.id} 的 POLYLINE 缺少结束标记 SEQEND。`);
      r.children.push(raw[++i]);
    }else if(['VERTEX','SEQEND'].includes(r.type))throw Error(`${r.id} 的 ${r.type} 没有对应的多段线。`);
    records.push(r);
  }
  return {records,units,text:groups.map(g=>g.join('\n')).join('\n')};
}
function guard(r:DxfRecord) {
  for(const entity of [r,...r.children]) {
    for(const [code,v] of entity.groups) {
      if(code>=10&&code<=59)finite(v);
      if(code>=60&&code<=99&&!/^[+-]?\d+$/.test(v))throw Error('DXF 整数字段无效。');
      if((code>=30&&code<=38||code===39)&&finite(v)!==0)throw Error('仅支持标高、Z 坐标和厚度均为零的图形。');
      if([210,220].includes(code)&&finite(v)!==0)throw Error('仅支持垂直于 XY 平面的拉伸方向。');
      if(code===230&&![1,-1].includes(finite(v)))throw Error('仅支持垂直于 XY 平面的拉伸方向。');
    }
    const flags=finite(value(entity,70),0);
    if(entity.type==='POLYLINE'&&(flags&~129)!==0)throw Error('仅支持普通二维 POLYLINE。请移除样条拟合、网格和三维标记。');
    if(entity.type==='VERTEX'&&flags!==0)throw Error('仅支持普通二维 VERTEX 记录。');
  }
  if(r.type==='LWPOLYLINE') {
    const count=finite(value(r,90));
    if(!Number.isInteger(count)||count<2||count>5000||count!==r.groups.filter(g=>g[0]===10).length)throw Error('LWPOLYLINE 的顶点数量无效。');
  }
}
function bulge(from:Point,to:Point,b:number,tolerance:number,output:Ring) {
  if(!Number.isFinite(b))throw Error('多段线的凸度必须是有限数。');
  const dx=to[0]-from[0],dy=to[1]-from[1],chord=Math.hypot(dx,dy);
  if(b===0||chord*Math.abs(b)/2<=tolerance) {append(output,to);return;}
  if(chord===0)throw Error('弧形边的两个端点重合。');
  const k=(1-b*b)/(4*b),center:Point=[(from[0]+to[0])/2-dy*k,(from[1]+to[1])/2+dx*k],radius=chord*(1+b*b)/(4*Math.abs(b));
  ellipse(center,[radius,0],[0,radius],Math.atan2(from[1]-center[1],from[0]-center[0]),4*Math.atan(b),tolerance,output);
  output[output.length-1]=to;
}
function spline(entity:DxfEntity,tolerance:number):Ring {
  const points=entity.controlPoints??[],knots=entity.knots??[],degree=entity.degree??0;
  if(!Number.isInteger(degree)||degree<1||degree>3||points.length<=degree||points.length>5000)throw Error('SPLINE 的次数必须为 1 至 3，且控制点数量必须有效。');
  const weights=entity.weights??points.map(()=>1);
  if(weights.length!==points.length||weights.some(w=>!Number.isFinite(w)||w<=0))throw Error('SPLINE 权重必须是有限正数。');
  if(knots.length!==points.length+degree+1||knots.some((v,i)=>!Number.isFinite(v)||i>0&&v<knots[i-1]))throw Error('SPLINE 节点向量无效。');
  if(points.some(p=>![p.x,p.y,p.z??0].every(Number.isFinite)||(p.z??0)!==0))throw Error('SPLINE 控制点无效或不在 XY 平面上。');
  const low=knots[degree],high=knots[points.length];if(!(high>low))throw Error('SPLINE 参数范围为空。');
  const spans=[...new Set(knots.slice(degree,points.length+1))];
  if(spans.slice(1,-1).some(k=>knots.filter(v=>v===k).length>degree))throw Error('不连续的 SPLINE 无法构成单个轮廓。');
  // Evaluate each polynomial knot span in homogeneous coordinates using dxf.
  // Degrees 1–3 can all be represented exactly as cubic rational Beziers.
  const homogeneous=points.map((p,i)=>[p.x*weights[i],p.y*weights[i],weights[i]]);
  const project=(p:number[]):Point=>[p[0]/p[2],p[1]/p[2]];
  const output:Ring=[];
  const flatten=(control:number[][],budget:number,depth=0)=>{
    if(depth>32)throw Error('SPLINE 细分次数超过上限。');
    const projected=control.map(project);
    if(projected.slice(1,-1).every(p=>pointSegmentDistance(p,projected[0],projected[3])<=budget)) {append(output,projected[3]);return;}
    const left=[control[0]],right=[control[3]];let row=control;
    while(row.length>1){row=row.slice(1).map((p,i)=>p.map((v,j)=>(v+row[i][j])/2));left.push(row[0]);right.unshift(row[row.length-1]);}
    flatten(left,budget,depth+1);flatten(right,budget,depth+1);
  };
  for(let i=1;i<spans.length;i++) {
    const samples=[0,1/3,2/3,1].map(t=>bSpline(Math.max(0,Math.min(1,(spans[i-1]+t*(spans[i]-spans[i-1])-low)/(high-low))),degree,homogeneous,knots));
    const [p0,a,b,p3]=samples;
    const p1=p0.map((v,j)=>(2*(27*a[j]-8*v-p3[j])-(27*b[j]-v-8*p3[j]))/18);
    const p2=p0.map((v,j)=>(2*(27*b[j]-v-8*p3[j])-(27*a[j]-8*v-p3[j]))/18);
    const control=[p0,p1,p2,p3];
    if(control.some(p=>p.some(v=>!Number.isFinite(v))||p[2]<=0))throw Error('SPLINE 节点区间无效。');
    // dxf rounds evaluations to nine decimal places; reserve an error budget
    // before applying the rational Bezier convex-hull subdivision bound.
    const precision=1e-7*(1+Math.max(...control.flatMap(p=>project(p).map(Math.abs))))/Math.min(...control.map(p=>p[2]));
    if(precision>=tolerance)throw Error('设置的公差低于 SPLINE 的计算精度，请增大公差。');
    if(!output.length)append(output,project(p0));
    flatten(control,tolerance-precision);
  }
  return output;
}
function join(chains:Chain[],issues:string[]):{contours:Contour[];gaps:number;adjustment:number} {
  const endpoints=chains.flatMap((c,i)=>[{p:c.points[0],edge:i,end:0},{p:c.points[c.points.length-1],edge:i,end:1}]);
  const neighbors=endpoints.map(()=>[] as number[]),cells=new Map<string,number[]>();
  const tolerance=.01;
  for(let i=0;i<endpoints.length;i++) {
    const p=endpoints[i].p,x=Math.floor(p[0]/tolerance),y=Math.floor(p[1]/tolerance);
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const j of cells.get(`${x+dx},${y+dy}`)??[]) {
      const q=endpoints[j].p;if(Math.hypot(p[0]-q[0],p[1]-q[1])<=tolerance){neighbors[i].push(j);neighbors[j].push(i);}
    }
    const key=`${x},${y}`;cells.set(key,[...(cells.get(key)??[]),i]);
  }
  const visited=new Set<number>(),contours:Contour[]=[];let gaps=0,adjustment=0;
  for(let i=0;i<chains.length;i++) {
    if(visited.has(i))continue;
    const component=new Set<number>([i]),queue=[i];
    for(let at=0;at<queue.length;at++)for(const e of [queue[at]*2,queue[at]*2+1])for(const neighbor of neighbors[e]) {
      const edge=endpoints[neighbor].edge;if(!component.has(edge)){component.add(edge);queue.push(edge);}
    }
    for(const edge of component)visited.add(edge);
    if([...component].some(edge=>neighbors[edge*2].length!==1||neighbors[edge*2+1].length!==1)) {
      issues.push(`${[...component].map(e=>chains[e].id).join(', ')} 存在未闭合端点，或无法确定 0.01 mm 范围内的端点连接方式。请排除这些轮廓或修复原图。`);continue;
    }
    let current=i*2;const ring:Ring=[];let curved=false,componentAdjustment=0;
    const walked=new Set<number>();
    do {
      const edge=endpoints[current].edge;if(walked.has(edge))throw Error('连接 DXF 轮廓时重复经过同一条边。');walked.add(edge);
      const chain=chains[edge],points=current%2?[...chain.points].reverse():chain.points;
      const entryNeighbor=endpoints[neighbors[current][0]].p,entry=points[0];
      const exitIndex=edge*2+(current%2?0:1),exit=points[points.length-1],exitNeighbor=endpoints[neighbors[exitIndex][0]].p;
      const entryPoint:Point=[(entry[0]+entryNeighbor[0])/2,(entry[1]+entryNeighbor[1])/2];
      const exitPoint:Point=[(exit[0]+exitNeighbor[0])/2,(exit[1]+exitNeighbor[1])/2];
      const gap=Math.hypot(exit[0]-exitNeighbor[0],exit[1]-exitNeighbor[1]);
      if(gap>0){gaps++;adjustment=Math.max(adjustment,gap/2);componentAdjustment=Math.max(componentAdjustment,gap/2);}
      for(const p of [entryPoint,...points.slice(1,-1),exitPoint])append(ring,p);
      curved ||= chain.curved;current=neighbors[exitIndex][0];
    }while(current!==i*2);
    if(walked.size!==component.size)throw Error('相连的 DXF 图元无法组成单个闭合轮廓。');
    contours.push({ring,entityId:[...component].map(e=>chains[e].id).join(' + '),curved:curved||componentAdjustment>0});
  }
  return {contours,gaps,adjustment};
}
export function importDXF(text:string,fileName:string,options:DXFOptions):ImportReview {
  if(!Number.isFinite(options.scale)||options.scale<=0||!Number.isFinite(options.tolerance)||options.tolerance<=0)throw Error('缩放比例和拟合公差必须大于零。');
  const source=scan(text),{records,units}=source,parsed=parseString(source.text) as DxfFile;
  const unitScales:Record<number,number>={1:25.4,2:304.8,4:1,5:10,6:1000,7:1_000_000,9:.0254,10:914.4,13:.001,14:100,15:10000};
  const scale=unitScales[units]??options.scale,warnings:string[]=[],issues:string[]=[],unsupported=new Map<string,number>();
  warnings.push(unitScales[units]?`DXF 的 INSUNITS 为 ${units}，每个绘图单位对应 ${scale} mm。`:`DXF 缺少 INSUNITS 或其值 ${units} 不受支持。按所选比例，每个绘图单位对应 ${scale} mm。`);
  const byHandle=new Map(records.map(r=>[r.id,r])),blocks=new Map(parsed.blocks.map(b=>[b.name,b]));
  const supported=['LINE','ARC','CIRCLE','ELLIPSE','LWPOLYLINE','POLYLINE','SPLINE','INSERT'];
  for(const r of records)if(!supported.includes(r.type)&&!['BLOCK','ENDBLK'].includes(r.type))unsupported.set(r.type,(unsupported.get(r.type)??0)+1);
  const layers:string[]=[],contours:Contour[]=[],chains:Chain[]=[];let totalVertices=0,expanded=0;
  const visit=(entity:DxfEntity,parent:Matrix,inheritedLayer:string,path:string[])=>{
    if(++expanded>10_000)throw Error('DXF 展开后超过 10,000 个实体。');
    const r=byHandle.get(entity.handle);if(!r||!supported.includes(entity.type))return;
    const layer=entity.layer&&entity.layer!=='0'?entity.layer:inheritedLayer;
    if(!layers.includes(layer))layers.push(layer);
    try {
      guard(r);
      if(entity.type==='INSERT') {
        if(!entity.block||path.includes(entity.block)||path.length>=32)throw Error('块引用缺失、循环引用或嵌套层数过多。');
        const block=blocks.get(entity.block);if(!block)throw Error(`找不到块 ${entity.block}。`);
        const blockRecord=records.find(r=>r.type==='BLOCK'&&value(r,2)===block.name);if(blockRecord)guard(blockRecord);
        const rows=entity.rowCount??1,columns=entity.columnCount??1;
        if(![rows,columns].every(n=>Number.isInteger(n)&&n>0)||rows*columns>10_000)throw Error('INSERT 阵列无效或规模过大。');
        const sx=entity.scaleX??1,sy=entity.scaleY??1,angle=(entity.rotation??0)*Math.PI/180,c=Math.cos(angle),sn=Math.sin(angle);
        if(sx===0||sy===0)throw Error('INSERT 缩放比例不能为零。');
        // Compose base-point, scale, rotation and array offsets in DXF order.
        // Keep explicit child layers; only layer 0 inherits from its INSERT.
        const reflect:Matrix=[entity.extrusionZ===-1?-1:1,0,0,1,0,0];
        for(let row=0;row<rows;row++)for(let column=0;column<columns;column++) {
          const x=column*(entity.columnSpacing??0),y=row*(entity.rowSpacing??0);
          const transform:Matrix=[c*sx,sn*sx,-sn*sy,c*sy,(entity.x??0)+c*x-sn*y,(entity.y??0)+sn*x+c*y];
          const matrix=multiply(parent,multiply(reflect,multiply(transform,[1,0,0,1,-(block.x??0),-(block.y??0)])));
          for(const child of block.entities)visit(child,matrix,layer,[...path,block.name]);
        }
        return;
      }
      if(options.layers?!options.layers.includes(layer):layer===SHEET_LAYER)return;
      const matrix=entity.extrusionZ===-1&&['CIRCLE','ARC','LWPOLYLINE','POLYLINE'].includes(entity.type)?multiply(parent,[-1,0,0,1,0,0]):parent;
      const tolerance=options.tolerance/Math.hypot(matrix[0],matrix[1],matrix[2],matrix[3]);
      const point=(p:DxfPoint|undefined):Point=>{
        if(!p||![p.x,p.y,p.z??0].every(Number.isFinite)||p.z&&p.z!==0)throw Error('坐标无效或不在 XY 平面上。');
        return [p.x,p.y];
      };
      let ring:Ring,closed=false,curved=false;
      if(entity.type==='LINE')ring=[point(entity.start),point(entity.end)];
      else if(entity.type==='SPLINE'){ring=spline(entity,tolerance);curved=true;}
      else if(['ARC','CIRCLE','ELLIPSE'].includes(entity.type)) {
        const center=point({x:entity.x!,y:entity.y!});let u:Point,v:Point;
        if(entity.type==='ELLIPSE') {
          u=[entity.majorX!,entity.majorY!];const ratio=entity.axisRatio!;
          if(!Number.isFinite(ratio)||ratio<=0||ratio>1||!Math.hypot(...u))throw Error('椭圆轴参数无效。');
          const sign=entity.extrusionZ===-1?-1:1;v=[-u[1]*ratio*sign,u[0]*ratio*sign];
        }else {
          const radius=entity.r!;if(!Number.isFinite(radius)||radius<=0)throw Error('圆弧半径必须大于零。');
          u=[radius,0];v=[0,radius];
        }
        const start=entity.type==='CIRCLE'?0:entity.startAngle!,end=entity.type==='CIRCLE'?2*Math.PI:entity.endAngle!;
        closed=entity.type==='CIRCLE'||entity.type==='ELLIPSE'&&Math.abs(end-start)>=2*Math.PI-1e-10;
        const sweep=closed?2*Math.PI:((end-start)%(2*Math.PI)+2*Math.PI)%(2*Math.PI);
        if(!Number.isFinite(start)||!Number.isFinite(sweep)||sweep===0)throw Error('曲线的起始角和终止角必须是不同的有限数。');
        ring=[[center[0]+u[0]*Math.cos(start)+v[0]*Math.sin(start),center[1]+u[1]*Math.cos(start)+v[1]*Math.sin(start)]];
        ellipse(center,u,v,start,sweep,tolerance,ring);curved=true;if(closed)ring.pop();
      }else {
        const vertices=entity.vertices??[];
        if(vertices.length<2||vertices.length>5000)throw Error('多段线需要 2 至 5,000 个顶点。');
        const points=vertices.map(point);closed=!!entity.closed;ring=[points[0]];
        for(let i=0;i<points.length-(closed?0:1);i++) {const b=vertices[i].bulge??0;bulge(points[i],points[(i+1)%points.length],b,tolerance,ring);curved ||= b!==0;}
        if(closed)ring.pop();
        if(r.groups.some(([code,v])=>[40,41,43].includes(code)&&finite(v)!==0))warnings.push(`${r.id} 已忽略多段线宽度，按中心线识别轮廓。`);
      }
      ring=ring.map(p=>apply(matrix,p));
      if(ring.some(p=>!p.every(v=>Number.isFinite(v)&&Math.abs(v)<=100_000)))throw Error('坐标超出 100,000 mm 的限制。');
      totalVertices+=ring.length;if(totalVertices>100_000)throw Error('DXF 顶点超过 100,000 个。');
      if(closed)contours.push({ring,entityId:r.id,curved});else chains.push({points:ring,id:r.id,curved});
    }catch(error){if(expanded>10_000||totalVertices>100_000)throw error;issues.push(`图层 ${layer} 中的 ${r.id} 出错。${error instanceof Error?error.message:String(error)}`);}
  };
  for(const entity of parsed.entities)visit(entity,[scale,0,0,scale,0,0],'0',[]);
  layers.sort();
  const joined=join(chains,issues);contours.push(...joined.contours);
  if(joined.gaps)warnings.push(`已连接 ${joined.gaps} 处不超过 0.01 mm 的断点，端点的最大调整量为 ${joined.adjustment} mm。请在导入前确认预览结果。`);
  const valid:Contour[]=[];
  for(const c of contours)try{valid.push({...c,ring:normalizeRing(c.ring)});}catch(e){issues.push(`${c.entityId} 的轮廓无效。${e instanceof Error?e.message:String(e)}`);}
  const rejected=new Set<number>();
  for(let i=0;i<valid.length;i++)for(let j=0;j<i;j++)if(ringCrosses(valid[i].ring,valid[j].ring)){rejected.add(i);rejected.add(j);issues.push(`${valid[i].entityId} 与 ${valid[j].entityId} 的闭合轮廓相交或重复。`);}
  const parts=contoursToParts(valid.filter((_,i)=>!rejected.has(i)),fileName,'dxf',options.tolerance+joined.adjustment,options.enclosed);
  let offset=0;for(const p of parts){p.preparationPosition=[offset,0];offset+=bounds(p.outer)[2]+10;}
  for(const [type,count] of unsupported)warnings.push(`已排除 ${count} 个不支持的 ${type} 实体。`);
  if(parts.some(p=>p.holes.length))warnings.push('已保留孔洞，暂不支持在孔内排样。');
  const document={name:fileName.replace(/\.dxf$/i,''),parts,settings:{...DEFAULT_SETTINGS}};
  return {document:parts.length?normalizeDocument(document):document,warnings,issues,layers,replace:false};
}
