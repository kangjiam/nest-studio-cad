import type {CargoRow} from './csv';
import type {LoadInput,LoadPlan,Placement,Size} from './solver';
import {checkLoadPlan} from './validate';
import {checkFootprint,orientPrism,prismVolume} from './prism';
import {validRotation,withRotation} from './orientation';

export type BinFields={length:string;width:string;height:string;capacity:string;limit:string};
export type Draft={bin:BinFields;items:CargoRow[];goal:LoadInput['goal']};
export type Job={draft:Draft;plan?:LoadPlan};
export const storageKey='nest-studio.loading.v1';
export const presets=[
  {name:'纸箱',length:'600',width:'400',height:'400'},
  {name:'托盘',length:'1200',width:'1000',height:'1500'},
  {name:'货厢',length:'2400',width:'1200',height:'1400'},
  {name:'长货厢',length:'6000',width:'2400',height:'2400'},
];
export const newCargo=():CargoRow=>({name:'',length:'',width:'',height:'',quantity:'1',weight:'0',rotation:'upright',stackable:true});
export const emptyDraft=():Draft=>({bin:{length:'2400',width:'1200',height:'1400',capacity:'',limit:''},items:[],goal:'count'});
export function example():Draft{
  const draft=emptyDraft();
  draft.bin.capacity='1200';
  draft.bin.limit='1';
  draft.items=[
    ['整机箱','600','400','400','12','18'],
    ['周转箱','400','400','350','12','12.5'],
    ['配件箱','400','300','300','10','6'],
    ['工具箱','800','400','300','9','15'],
    ['零件盒','300','300','250','12','3'],
  ].map(([name,length,width,height,quantity,weight])=>({...newCargo(),name,length,width,height,quantity,weight}));
  return draft;
}
export const names=(d:Draft)=>d.items.map((p,i)=>p.name.trim()||'货物 '+(i+1));
export const volume=prismVolume;
const validSide=(s:string)=>/^\d+$/.test(s)&&+s>=1&&+s<=100000;
// A temporarily empty field keeps its last good outline. Resize from its
// actual extents, not from a possibly blank preceding field value.
export type EditField=Exclude<keyof CargoRow,'footprint'|'manualTurn'>;
export function editCargo(row:CargoRow,field:EditField,value:string|boolean):CargoRow {
  if(field==='priority'&&!value){
    const {priority,...rest}=row;
    return rest;
  }
  if(field==='rotation')return withRotation(row,value as CargoRow['rotation']);
  const next={...row,[field]:value};
  if(row.footprint&&(field==='length'||field==='width')&&typeof value==='string'&&validSide(value)){
    const axis=field==='length'?0:1;
    const extent=Math.max(...row.footprint.map(p=>p[axis]));
    next.footprint=row.footprint.map(([x,y]):[number,number]=>
      axis===0?[x/extent*+value,y]:[x,y/extent*+value]);
  }
  return next;
}
export const sizeText=(s:Size)=>s.length+' × '+s.width+' × '+s.height;
export const kg=(g:number)=>String(g/1000);
export function m3(n:number){
  return (n/1e9).toLocaleString('zh-CN',{maximumFractionDigits:n<1e6?9:4});
}
export const rate=(n:number,d:number)=>d?(100*n/d).toFixed(2)+'%':'—';
export function metrics(input:LoadInput,boxes:Placement[]){
  let space=0,weight=0,top=0;
  for(const b of boxes){const item=input.items[b.item];space+=volume(item);weight+=item.weight;top=Math.max(top,b.z+b.height);}
  return {space,weight,top,count:boxes.length,utilization:rate(space,volume(input.bin))};
}
export function readInput(draft:Draft):LoadInput {
  const integer=(s:string,field:string,max:number)=>{
    if(!/^\d+$/.test(s)||Number(s)<1||Number(s)>max)
      throw Error(field+'须为 1 到 '+max.toLocaleString('zh-CN')+' 的整数。');
    return Number(s);
  };
  const grams=(s:string,field:string,capacity=false)=>{
    const max=capacity?1e9:1e6;
    if(!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(s)||Number(s)>max||(capacity&&Number(s)===0))
      throw Error(field+'须'+(capacity?'大于 0':'为非负数')+'，上限 '+max.toLocaleString('zh-CN')+' kg，最多三位小数。');
    return Math.round(Number(s)*1000);
  };
  const size=(s:Pick<BinFields,'length'|'width'|'height'>,prefix:string)=>({
    length:integer(s.length,prefix+'长度',100000),
    width:integer(s.width,prefix+'宽度',100000),
    height:integer(s.height,prefix+'高度',100000),
  });
  const b=draft.bin;
  const bin={...size(b,'容器'),limit:b.limit===''?null:integer(b.limit,'容器数量',1000),
    capacity:b.capacity===''?null:grams(b.capacity,'最大载重',true)};
  if(!draft.items.length||draft.items.length>100)throw Error('请添加或导入 1 至 100 种货物。');
  const items=draft.items.map((row,i)=>{
    const label='第 '+(i+1)+' 种货物';
    if(row.name.length>60||/[\r\n\t]/.test(row.name))throw Error(label+'名称请使用 60 字以内的单行文字。');
    const dims:Size=size(row,label);
    if(row.footprint!==undefined){
      try{checkFootprint(row.footprint,dims.length,dims.width);}
      catch(e){throw Error(label+'的底面无效。'+(e as Error).message);}
      dims.footprint=row.footprint;
    }
    if(row.priority!==undefined&&typeof row.priority!=='boolean')throw Error(label+'的优先装载设置无效。');
    if(!validRotation(row))throw Error(label+'的旋转方式或手动方向无效。');
    return {...dims,...(row.priority?{priority:true}:{}),...(row.rotation==='manual'?{manualTurn:row.manualTurn}:{}),quantity:integer(row.quantity,label+'数量',1000),
      weight:grams(row.weight,label+'单重'),rotation:row.rotation,stackable:row.stackable};
  });
  if(items.reduce((n,p)=>n+p.quantity,0)>1000)throw Error('每单最多 1,000 件，请分批装载。');
  return {items,bin,goal:draft.goal};
}

