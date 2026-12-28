import type {LinearInput, LinearPlan} from './solver';
import {checkPlan, mm, percent, segments, summarize} from './model';

type PartRow = {name:string; length:string; quantity:string};
type Column = keyof PartRow;
type Row = (string | number)[];

function invalid(line:number, reason:string):never {
  throw Error(`第 ${line} 行，${reason}。`);
}

// In a headerless table the final field is numeric. A different separator
// inside the name (for example a comma in a tab-separated name) is harmless.
function delimiterFor(text:string):string {
  const first=text.search(/\S/);
  if(first<0) invalid(1,'表格为空，请粘贴或导入零件数据');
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
        if(cells.length===3) invalid(start,'列数超过 3 列，请检查分隔符或用双引号括起零件名称');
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

function column(value:string):Column|undefined {
  const label=value.normalize('NFKC').toLowerCase().replace(/[\s_()\[\]/-]/g,'');
  if(/^(?:零件名称|零件名|零件|名称|品名|件名|部件名称|零件编号|编号|name|part|partname|partno|partid|id)$/.test(label)) return 'name';
  if(/^(?:长度|零件长度|下料长度|切割长度|成品长度|长|length|len|partlength|cutlength)(?:mm|毫米)?$/.test(label)) return 'length';
  if(/^(?:数量|件数|需求数量|需求量|下料数量|零件数量|qty|quantity|count|demand|pcs)(?:件|个|pcs)?$/.test(label)) return 'quantity';
}

export function parsePartTable(text:string):PartRow[] {
  const parts:PartRow[]=[];
  let fields:Column[]|undefined, total=0, headerLine=1;
  for(const {line,cells} of records(text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n'))){
    if(!fields){
      if(cells.length<2) invalid(line,'请用制表符、逗号或分号分隔长度和数量');
      const labels=cells.map(column);
      if(labels.filter(Boolean).length>=2){
        if(labels.includes(undefined)||new Set(labels).size!==labels.length||!labels.includes('length')||!labels.includes('quantity'))
          invalid(line,'表头中需要长度(mm)和数量，可另加零件名称，不能有重复列或其他列');
        fields=labels as Column[];
        headerLine=line;
        continue;
      }
      fields=cells.length===3?['name','length','quantity']:['length','quantity'];
    }
    if(cells.length!==fields.length) invalid(line,`需要 ${fields.length} 列，实际有 ${cells.length} 列`);
    const name=cells[fields.indexOf('name')]||`零件 ${parts.length+1}`;
    const length=cells[fields.indexOf('length')], quantity=cells[fields.indexOf('quantity')];
    if(parts.length>=200) invalid(line,'零件种类不能超过 200 种');
    if(name.length>60||/[\r\n\t]/.test(name)) invalid(line,'零件名称须为 60 字以内的单行文字，不可包含制表符');
    if(!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(length)||Number(length)<=0||Number(length)>1_000_000)
      invalid(line,'长度必须大于 0 且不超过 1,000,000 mm，最多保留 3 位小数');
    if(!/^\d+$/.test(quantity)||Number(quantity)<=0) invalid(line,'数量必须是正整数');
    total+=Number(quantity);
    if(total>5000) invalid(line,'零件总数不能超过 5,000 件');
    parts.push({name,length:String(Number(length)),quantity:String(Number(quantity))});
  }
  if(!parts.length) invalid(headerLine,'请在表头下方添加零件数据');
  return parts;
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

export function partTableCsv(parts:PartRow[]):string {
  return csv([['零件名称','长度(mm)','数量'],...parts.map(p=>[p.name,p.length,p.quantity])]);
}

export function cutListCsv(input:LinearInput,plan:LinearPlan,names:string[]):string {
  checkPlan(input,plan);
  const {stocks,parts,kerf,trimStart,trimEnd}=input;
  const totals=summarize(input,plan);
  const name=(i:number)=>names[i]?.trim()||`零件 ${i+1}`;
  const counts=parts.map(()=>0);
  const remainder=stocks.map(()=>0);
  const pieces:Row[]=[];
  const bars=plan.bars.map((bar,b)=>{
    const stock=stocks[bar.stock].length, end=stock-trimEnd;
    const net=stock-trimStart-trimEnd-bar.kerfLoss-bar.remainder;
    remainder[bar.stock]+=bar.remainder;
    segments(input,bar).forEach((segment,i)=>{
      const p=segment.part;
      pieces.push([b+1,i+1,p+1,name(p),++counts[p],mm(segment.length),mm(segment.start),mm(segment.end),
        segment.cut?i+1:'免切',mm(segment.loss),mm(end-segment.end-segment.loss)]);
    });
    return [b+1,bar.stock+1,mm(stock),mm(trimStart),mm(trimEnd),bar.pieces.length,mm(net),bar.cuts,
      mm(bar.kerfLoss),mm(bar.remainder),percent(net,stock)];
  });
  return csv([
    ['一维下料清单'],
    ['下料目标',input.goal==='length'?'用料总长最短':'用料根数最少'],
    ['锯缝宽度(mm)',mm(kerf)],['每根料头预留(mm)',mm(trimStart)],['每根料尾预留(mm)',mm(trimEnd)],
    ['需求总数(件)',totals.placed+totals.missing],['已下料(件)',totals.placed],['未下料(件)',totals.missing],
    ['用料根数',bars.length],['用料总长(mm)',mm(totals.stock)],['成品净长(mm)',mm(totals.net)],
    ['利用率',totals.rate],['总刀数',totals.cutCount],['锯缝损耗(mm)',mm(totals.loss)],
    ['头尾预留合计(mm)',mm(totals.trim)],['余料合计(mm)',mm(totals.rest)],
    [],['原料汇总'],
    ['原料编号','原料长度(mm)','库存(根)','使用根数','剩余根数','用料总长(mm)','余料合计(mm)'],
    ...stocks.map(({length,quantity},i)=>[i+1,mm(length),quantity??'不限',totals.perStock[i],
      quantity===null?'不限':quantity-totals.perStock[i],mm(length*totals.perStock[i]),mm(remainder[i])]),
    [],['零件汇总'],
    ['零件编号','零件名称','长度(mm)','需求数量(件)','已下料(件)','未下料(件)','成品净长(mm)'],
    ...parts.map(({length,quantity},i)=>[i+1,name(i),mm(length),quantity,counts[i],plan.unplaced[i],mm(length*counts[i])]),
    [],['逐根用料明细'],
    ['料号','原料编号','原料长度(mm)','料头预留(mm)','料尾预留(mm)','下料数量(件)','成品净长(mm)','刀数','锯耗(mm)','余料(mm)','利用率'],
    ...bars,
    [],['逐件切割明细'],
    ['起止位置从原料头部 0 mm 起算，终点不含锯缝。头尾预留已包含修边损耗，刀数不含修边。'],
    ['料号','切割次序','零件编号','零件名称','同种零件序号','长度(mm)','起点(mm)','终点(mm)','刀号','本刀锯耗(mm)','切后可用长度(mm)'],
    ...pieces,
  ]);
}
