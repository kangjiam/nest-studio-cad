import type {Size,LoadInput,LoadPlan} from './solver';
import {checkLoadPlan,placedAxes} from './validate';
import {checkFootprint,prismVolume} from './prism';
import {axesText,rotationLabel,validRotation,type RotationChoice} from './orientation';

export type CargoRow=RotationChoice&{
  name:string; length:string; width:string; height:string; quantity:string;
  weight:string; stackable:boolean; priority?:boolean;
  footprint?:[number,number][];
};
type Column=Exclude<keyof CargoRow,'manualTurn'>;
type Row=(string|number)[];
const fields:Column[]=['name','length','width','height','quantity','weight','rotation','stackable'];
const required=fields.slice(1,5);
const stackText=(allowed:boolean)=>allowed?'是':'否';

function invalid(line:number, reason:string):never {
  throw Error(`第 ${line} 行，${reason}。`);
}

function delimiterFor(text:string):string {
  const first=text.search(/\S/);
  if(first<0) invalid(1,'表格为空，请粘贴或导入货物数据');
  let quoted=false, delimiter=',';
  for(let i=text.lastIndexOf('\n',first)+1;i<text.length;i++){
    const c=text[i];
    if(c==='"') quoted=!quoted;
    if(quoted) continue;
    if(c==='\n') break;
    if(c===','||c===';'||c==='\t') delimiter=c;
  }
  return delimiter;
}

// Keep physical line numbers even across blank lines and quoted newlines.
function* records(text:string){
  const delimiter=delimiterFor(text);
  let line=1, start=1, cells:string[]=[], field='', quoted=false, closed=false;
  for(let i=0;i<=text.length;i++){
    const c=text[i];
    if(quoted){
      if(c===undefined) invalid(start,'引号未闭合');
      if(c==='"'){
        if(text[i+1]==='"'){field+='"';i++;}
        else {quoted=false;closed=true;}
      } else {
        if(c==='\n') line++;
        field+=c;
      }
    } else if(c===delimiter||c==='\n'||c===undefined){
      cells.push(field.trim());
      if(c===delimiter){
        if(cells.length===10) invalid(start,'列数过多，请检查分隔符或用双引号括起货物名称和底面轮廓');
      } else {
        if(cells.some(Boolean)||closed||(cells.length>1&&delimiter!=='\t')) yield {line:start,cells};
        cells=[];
        start=++line;
      }
      field='';closed=false;
    } else if(closed){
      if(!/\s/.test(c)) invalid(line,'结束引号后应为分隔符或换行');
    } else if(c==='"'){
      if(field.trim()) invalid(line,'字段中的双引号需要写成两个双引号，并用双引号括起整个字段');
      field='';quoted=true;
    } else field+=c;
  }
}

const normalized=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/[\s_()\[\]/-]/g,'');
function column(value:string):Column|undefined {
  const key=normalized(value);
  if(/^(货物名称|货品名称|货物名|货品名|货物|货品|名称|品名|货号|产品名称|name|item|itemname|cargo|cargoname|sku)$/.test(key)) return 'name';
  if(/^(长|长度|长边|length|l)(mm|毫米)?$/.test(key)) return 'length';
  if(/^(宽|宽度|width|w)(mm|毫米)?$/.test(key)) return 'width';
  if(/^(高|高度|height|h)(mm|毫米)?$/.test(key)) return 'height';
  if(/^(数量|货物数量|件数|需求数量|需求量|qty|quantity|count|pcs)(件|个|箱|pcs)?$/.test(key)) return 'quantity';
  if(/^(重量|单重|单件重|单件重量|每件重量|weight|unitweight)(kg|千克|公斤)?$/.test(key)) return 'weight';
  if(/^(旋转|旋转限制|旋转方式|旋转规则|允许旋转|朝向|方向|摆放方向|rotation|orientation)$/.test(key)) return 'rotation';
  if(/^(允许顶面堆叠|是否允许顶面堆叠|顶面允许堆叠|顶面可堆叠|顶面堆叠|允许堆叠|可堆叠|可叠放|允许叠放|是否可堆叠|堆叠|堆叠限制|stackable|stacking)$/.test(key)) return 'stackable';
  if(/^(优先装载|优先|priority)$/.test(key))return 'priority';
  if(/^(底面轮廓|footprint)(mm|毫米)?$/.test(key))return 'footprint';
}

