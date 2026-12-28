import { bounds, normalizeDocument, normalizePart,scalePart } from '../geometry/normalize';
import { ellipse } from '../geometry/flatten';
import { newPart,type Ring } from '../model';
import { importSparrow,localize } from '../import/sparrow';
import { importSVG,initializeSVG } from '../import/svg';
import { importDXF } from '../import/dxf';
import { importProject } from '../import/project';
import { liveGeometry } from '../geometry/live';
import {libraryDocument} from '../import/library';
import {editSelection} from '../geometry/manipulate';
import {arrangePreparation,labelPoints} from '../geometry/preparation';
import { exportSVG } from '../export/svg';
import { exportProjectArchive } from '../export/zip';
import type { GeometryReply, GeometryRequest } from './protocol';

self.onmessage=async({data}: MessageEvent<GeometryRequest>)=>{
  const ids={runId:data.runId,documentRevision:data.documentRevision};
  try {
    let reply: GeometryReply;
    switch(data.type) {
      case 'shape': {
        const dimensions=data.shape==='polygon'?[]:data.shape==='circle'?[data.width]:[data.width,data.height];
        if(!dimensions.every(v=>Number.isFinite(v)&&v>0&&v<=100_000))throw Error('零件尺寸必须大于零且不超过 100,000 mm。');
        let outer:Ring;
        if(data.shape==='rectangle')outer=[[0,0],[data.width,0],[data.width,data.height],[0,data.height]];
        else if(data.shape==='circle') {outer=[[data.width, data.width/2]];ellipse([data.width/2,data.width/2],[data.width/2,0],[0,data.width/2],0,2*Math.PI,.01,outer);outer.pop();}
        else outer=data.points ?? [];
        const b=bounds(outer),part=normalizePart(localize({...newPart(outer,{rectangle:'矩形',circle:'圆形',polygon:'多边形'}[data.shape]),preparationPosition:[b[0],b[1]],approximationToleranceMm:data.shape==='circle'?.01:0}));
        reply={...ids,type:'part',part};break;
      }
      case 'normalize': reply={...ids,type:'normalized',document:normalizeDocument(data.document)}; break;
      case 'prepare-layout':reply={...ids,type:'normalized',document:arrangePreparation(data.document,data.pinnedIds,data.compact)};break;
      case 'label-points':reply={...ids,type:'label-points',points:labelPoints(data.parts)};break;
      case 'library':reply={...ids,type:'normalized',document:libraryDocument(data.text,data.fileName)};break;
      case 'edit-selection':reply={...ids,type:'normalized',document:editSelection(data.document,data.ids,data.edit,data.refs)};break;
      case 'resize': {
        const part=data.document.parts.find(p=>p.id===data.partId);if(!part)throw Error('该零件已不存在。');
        const b=bounds(part.outer),factor=data.sizeMm/(b[data.axis+2]-b[data.axis]);
        reply={...ids,type:'normalized',document:normalizeDocument({...data.document,parts:data.document.parts.map(p=>p.id===part.id?scalePart(p,factor):p)})};break;
      }
      case 'import': {
        if(!data.files.length || data.files.some(f=>new Blob([f.text]).size>10*1024*1024) || data.files.reduce((n,f)=>n+new Blob([f.text]).size,0)>25*1024*1024) throw Error('单个文件不能超过 10 MiB，每次导入的文件总大小不能超过 25 MiB。');
        if(data.files.some(f=>f.text.trimStart().startsWith('<')))await initializeSVG();
        const reviews=data.files.map(f=>{
          const text=f.text.trimStart();
          if(text.startsWith('<'))return importSVG(f.text,f.name,{scale:data.scale,tolerance:data.tolerance??.01});
          if(text.startsWith('{')) {
            if('schemaVersion' in JSON.parse(text)) {
              if(data.files.length!==1)throw Error('请单独打开项目文件，之后可另行添加图纸。');
              return importProject(text);
            }
            return importSparrow(f.text,f.name,data.scale);
          }
          if(/^0[ \t]*(?:\r\n|\n|\r)[ \t]*SECTION\b/.test(text)||text.startsWith('AutoCAD Binary DXF'))return importDXF(f.text,f.name,{scale:data.scale,tolerance:data.tolerance??.01,enclosed:data.enclosed??'holes',layers:data.layers});
          throw Error(`不支持文件“${f.name}”的内容。请导出闭合轮廓的 SVG、受支持的 ASCII DXF 或 sparrow 实例 JSON。图片需要先描摹，三维文件需要先投影到平面。`);
        });
        if(reviews[0].replace) {reply={...ids,type:'import-review',review:reviews[0]};break;}
        const combined={...reviews[0].document,parts:reviews.flatMap(r=>r.document.parts)};
        const document=combined.parts.length?normalizeDocument(combined):combined;
        reply={...ids,type:'import-review',review:{document,warnings:reviews.flatMap(r=>r.warnings),issues:reviews.flatMap(r=>r.issues??[]),layers:[...new Set(reviews.flatMap(r=>r.layers??[]))].sort(),replace:false}};
        break;
      }
      case 'export': reply={...ids,type:'export-result',bundle:exportSVG(data.document,data.result,data.dxfVersion)}; break;
      case 'archive': reply={...ids,type:'archive-result',archive:exportProjectArchive(data.document,data.documentRevision,data.result)};break;
      case 'live-preview':reply={...ids,type:'live-frame',sequence:data.sequence,geometry:liveGeometry(data.document,data.result)};break;
    }
    if(reply.type==='archive-result') self.postMessage(reply,[reply.archive.buffer as ArrayBuffer]);
    else self.postMessage(reply);
  } catch(error) {
    const message=error instanceof SyntaxError && (data.type==='import'||data.type==='library')
      ? '无法解析 JSON，请检查文件格式和内容是否完整。'
      : error instanceof Error?error.message:String(error);
    self.postMessage({...ids,type:'error',message} satisfies GeometryReply);
  }
};
