import { DOMParser, XMLSerializer, type Element as XMLElement } from '@xmldom/xmldom';
import { loadSerialWasm } from '../wasm';
import { DEFAULT_SETTINGS,newPart,type Part,type Point,type Ring } from '../model';
import { area,bounds,inside,normalizeDocument,normalizeRing,ringCrosses } from '../geometry/normalize';
import { apply,multiply,append,bezier,type Matrix } from '../geometry/flatten';
import { localize,type ImportReview } from './sparrow';

// Initialized only for SVG imports, not other geometry-worker tasks.
let svg_paths: typeof import('../../wasm/pkg/sparrow_web').svg_paths;
export const initializeSVG=async()=>{const wasm=await loadSerialWasm();await wasm.default();svg_paths=wasm.svg_paths;};
type Contour={ring:Ring;entityId:string;curved:boolean};
type Command=['M'|'L'|'Q'|'C'|'Z',...number[]];
type ResolvedSVG={height:number;paths:{id:string;commands:Command[];transform:Matrix;rule:'evenodd'|'nonzero'}[]};
export type SVGOptions={scale:number;tolerance:number};
const attr=(e:XMLElement,name:string)=>e.hasAttribute(name)?e.getAttribute(name)!:undefined;

function hierarchy(contours:Contour[]):number[] {
  const rings=contours.map(c=>normalizeRing(c.ring)),areas=rings.map(r=>Math.abs(area(r))),parent=rings.map(()=>-1);
  for(let i=0;i<rings.length;i++)for(let j=i+1;j<rings.length;j++) {
    if(ringCrosses(rings[i],rings[j]))throw Error(`轮廓 ${contours[i].entityId} 和 ${contours[j].entityId} 相切或相交，无法判断内外关系。`);
    const a=inside(rings[i][0],rings[j]),b=inside(rings[j][0],rings[i]);
    if(a&&(parent[i]===-1||areas[j]<areas[parent[i]]))parent[i]=j;
    if(b&&(parent[j]===-1||areas[i]<areas[parent[j]]))parent[j]=i;
  }
  return parent;
}
function compound(contours:Contour[],rule:'evenodd'|'nonzero'):Contour[] {
  const parents=hierarchy(contours);
  return contours.filter((c,i)=>{
    let winding=0,depth=0,p=parents[i];
    while(p!==-1){winding+=Math.sign(area(contours[p].ring));depth++;p=parents[p];}
    return rule==='evenodd' || (winding===0)!==(winding+Math.sign(area(c.ring))===0);
  });
}
export function contoursToParts(contours:Contour[],fileName:string,format:'svg'|'dxf',tolerance:number,enclosed:'holes'|'parts'):Part[] {
  const parent=hierarchy(contours),depth=parent.map((p)=>{let d=0;while(p!==-1){d++;p=parent[p];}return d;});
  return contours.flatMap((c,i)=>{
    if(enclosed==='holes'&&depth[i]%2===1)return [];
    const holes=enclosed==='holes'?contours.filter((_,j)=>parent[j]===i).map(h=>h.ring):[];
    const part=localize({...newPart(c.ring,c.entityId),holes,source:{format,fileName,entityId:c.entityId},
      approximationToleranceMm:c.curved||contours.some((h,j)=>parent[j]===i&&h.curved)?tolerance:0});
    return [part];
  });
}
function pathContours(commands:Command[],m:Matrix,tolerance:number,id:string):Contour[] {
  const contours:Contour[]=[];let ring:Ring=[],start:Point=[0,0],current:Point=[0,0],curved=false,closed=false;
  const finish=()=>{if(ring.length){if(!closed)throw Error('开放路径无法作为零件。请先在原图中闭合或移除该路径。');contours.push({ring,entityId:id,curved});ring=[];}};
  for(const segment of commands) {
    const cmd=segment[0].toUpperCase(),v=segment.slice(1) as number[];
    if(!v.every(Number.isFinite))throw Error('路径指令包含非有限数值。');
    switch(cmd) {
      case 'M':finish();start=[v[0],v[1]];current=start;ring=[apply(m,start)];closed=false;curved=false;break;
      case 'L':current=[v[0],v[1]];append(ring,apply(m,current));closed=false;break;
      case 'C':bezier([current,[v[0],v[1]],[v[2],v[3]],[v[4],v[5]]].map(p=>apply(m,p as Point)),tolerance,ring);current=[v[4],v[5]];curved=true;closed=false;break;
      case 'Q':bezier([current,[v[0],v[1]],[v[2],v[3]]].map(p=>apply(m,p as Point)),tolerance,ring);current=[v[2],v[3]];curved=true;closed=false;break;
      case 'Z':current=start;closed=true;break;
      default:throw Error(`暂不支持路径指令 ${cmd}。`);
    }
  }
  finish();return contours;
}
export function importSVG(text:string,fileName:string,options:SVGOptions):ImportReview {
  if(!Number.isFinite(options.scale)||options.scale<=0||!Number.isFinite(options.tolerance)||options.tolerance<=0||options.tolerance>100)throw Error('缩放比例和拟合公差必须是有限正数，公差不能超过 100 mm。');
  if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('SVG 不允许使用 XML 实体和 DOCTYPE 声明。');
  if(/<\?xml-stylesheet\b/i.test(text))throw Error('不支持外部 SVG 样式表，请将样式嵌入 SVG 文件。');
  const document=new DOMParser({onError:(_level,message)=>{throw Error(`SVG 的 XML 格式有误。${message}`);}}).parseFromString(text,'image/svg+xml');
  const root=document.documentElement;if(!root||root.localName!=='svg')throw Error('缺少有效的 SVG 根元素。');
  const warnings:string[]=[],ids=new Set<string>();let nodes=0;
  // Keep resource limits and Studio-specific decorations outside SVG interpretation.
  const inspect=(node:XMLElement,depth:number)=>{
    if(++nodes>10_000||depth>64)throw Error('SVG 元素超过 10,000 个，或 XML 嵌套深度超过 64 层。');
    const tag=node.localName??node.tagName;
    if(['script','foreignObject','animate','animateTransform','set'].includes(tag))throw Error(`SVG 中禁止使用 ${tag} 元素。`);
    for(let i=0;i<node.attributes.length;i++) {
      const a=node.attributes.item(i)!;
      if(a.name==='xml:base')throw Error('不支持 SVG 的 xml:base 引用，请仅使用文件内部引用。');
      if(/^on/i.test(a.name)||(['href','xlink:href'].includes(a.name)&&!a.value.startsWith('#')))throw Error(`${tag} 中包含禁止使用的事件处理程序或外部引用。`);
    }
    const id=attr(node,'id');if(id){if(ids.has(id))throw Error(`SVG 中的 ID ${id} 重复。`);ids.add(id);}
    if(tag==='metadata'||attr(node,'data-sparrow-decoration')==='true') {node.parentNode?.removeChild(node);return;}
    if(['text','image','line'].includes(tag)) {warnings.push(`已排除 ${id??tag}（${tag}）。仅闭合的矢量轮廓可作为零件。`);node.parentNode?.removeChild(node);return;}
    for(const child of Array.from(node.childNodes))if(child.nodeType===1)inspect(child as XMLElement,depth+1);
  };
  inspect(root,0);
  // Studio exports use responsive CSS sizing around explicit physical dimensions.
  const style=attr(root,'style');
  if(style)root.setAttribute('style',style.split(';').filter(entry=>!/^\s*(width|height)\s*:\s*100%\s*$/.test(entry)).join(';'));
  if(attr(root,'preserveAspectRatio')?.includes('slice'))warnings.push('已按 preserveAspectRatio 的 slice 模式缩放，保留根元素的完整切割轮廓，不按视口裁剪。');
  const rw=attr(root,'width'),rh=attr(root,'height'),ambiguous=(!rw&&!rh)||[rw,rh].some(v=>v?.includes('%'));
  const scale=ambiguous?options.scale:25.4/96;
  if(ambiguous)warnings.push(`无法确定 SVG 的实际尺寸。按所选比例，每个绘图单位对应 ${scale} mm。`);
  let resolved:ResolvedSVG;
  try {resolved=JSON.parse(svg_paths(new XMLSerializer().serializeToString(document)));}
  catch(error){
    const detail=error instanceof Error?error.message:String(error);
    const explanations:Record<string,string>={
      'SVG exceeds 10 MiB.':'SVG 文件超过 10 MiB。',
      'Clipping, masks and filters need conversion to explicit cutting outlines before import.':
        '导入前请将裁剪、蒙版和滤镜效果转换为实际的切割轮廓。',
      'SVG exceeds 10,000 expanded paths.':'SVG 展开后超过 10,000 条路径。',
      'SVG exceeds 100,000 path segments.':'SVG 路径段超过 100,000 个。',
    };
    throw Error(Object.hasOwn(explanations,detail)?explanations[detail]:`无法解析 SVG。${detail}`);
  }
  const matrix:Matrix=[scale,0,0,-scale,0,resolved.height*scale];
  const entities:Contour[][]=[];let totalVertices=0;
  for(const [i,path] of resolved.paths.entries()) {
    const id=path.id||`path ${i+1}`;
    const contours=pathContours(path.commands,multiply(matrix,path.transform),options.tolerance,id);
    totalVertices+=contours.reduce((n,c)=>n+c.ring.length,0);
    if(totalVertices>100_000)throw Error('SVG 顶点超过 100,000 个。');
    entities.push(compound(contours,path.rule));
  }
  warnings.push('仅有描边的闭合轮廓也可作为零件。描边宽度不计入零件尺寸或切缝宽度。');
  const parts=entities.flatMap((contours,i)=>{
    const items=contoursToParts(contours,fileName,'svg',options.tolerance,'holes');
    // Keep imported IDs intact. Only unnamed paths get a generated display name.
    if(!resolved.paths[i].id)for(const part of items)part.name=`路径 ${i+1}`;
    return items;
  });
  if(entities.some(e=>e.length>1))warnings.push('复合轮廓可能生成多种零件，孔洞按原图的填充规则识别。');
  if(parts.some(p=>p.holes.length))warnings.push('已保留孔洞，暂不支持在孔内排样。');
  if(!parts.length)throw Error('未找到可见的闭合矢量轮廓。');
  let offset=0;for(const p of parts){p.preparationPosition=[offset,0];offset+=bounds(p.outer)[2]+10;}
  return {document:normalizeDocument({name:fileName.replace(/\.svg$/i,''),parts,settings:{...DEFAULT_SETTINGS}}),warnings,replace:false};
}
