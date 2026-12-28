import type {LinearBar, LinearInput, LinearPlan} from './solver';

export type Stock = {length:string; quantity:string};
export type Part = Stock & {name:string};
export type Draft = {
  stocks:Stock[]; parts:Part[]; kerf:string; trimStart:string; trimEnd:string;
  goal:LinearInput['goal'];
};
export type Job = {draft:Draft; plan?:LinearPlan};

export const emptyStock=():Stock=>({length:'6000',quantity:''});
export const emptyDraft=():Draft=>({
  stocks:[emptyStock()],parts:[],kerf:'3',trimStart:'0',trimEnd:'0',goal:'length',
});
export const example=():Draft=>({
  ...emptyDraft(),trimStart:'10',trimEnd:'10',
  parts:[
    {name:'立柱',length:'2150',quantity:'4'},
    {name:'横梁',length:'1580',quantity:'5'},
    {name:'斜撑',length:'1200',quantity:'4'},
    {name:'短梁',length:'960',quantity:'3'},
    {name:'拉杆',length:'720',quantity:'3'},
    {name:'连接杆',length:'460',quantity:'5'},
  ],
});

// All arithmetic beyond this point uses integer micrometres, including the balance check.
export function readInput(draft:Draft):LinearInput {
  const mm=(value:string,title:string,allowZero=false)=>{
    if(!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(value)||Number(value)>1_000_000||(!allowZero&&Number(value)===0))
      throw Error(title+'须'+(allowZero?'为非负数':'大于 0')+'，最大 1,000,000 mm，最多 3 位小数。');
    return Math.round(Number(value)*1000);
  };
  const count=(value:string,title:string)=>{
    if(!/^\d+$/.test(value)||Number(value)<1||Number(value)>1_000_000)
      throw Error(title+'须为 1 至 1,000,000 的整数。');
    return Number(value);
  };
  if(!draft.stocks.length||draft.stocks.length>20)throw Error('请填写 1 至 20 种原料。');
  const kerf=mm(draft.kerf,'锯缝宽度',true);
  const trimStart=mm(draft.trimStart,'料头预留',true), trimEnd=mm(draft.trimEnd,'料尾预留',true);
  const stocks=draft.stocks.map((s,i)=>{
    const title='第 '+(i+1)+' 种原料';
    const length=mm(s.length,title+'长度');
    if(length<=trimStart+trimEnd)throw Error(title+'扣除料头和料尾后没有可用长度。');
    return {length,quantity:s.quantity===''?null:count(s.quantity,title+'数量')};
  });
  if(!draft.parts.length||draft.parts.length>200)throw Error('请填写或导入 1 至 200 种零件。');
  const parts=draft.parts.map((p,i)=>{
    const title='第 '+(i+1)+' 行零件';
    if(p.name.length>60||/[\r\n\t]/.test(p.name))throw Error(title+'名称请使用 60 字以内的单行文字。');
    return {length:mm(p.length,title+'长度'),quantity:count(p.quantity,title+'数量')};
  });
  if(parts.reduce((n,p)=>n+p.quantity,0)>5000)throw Error('零件总数超过 5,000 件，请分批下料。');
  return {stocks,parts,kerf,trimStart,trimEnd,goal:draft.goal};
}
export function names(draft:Draft) {
  return draft.parts.map((p,i)=>p.name.trim()||'零件 '+(i+1));
}
export const mm=(length:number)=>String(length/1000);
export const percent=(part:number,whole:number)=>whole?(100*part/whole).toFixed(2)+'%':'—';

export function segments(input:LinearInput,bar:LinearBar) {
  let start=input.trimStart;
  return bar.pieces.map((part,i)=>{
    const length=input.parts[part].length,end=start+length;
    const cut=i<bar.cuts;
    const loss= i+1<bar.pieces.length?input.kerf:bar.kerfLoss-i*input.kerf;
    const segment={start,end,length,part,cut,loss};
    start=end+loss;
    return segment;
  });
}

// Verify stock limits, demand, end cuts and material accounting before displaying or exporting.
export function checkPlan(input:LinearInput,plan:LinearPlan) {
  const fail=()=>{throw Error('下料方案未通过数量或长度校验，请重新计算。');};
  if(!Array.isArray(plan?.bars)||plan.bars.length>5000||!Array.isArray(plan.unplaced)||plan.unplaced.length!==input.parts.length)fail();
  const missing=input.parts.map(p=>p.quantity);
  const available=input.stocks.map(s=>s.quantity??Infinity);
  for(const bar of plan.bars){
    if(!bar||!Number.isInteger(bar.stock)||!input.stocks[bar.stock]||--available[bar.stock]<0||
       !Array.isArray(bar.pieces)||!bar.pieces.length||bar.pieces.length>5000)fail();
    let rest=input.stocks[bar.stock].length-input.trimStart-input.trimEnd;
    for(const i of bar.pieces){
      if(!Number.isInteger(i)||!input.parts[i]||--missing[i]<0)fail();
      rest-=input.parts[i].length;
    }
    const between=(bar.pieces.length-1)*input.kerf;
    rest-=between;
    const last=Math.min(input.kerf,rest);
    if(rest<0||bar.cuts!==bar.pieces.length-Number(rest===0)||
       bar.kerfLoss!==between+last||bar.remainder!==rest-last)fail();
  }
  if(missing.some((n,i)=>plan.unplaced[i]!==n))fail();
}
export function summarize(input:LinearInput, plan:LinearPlan) {
  const perStock=input.stocks.map(()=>0);
  let stock=0,cutCount=0,loss=0,rest=0,placed=0;
  for(const b of plan.bars){
    perStock[b.stock]++;
    stock+=input.stocks[b.stock].length;
    cutCount+=b.cuts;loss+=b.kerfLoss;rest+=b.remainder;placed+=b.pieces.length;
  }
  const trim=(input.trimStart+input.trimEnd)*plan.bars.length;
  const net=stock-trim-loss-rest;
  return {perStock,stock,cutCount,loss,rest,trim,net,placed,
    missing:plan.unplaced.reduce((n,v)=>n+v,0),rate:percent(net,stock)};
}

const format='Nest Studio 1D';
export const storageKey='nest-studio.linear.v1';
export function encode(job:Job) { return JSON.stringify({format,version:1,...job}); }
export function decode(text:string, allowDraft=false):Job {
  const invalid=()=>{throw Error('请选择 Nest Studio 保存的一维下料单（JSON）。');};
  let data;
  try{data=JSON.parse(text);}catch{return invalid();}
  const d=data?.draft;
  const field=(v:unknown)=>typeof v==='string'&&v.length<=60;
  const row=(v:Stock)=>v&&field(v.length)&&field(v.quantity);
  if(data?.format!==format||data.version!==1||!d||
    !Array.isArray(d.stocks)||!d.stocks.length||d.stocks.length>20||!d.stocks.every(row)||
    !Array.isArray(d.parts)||d.parts.length>200||!d.parts.every((p:Part)=>row(p)&&field(p.name))||
    ![d.kerf,d.trimStart,d.trimEnd].every(field)||!['length','bars'].includes(d.goal))return invalid();
  const draft:Draft={stocks:d.stocks.map(({length,quantity}:Stock)=>({length,quantity})),
    parts:d.parts.map(({name,length,quantity}:Part)=>({name,length,quantity})),
    kerf:d.kerf,trimStart:d.trimStart,trimEnd:d.trimEnd,goal:d.goal};
  if(data.plan){
    checkPlan(readInput(draft),data.plan);
    return {draft,plan:data.plan};
  }
  if(!allowDraft)readInput(draft);
  return {draft};
}
