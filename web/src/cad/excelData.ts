import type {Layout as LinearLayout} from '../linear/Results';
import type {Layout as LoadingLayout} from '../loading/Report';
import {checkPlan,segments,summarize} from '../linear/model';
import {metrics,volume} from '../loading/model';
import {checkLoadPlan,placedAxes} from '../loading/validate';
import {rotationLabel} from '../loading/orientation';

export type Value=string|number;
export type Field=[string,Value,'percent'?];
export type DataTable={name:string;headers:string[];rows:Value[][];percent?:number[]};
export type ExcelData={metrics:Field[];settings:Field[];tables:DataTable[]};

const id=(index:number)=>String(index+1).padStart(2,'0');
const mm=(micrometres:number)=>micrometres/1000;
const kg=(grams:number)=>grams/1000;
const m3=(cubicMm:number|bigint)=>Number(cubicMm)/1e9;
const ratio=(net:number,total:number)=>total===0?0:net/total;

export function linearData({input,plan,labels}:LinearLayout):ExcelData{
  checkPlan(input,plan);
  const {stocks,parts,kerf,trimStart,trimEnd}=input;
  const s=summarize(input,plan);
  const names=parts.map((_,i)=>labels[i]?.trim()||'零件 '+(i+1));
  const rest=stocks.map(()=>0),counts=parts.map(()=>0);
  const cuts:Value[][]=[];
  const bars=plan.bars.map((bar,index)=>{
    const length=stocks[bar.stock].length;
    const net=length-trimStart-trimEnd-bar.kerfLoss-bar.remainder;
    rest[bar.stock]+=bar.remainder;
    segments(input,bar).forEach((piece,j)=>{
      const i=piece.part;
      cuts.push([id(index),id(bar.stock),j+1,i+1,names[i],++counts[i],mm(piece.length),
        mm(piece.start),mm(piece.end),piece.cut?j+1:'免切',mm(piece.loss),
        mm(length-trimEnd-piece.end-piece.loss)]);
    });
    return [id(index),id(bar.stock),mm(length),mm(trimStart),mm(trimEnd),bar.pieces.length,
      mm(net),bar.cuts,mm(bar.kerfLoss),mm(bar.remainder),ratio(net,length)];
  });
  return {
    metrics:[
      ['材料利用率',ratio(s.net,s.stock),'percent'],['已下料 (件)',s.placed],
      ['需求总数 (件)',s.placed+s.missing],['未下料 (件)',s.missing],
      ['用料根数 (根)',bars.length],['用料总长 (mm)',mm(s.stock)],['余料总长 (mm)',mm(s.rest)],
      ['切割次数 (刀)',s.cutCount],['成品净长 (mm)',mm(s.net)],
      ['锯缝损耗 (mm)',mm(s.loss)],['头尾预留合计 (mm)',mm(s.trim)]
    ],
    settings:[
      ['下料目标',input.goal==='length'?'用料总长最短':'用料根数最少'],
      ['锯缝宽度 (mm)',mm(kerf)],['料头预留 (mm)',mm(trimStart)],['料尾预留 (mm)',mm(trimEnd)],
      ['切割位置','起点和终点从原料左端量起，终点不含随后锯耗。']
    ],
    tables:[
      {
        name:'原料用量',
        headers:['规格编号','原料长度 (mm)','库存 (根)','用量 (根)','剩余 (根)','用料总长 (mm)','余料合计 (mm)'],
        rows:stocks.map(({length,quantity},i)=>[id(i),mm(length),quantity??'不限',s.perStock[i],
          quantity===null?'不限':quantity-s.perStock[i],mm(length*s.perStock[i]),mm(rest[i])])
      },
      {
        name:'零件完成情况',
        headers:['零件编号','零件名称','长度 (mm)','需求 (件)','已下料 (件)','未下料 (件)','成品净长 (mm)'],
        rows:parts.map(({length,quantity},i)=>[i+1,names[i],mm(length),quantity,counts[i],
          plan.unplaced[i],mm(length*counts[i])])
      },
      {
        name:'逐根统计',
        headers:['料号','规格编号','原料长度 (mm)','料头预留 (mm)','料尾预留 (mm)','已下料 (件)',
          '成品净长 (mm)','刀数 (刀)','锯缝损耗 (mm)','余料 (mm)','材料利用率'],
        rows:bars,percent:[10]
      },
      {
        name:'切割明细',
        headers:['料号','规格编号','切割顺序','零件编号','零件名称','同种零件序号','长度 (mm)',
          '起点 (mm)','终点 (mm)','刀号','随后锯耗 (mm)','切后可用长度 (mm)'],
        rows:cuts
      }
    ]
  };
}