function rotation(value:string,line:number):RotationChoice {
  if(!value)return {rotation:'upright'};
  // Keep the signed axes in the existing rotation column. In particular,
  // do not use normalized() here, since it strips every minus sign.
  if(/^(手动旋转|manual)/i.test(value)){
    const requested=value.normalize('NFKC').replace(/^(手动旋转|manual)/i,'')
      .replace(/\s/g,'').replace(/−/g,'-').toUpperCase();
    for(let manualTurn=0;manualTurn<24;manualTurn++){
      if(requested===axesText(manualTurn).replace(/ /g,''))return {rotation:'manual',manualTurn};
    }
    invalid(line,'手动旋转须提供有效的长宽高朝向，例如“手动旋转 长+X 宽+Z 高-Y”');
  }
  const key=normalized(value);
  if(/^(固定|固定方向|固定朝向|不旋转|禁止旋转|不可旋转|不允许旋转|fixed)$/.test(key)) return {rotation:'fixed'};
  if(/^(仅水平旋转|水平旋转|水平|仅水平|保持直立|直立|保持高度|高度固定|仅平转|upright)$/.test(key)) return {rotation:'upright'};
  if(/^(任意直角旋转|任意正交旋转|任意正交六方向|任意正交|任意|任意旋转|自由|自由旋转|六向|六方向|六向旋转|free)$/.test(key)) return {rotation:'free'};
  invalid(line,'旋转方式请填写固定方向、仅水平旋转、任意直角旋转或手动旋转及朝向');
}

function stackable(value:string,line:number):boolean {
  if(!value) return true;
  const key=value.normalize('NFKC').toLowerCase();
  if(/^(1|true|yes|y|是|允许|可|可以|允许堆叠|可堆叠|可叠放|允许叠放)$/.test(key)) return true;
  if(/^(0|false|no|n|否|禁止|不可|不允许|禁止堆叠|不可堆叠|禁止叠放|不可叠放|不允许堆叠)$/.test(key)) return false;
  invalid(line,'允许顶面堆叠请填写“是”或“否”');
}

function integer(text:string,label:string,max:number,line:number):string {
  if(!/^\d+$/.test(text)||Number(text)<1||Number(text)>max)
    invalid(line,label+'须为 1 至 '+max.toLocaleString('zh-CN')+' 的整数');
  return String(Number(text));
}