const format='Nest Studio 3D';
export function encode(job:Job){
  if(!job.draft.items.some(r=>r.footprint))return JSON.stringify({format,version:1,...job});
  // Version 1 readers ignore unfamiliar fields. Distinguish polygon jobs to
  // prevent those readers from silently treating them as solids of box volume.
  // Store the outline once per cargo kind and the orientation per placement.
  const plan=job.plan&&{...job.plan,bins:job.plan.bins.map(bin=>bin.map(({footprint,...placement})=>placement))};
  return JSON.stringify({format,version:2,draft:job.draft,plan});
}
export function decode(text:string,allowDraft=false):Job{
  const invalid=()=>{throw Error('请选择 Nest Studio 保存的三维装载单（JSON）。');};
  let data;
  try{data=JSON.parse(text);}catch{return invalid();}
  const d=data?.draft;
  const fields=(o:Record<string,unknown>,keys:string[])=>o&&keys.every(k=>typeof o[k]==='string'&&o[k].length<=60);
  if(data?.format!==format||![1,2].includes(data.version)||!d||!['count','volume'].includes(d.goal)||
    !fields(d.bin,['length','width','height','capacity','limit'])||'axis' in d.bin||!Array.isArray(d.items)||d.items.length>100||
    !d.items.every((p:CargoRow)=>fields(p,['name','length','width','height','quantity','weight'])&&!('axis' in p)&&
        validRotation(p)&&typeof p.stackable==='boolean'&&(p.priority===undefined||typeof p.priority==='boolean')))return invalid();
  const {length,width,height,capacity,limit}=d.bin;
  const draft:Draft={bin:{length,width,height,capacity,limit},goal:d.goal,
    items:d.items.map(({name,length,width,height,quantity,weight,rotation,stackable,footprint,manualTurn,priority}:CargoRow)=>{
      const row:CargoRow={name,length,width,height,quantity,weight,rotation,stackable};
      if(priority)row.priority=true;
      if(rotation==='manual')row.manualTurn=manualTurn;
      if(footprint!==undefined){
        if(data.version!==2||!Array.isArray(footprint)||footprint.length>500)return invalid();
        // Browser drafts may have an unfinished length/width entry.
        const side=(text:string,axis:number)=>validSide(text)?+text:Math.max(...footprint.map(p=>p?.[axis]));
        checkFootprint(footprint,side(length,0),side(width,1));
        row.footprint=footprint;
      }
      return row;
    })};
  if(data.version===2&&!draft.items.some(r=>r.footprint))return invalid();
  if(data.plan){
    const input=readInput(draft);
    if(data.version===2){
      const bins:Placement[][]=data.plan.bins;
      if(!Array.isArray(bins)||bins.length>1000)return invalid();
      const cache=new Map<number,ReturnType<typeof orientPrism>>();
      let count=0;
      for(const bin of bins){
        if(!Array.isArray(bin)||(count+=bin.length)>1000)return invalid();
        for(const p of bin){
          if(!p||typeof p!=='object'||!Number.isInteger(p.item))return invalid();
          const item=input.items[p.item];
          if(!item?.footprint)continue;
          const turn=p.turn;
          if(turn===undefined||!Number.isInteger(turn)||turn<0||turn>=24)return invalid();
          const key=p.item*24+turn;
          if(!cache.has(key))cache.set(key,orientPrism(item,turn));
          const expected=cache.get(key)!;
          // Preserve explicit data so checkLoadPlan can reject conflicting geometry.
          if(p.footprint===undefined)p.footprint=expected.footprint;
          if(p.axis===undefined&&expected.axis)p.axis=expected.axis;
        }
      }
    }
    checkLoadPlan(input,data.plan);
    return {draft,plan:data.plan};
  }
  if(!allowDraft)readInput(draft);
  return {draft};
}