export function loadingData({input,plan,labels}:LoadingLayout):ExcelData{
  checkLoadPlan(input,plan);
  const {bin,items}=input;
  const priority=items.some(s=>s.priority);
  const names=items.map((_,i)=>labels[i]?.trim()||'货物 '+(i+1));
  const counts=items.map(()=>0);
  const total=items.reduce((n,item)=>n+item.quantity,0);
  const capacity=volume(bin);
  // A single bin fits safely in an integer, but the combined volume need not.
  const available=BigInt(capacity)*BigInt(plan.bins.length);
  let whole=0n,fraction=0,weight=0;
  const detail:Value[][]=[];
  const bins=plan.bins.map((boxes,b)=>{
    const stat=metrics(input,boxes);
    // Irregular bases can produce fractional cubic millimetres. Keep the
    // integer accumulator for large jobs without dropping their fractions.
    const integral=Math.trunc(stat.space);
    whole+=BigInt(integral);
    fraction+=stat.space-integral;
    weight+=stat.weight;
    boxes.forEach((p,j)=>{
      const i=p.item,item=items[i];
      detail.push([b+1,j+1,i+1,names[i],++counts[i],p.x,p.y,p.z,p.length,p.width,p.height,
        placedAxes(item,p)!,kg(item.weight),m3(volume(p))]);
    });
    return [b+1,stat.count,m3(stat.space),ratio(stat.space,capacity),stat.top,kg(stat.weight),
      bin.capacity===null?'不限':kg(bin.capacity-stat.weight),m3(capacity-stat.space)];
  });
  const occupied=Number(whole)+fraction,remaining=Number(available-whole)-fraction;
  return {
    metrics:[
      ['体积利用率',ratio(Number(occupied),Number(available)),'percent'],
      ['已装载 (件)',detail.length],['需求总数 (件)',total],['未装载 (件)',total-detail.length],
      ['用箱数量 (箱)',bins.length],['装载体积 (m³)',m3(occupied)],['货物总重 (kg)',kg(weight)],
      ['已用箱总容积 (m³)',m3(available)],['剩余容积 (m³)',m3(Math.max(0,remaining))]
    ],
    settings:[
      ['装载目标',input.goal==='count'?'优先装入更多件数':'优先装入更大体积'],
      ['容器内长 (mm)',bin.length],['容器内宽 (mm)',bin.width],['容器内高 (mm)',bin.height],
      ['单箱容积 (m³)',m3(capacity)],['单箱限重 (kg)',bin.capacity===null?'不限':kg(bin.capacity)],
      ['可用箱数 (箱)',bin.limit??'不限'],['坐标原点','容器左前下角，X 沿长、Y 沿宽、Z 向上。']
    ],
    tables:[
      {
        name:'分箱统计',
        headers:['箱号','已装载 (件)','装载体积 (m³)','体积利用率','装载高度 (mm)','重量 (kg)','剩余载重 (kg)','剩余容积 (m³)'],
        rows:bins,percent:[3]
      },
      {
        name:'货物汇总',
        headers:['货物编号','货物名称','原长 (mm)','原宽 (mm)','原高 (mm)','单重 (kg)','单件体积 (m³)',
          '旋转方式','允许顶面堆叠','需求 (件)','已装载 (件)','未装载 (件)','已装重量 (kg)',...priority?['优先装载']:[]],
        rows:items.map((item,i)=>[i+1,names[i],item.length,item.width,item.height,kg(item.weight),m3(volume(item)),
          rotationLabel(item),item.stackable?'是':'否',item.quantity,counts[i],plan.unplaced[i],kg(item.weight*counts[i]),...priority?[item.priority?'是':'否']:[]])
      },
      {
        name:'装载明细',
        headers:['箱号','箱内顺序','货物编号','货物名称','同种货物序号','X (mm)','Y (mm)','Z (mm)',
          '装载长 (mm)','装载宽 (mm)','装载高 (mm)','朝向 (X×Y×Z)','单重 (kg)','体积 (m³)'],
        rows:detail
      }
    ]
  };
}
