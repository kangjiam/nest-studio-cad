import {barDrawing,svgDrawing} from './reportDrawings';
import type {Document,Result} from '../model';
import {unitScale,type DisplayUnit} from '../units';
import {bounds} from '../geometry/normalize';
import {documentPlacements} from '../geometry/placements';
import {partLabel} from '../labels';
import {linearData,loadingData,type ExcelData} from './excelData';
import {makeWorkbook,type Diagram} from './excelBook';

type SheetSource={
  mode:'sheet';doc:Document;result?:Result;used?:number;unit:DisplayUnit;ratio?:number;
  count:Map<string,number>;algo:string;passed:boolean;checked:boolean;running:boolean;
};
export type ExcelSource=SheetSource|
  {mode:'linear';layout:Parameters<typeof linearData>[0]}|
  {mode:'load';layout:Parameters<typeof loadingData>[0]};

function sheetData({doc,result,used,unit,ratio,count,algo,passed,checked,running}:SheetSource):ExcelData{
  const placements=result?.placements??documentPlacements(doc);
  const names=new Map(doc.parts.map(part=>[part.id,partLabel(part)]));
  const total=doc.parts.reduce((n,p)=>n+p.quantity,0);
  const dim=(label:string)=>label+' ('+unit+')';
  const size=(mm:number)=>mm/unitScale(unit);
  const data:ExcelData={
    metrics:[
      [result||passed?'材料利用率':'预估利用率',ratio!==undefined&&Number.isFinite(ratio)&&ratio<=100?ratio/100:'—','percent'],
      [dim('材料幅宽'),size(doc.settings.materialWidthMm)],
      [dim(result?'用料长度':'手排长度'),used===undefined?'—':size(used)],
      ['零件种类（种）',doc.parts.length],[result?'已排数量（件）':'画布数量（件）',placements.length],
      ['需求数量（件）',total],['未排数量（件）',Math.max(0,total-placements.length)]
    ],
    settings:[
      ['排样方式',result?'算法排样':'手动排布'],['几何校验',passed?'几何校验通过':checked?'未通过几何校验':'待校验'],
      ['排样算法',algo],['材料类型','矩形板材'],[dim('零件间距'),size(doc.settings.clearanceMm)]
    ],
    tables:[{
      name:'用料明细',headers:['序号','零件名称',dim('外接宽度'),dim('外接高度'),'画布数量','需求数量','未排数量'],
      rows:doc.parts.map((part,i)=>{
        const [x,y,x1,y1]=bounds(part.outer),n=count.get(part.id)??0;
        return [i+1,partLabel(part),size(x1-x),size(y1-y),n,part.quantity,Math.max(0,part.quantity-n)];
      })
    },{
      name:'排样坐标',headers:['序号','零件名称','副本序号',dim('X'),dim('Y'),'旋转角度 (°)'],
      rows:placements.map((p,i)=>[i+1,names.get(p.partId)??p.partId,p.copyIndex+1,size(p.xMm),size(p.yMm),p.angleDeg])
    }]
  };
  if(running)data.settings.push(['排样状态','正在搜索，数据可能变化']);
  return data;
}

export async function downloadReportExcel(source:ExcelSource,drawings:Element[],title:string,
  project:string|undefined,signal:AbortSignal){
  if(signal.aborted)return;
  const data=source.mode==='linear'?linearData(source.layout):source.mode==='load'?loadingData(source.layout):sheetData(source);
  const images:Diagram[]=[];
  for(const el of drawings){
    if(signal.aborted)return;
    images.push(source.mode==='linear'?barDrawing(el):await svgDrawing(el));
    if(images.length%12===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  if(signal.aborted)return;
  const bytes=makeWorkbook(title,project,data,images);
  const file=new Blob([bytes.buffer as ArrayBuffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const name=['Nest Studio',title,project].filter(Boolean).join('_')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').slice(0,100).replace(/[. ]+$/,'');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file);link.download=name+'.xlsx';
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