export function parseCargoTable(text:string):CargoRow[] {
  const rows:CargoRow[]=[];
  let header:Column[]|undefined, headerLine=1, total=0;
  for(const {cells,line} of records(text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n'))){
    if(!header&&!rows.length){
      const labels=cells.map(column);
      if(required.filter(key=>labels.includes(key)).length>=2){
        if(labels.includes(undefined)||new Set(labels).size!==cells.length||required.some(key=>!labels.includes(key)))
          invalid(line,'请检查表头，须包含长、宽、高（mm）和数量，选填列请参考模板，不可重复');
        header=labels as Column[];
        headerLine=line;
        continue;
      }
    }
    const order=header??(cells.length===4?required:fields);
    if(cells.length>8&&!header?.includes('footprint')&&!header?.includes('priority'))
      invalid(line,'列数超过 8 列，请检查分隔符或添加“底面轮廓(mm)”或“优先装载”表头');
    if(cells.length<4||cells.length>order.length||order.slice(cells.length).some(key=>required.includes(key)))
      invalid(line,'列数不符，请填写长、宽、高和数量，并检查分隔符和表头');
    if(rows.length>=100) invalid(line,'货物种类不能超过 100 种');
    const value=(key:Column)=>cells[order.indexOf(key)]??'';
    const name=value('name')||'货物 '+(rows.length+1);
    if(name.length>60||/[\r\n\t]/.test(name)) invalid(line,'货物名称须为 60 字以内的单行文字，不可包含制表符');
    const length=integer(value('length'),'长度(mm)',100_000,line);
    const width=integer(value('width'),'宽度(mm)',100_000,line);
    const height=integer(value('height'),'高度(mm)',100_000,line);
    const quantity=integer(value('quantity'),'数量',1000,line);
    total+=Number(quantity);
    if(total>1000) invalid(line,'货物总数不能超过 1,000 件');
    const weight=value('weight')||'0';
    if(!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(weight)||Number(weight)>1_000_000)
      invalid(line,'单重须在 0 至 1,000,000 kg 之间，最多 3 位小数');
    const row:CargoRow={name,length,width,height,quantity,weight:String(Number(weight)),
      ...rotation(value('rotation'),line),stackable:stackable(value('stackable'),line)};
    const priority=value('priority').normalize('NFKC').toLowerCase();
    if(/^(1|true|yes|y|是|优先)$/.test(priority))row.priority=true;
    else if(priority&&!/^(0|false|no|n|否|普通)$/.test(priority))invalid(line,'优先装载请填写“是”或“否”');
    const shape=value('footprint');
    if(shape){
      try{row.footprint=JSON.parse(shape);}
      catch{invalid(line,'底面轮廓应为 JSON 顶点数组，例如 [[0,0],[100,0],[0,50]]');}
      try{checkFootprint(row.footprint,+length,+width);}
      catch(e){invalid(line,'底面轮廓无效，'+(e as Error).message.replace(/。$/,''));}
    }
    if(!validRotation(row))invalid(line,'手动旋转需要提供异形货物的底面轮廓');
    rows.push(row);
  }
  if(!rows.length) invalid(headerLine,'请在表头下方添加货物数据');
  return rows;
}

function cell(value:string|number):string {
  let text=String(value);
  // CSV quotes do not prevent Excel from interpreting a cell as a formula.
  if(/^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text)) text="'"+text;
  return /[",;\t\r\n]|^\s|\s$/.test(text)?'"'+text.replaceAll('"','""')+'"':text;
}

function csv(rows:Row[]):string {
  return '\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}

export function cargoTableCsv(rows:CargoRow[],template=false):string {
  const shapes=rows.some(row=>row.footprint),priority=template||rows.some(row=>row.priority);
  return csv([
    ['货物名称','长(mm)','宽(mm)','高(mm)','数量','单重(kg)','旋转','允许顶面堆叠',...shapes?['底面轮廓(mm)']:[],...priority?['优先装载']:[]],
    ...rows.map(r=>[r.name,r.length,r.width,r.height,r.quantity,r.weight,rotationLabel(r),stackText(r.stackable),
      ...shapes?[r.footprint?JSON.stringify(r.footprint):'']:[],...priority?[stackText(!!r.priority)]:[]]),
  ]);
}

// Maintain exact integer box volumes and six fractional digits of mm³ for
// polygon footprints, even with 1,000 large containers in the same order.
const volume=(s:Size)=>{
  const mm3=prismVolume(s);
  const whole=Math.trunc(mm3);
  return BigInt(whole)*1_000_000n+BigInt(Math.round((mm3-whole)*1e6));
};
const kg=(grams:number)=>grams/1000;
function m3(v:bigint):string {
  const digits=v.toString().padStart(16,'0');
  const decimal=digits.slice(-15).replace(/0+$/,'');
  return digits.slice(0,-15)+(decimal?'.'+decimal:'');
}
const percent=(v:bigint,total:bigint)=>total?(100*Number(v)/Number(total)).toFixed(2)+'%':'—';

export function loadListCsv(input:LoadInput,plan:LoadPlan,names:string[]):string {
  checkLoadPlan(input,plan);
  const {bin,items}=input;
  const shapes=items.some(s=>s.footprint),priority=items.some(s=>s.priority);
  const tipped=plan.bins.some(box=>box.some(p=>(p.turn??0)>=4));
  const sectionColumns=tipped?['原底面水平转角(°)','截面平面','装载截面轮廓(mm)']:shapes?['底面转角(°)']:[];
  const name=(i:number)=>names[i]?.trim()||'货物 '+(i+1);
  const counts=items.map(()=>0);
  const perBin=volume(bin), available=perBin*BigInt(plan.bins.length);
  const detail:Row[]=[], missing:Row[]=[];
  let totalWeight=0, occupied=0n;
  const boxes=plan.bins.map((placements,b)=>{
    let weight=0, used=0n, top=0;
    placements.forEach((p,j)=>{
      const i=p.item, item=items[i];
      const sectionPlane=p.axis==='x'?'YZ':p.axis==='y'?'XZ':'XY';
      weight+=item.weight;
      used+=volume(item);
      top=Math.max(top,p.z+p.height);
      detail.push([b+1,j+1,i+1,name(i),++counts[i],p.x,p.y,p.z,p.length,p.width,p.height,
        placedAxes(item,p)!,kg(item.weight),m3(volume(item)),rotationLabel(item),stackText(item.stackable),
        ...shapes?[p.turn===undefined?'':p.turn%4*90]:[],
        ...tipped?(p.footprint?[sectionPlane,JSON.stringify(p.footprint)]:['','']):[]]);
    });
    totalWeight+=weight;
    occupied+=used;
    return [b+1,placements.length,kg(weight),bin.capacity===null?'不限':kg(bin.capacity-weight),
      top,m3(used),m3(perBin-used),percent(used,perBin)];
  });
  const summaries=items.map((item,i)=>{
    const v=volume(item), left=plan.unplaced[i];
    if(left) missing.push([i+1,name(i),left,kg(item.weight*left),m3(v*BigInt(left))]);
    return [i+1,name(i),item.length,item.width,item.height,kg(item.weight),m3(v),
      rotationLabel(item),stackText(item.stackable),item.quantity,counts[i],left,
      ...shapes?[item.footprint?JSON.stringify(item.footprint):'']:[],...priority?[stackText(!!item.priority)]:[]];
  });
  const demand=items.reduce((n,item)=>n+item.quantity,0);
  return csv([
    ['三维装载清单'],
    ['装载目标',input.goal==='count'?'优先装入更多件':'优先装入更大体积'],
    ['容器内长(mm)',bin.length],['容器内宽(mm)',bin.width],['容器内高(mm)',bin.height],
    ['单箱容积(m³)',m3(perBin)],['单箱最大载重(kg)',bin.capacity===null?'不限':kg(bin.capacity)],
    ['可用箱数',bin.limit??'不限'],['已用箱数',boxes.length],
    ['需求总数(件)',demand],['已装(件)',detail.length],['未装(件)',demand-detail.length],
    ['已装总重(kg)',kg(totalWeight)],['已用箱总容积(m³)',m3(available)],
    ['装载体积(m³)',m3(occupied)],['剩余容积(m³)',m3(available-occupied)],['体积利用率',percent(occupied,available)],
    [],['分箱统计'],
    ['箱号','已装(件)','已装重量(kg)','剩余载重(kg)','装载高度(mm)','装载体积(m³)','剩余容积(m³)','体积利用率'],
    ...boxes,
    [],['货物汇总'],
    ['货物编号','货物名称','原长(mm)','原宽(mm)','原高(mm)','单重(kg)','单件体积(m³)','旋转限制','允许顶面堆叠','需求(件)','已装(件)','未装(件)',...shapes?['底面轮廓(mm)']:[],...priority?['优先装载']:[]],
    ...summaries,
    [],['未装清单'],
    ['货物编号','货物名称','未装数量(件)','未装总重(kg)','未装体积(m³)'],
    ...(missing.length?missing:[['全部装入']]),
    [],['逐件装载明细'],
    ['各箱以左前底角为原点，X 沿长度，Y 沿宽度，Z 向上。坐标为货物左前底角。请按箱内顺序装载。'],
    [(tipped?'长方体':'')+'朝向表示对应 X、Y、Z 轴的货物原始尺寸，边长相同时列出一种等效朝向。'],
    ...items.some(s=>s.rotation==='manual')?[['手动旋转按原长、宽、高标注各自指向的容器轴，所有同种货物按该方向装载。']]:[],
    ...tipped?[
      ['异形货物先按标注角度俯视逆时针旋转，再按朝向倒置或侧放。±X、±Y 指原高度的朝向。'],
      ['装载截面顶点相对装载外接框左前下角，按截面平面中的坐标轴顺序读取，沿另一轴拉伸至装载尺寸。'],
    ]:shapes?[['异形底面顶点坐标相对原外接框左前角。俯视逆时针旋转后，将新外接框左前下角对齐装载坐标。']]:[],
    ['箱号','箱内顺序','货物编号','货物名称','同种货物序号','X(mm)','Y(mm)','Z(mm)','装载长(mm)','装载宽(mm)','装载高(mm)','朝向(X×Y×Z)','单重(kg)','体积(m³)','旋转限制','允许顶面堆叠',...sectionColumns],
    ...detail,
  ]);
}
