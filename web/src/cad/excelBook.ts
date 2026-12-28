// SpreadsheetML for local, portable exports. This module is loaded only when
// the Excel button is used. All geometry and worksheet parts stay in the file.
import {zip,type ZipEntry} from '../zip';
import type {DataTable,ExcelData,Field,Value} from './excelData';

export type Diagram={label:string;bytes:Uint8Array;width:number;height:number};
type Anchor=Diagram&{row:number};
const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const drawing='http://schemas.openxmlformats.org/drawingml/2006/';
const clean=(s:string)=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/gu,'')
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const col=(i:number)=>String.fromCharCode(66+i); // column A is the left margin
const span=(s:string)=>Array.from(s).reduce((n,c)=>n+(c.charCodeAt(0)>255?2:1),0);
const lines=(s:string,w:number)=>s.split(/\r?\n/).reduce((n,line)=>n+Math.max(1,Math.ceil(span(line)/w)),0);

function font(size:number,color:string,bold=false){
  return `<font>${bold?'<b/>':''}<sz val="${size}"/><color rgb="FF${color}"/><name val="Microsoft YaHei"/></font>`;
}
const fonts=['<font><sz val="11"/><name val="Calibri"/></font>',font(10,'192F49'),
  font(15,'FFFFFF',true),font(10,'445F7C'),font(10,'194C80',true),font(10,'FFFFFF',true),font(12,'155A99',true)];
const fills=['<fill><patternFill patternType="none"/></fill>','<fill><patternFill patternType="gray125"/></fill>',
  ...['224E82','E4EFFA','F2F6FB','316899','FFFFFF'].map(color=>
    `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`)];
const formats=['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
function format(fontId:number,fillId:number,align='left',numFmtId=0,rule=true){
  formats.push(`<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${+rule}" xfId="0" applyFont="1" applyFill="1" applyAlignment="1" applyNumberFormat="1" applyBorder="1"><alignment horizontal="${align}" vertical="center" wrapText="${numFmtId===0?1:0}"${align==='center'?'':' indent="1"'}/></xf>`);
  return formats.length-1;
}
const titleStyle=format(2,2,'left',0,false),subStyle=format(3,4),section=format(4,3),label=format(3,4);
const heading=format(5,5,'center'),featured=format(6,3,'right',10);
const rowStyles=[6,4].map(fill=>({
  text:format(1,fill),integer:format(1,fill,'right',3),decimal:format(1,fill,'right',164),
  tiny:format(1,fill,'right',11),percent:format(1,fill,'right',10)
}));
function valueStyle(v:Value,percent=false,index=0){
  const styles=rowStyles[index%2];
  return typeof v==='string'?styles.text:percent?styles.percent:Number.isInteger(v)?styles.integer:
    Math.abs(v)<.000001?styles.tiny:styles.decimal;
}
function styles(){
  return xml+`<styleSheet xmlns="${main}">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00####"/></numFmts>
<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD4E0EE"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${formats.length}">${formats.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

// Always encode user input as literal strings, even if a name starts with "=".
// SpreadsheetML also reserves the sequence _xNNNN_ inside strings.
function cell(address:string,v:Value,style:number){
  const tag=`<c r="${address}" s="${style}"`;
  if(typeof v==='number'&&Number.isFinite(v))return tag+`><v>${v}</v></c>`;
  const text=clean(typeof v==='string'?v:'—').replace(/_([xX][0-9a-fA-F]{4}_)/g,'_x005F_$1');
  return tag+` t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
}

class Sheet {
  rows:string[]=[];
  merges:string[]=[];
  images:Anchor[]=[];
  filter='';
  constructor(readonly widths:number[],title:string,project:string){
    this.band(title,titleStyle,34);
    this.band(project,subStyle,Math.max(24,17*lines(project,this.width-8)+5));
    this.row('',7);
  }
  get width(){return this.widths.reduce((a,b)=>a+b,0)}
  get last(){return col(this.widths.length-1)}
  get next(){return this.rows.length+1}
  row(body:string,height:number){
    this.rows.push(`<row r="${this.next}" ht="${Math.min(height,409)}" customHeight="1">${body}</row>`);
  }
  band(text:string,style:number,height:number){
    this.merges.push(`<mergeCell ref="B${this.next}:${this.last}${this.next}"/>`);
    this.row(cell('B'+this.next,text,style),height);
  }
  fields(name:string,fields:Field[]){
    this.band(name,section,24);
    for(let i=0;i<fields.length;i+=2){
      let body='',height=23;
      fields.slice(i,i+2).forEach(([key,v,kind],j)=>{
        const addr=col(j*2+1)+this.next;
        body+=cell(col(j*2)+this.next,key,label);
        body+=cell(addr,v,kind==='percent'&&typeof v==='number'?featured:valueStyle(v));
        const wide=!j&&i+1===fields.length&&typeof v==='string'&&span(v)>22;
        if(wide)this.merges.push(`<mergeCell ref="${addr}:E${this.next}"/>`);
        if(typeof v==='string')height=Math.max(height,lines(v,wide?72:22)*17+7);
      });
      this.row(body,height);
    }
    this.row('',8);
  }
  diagram(img:Diagram){
    this.band(img.label,section,Math.max(23,lines(img.label,this.width-8)*17+6));
    this.images.push({...img,row:this.next});
    this.row('',Math.ceil(img.height*.75)+9);
  }
  toXml(){
    const cols=[2.6,...this.widths].map((width,i)=>
      `<col min="${i+1}" max="${i+1}" width="${width}" customWidth="1"/>`).join('');
    const pane=this.filter?'<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="B5" sqref="B5"/>':'';
    return xml+`<worksheet xmlns="${main}" xmlns:r="${rel}">
<sheetPr><tabColor rgb="${this.filter?'FF4579AA':'FF1C4778'}"/><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="B1:${this.last}${this.rows.length}"/>
<sheetViews><sheetView showGridLines="0" workbookViewId="0">${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="18"/><cols>${cols}</cols><sheetData>${this.rows.join('')}</sheetData>
${this.filter?'<autoFilter ref="'+this.filter+'"/>':''}
<mergeCells count="${this.merges.length}">${this.merges.join('')}</mergeCells>
<printOptions horizontalCentered="1"/><pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
<pageSetup paperSize="9" orientation="${this.width>120?'landscape':'portrait'}" fitToWidth="1" fitToHeight="0"/>
<headerFooter><oddFooter>&amp;LNest Studio&amp;R第 &amp;P 页 / 共 &amp;N 页</oddFooter></headerFooter>
${this.images.length?'<drawing r:id="rId1"/>':''}</worksheet>`;
  }
}

function details(table:DataTable,project:string){
  const {headers,rows,percent}=table;
  const widths=headers.map((key,i)=>{
    let w=Math.max(12,span(key)+6,key.includes('名称')?24:0);
    for(const row of rows){
      const v=row[i];
      if(typeof v==='string')w=Math.max(w,Math.min(48,span(v)+5));
      else w=Math.max(w,Number.isInteger(v)?String(v).length+7:Math.floor(Math.log10(Math.abs(v)||1))+15,16);
    }
    return w;
  });
  const sheet=new Sheet(widths,'Nest Studio    /    '+table.name,project);
  sheet.row(headers.map((key,i)=>cell(col(i)+'4',key,heading)).join(''),30);
  for(const [n,row] of rows.entries()){
    let height=21;
    const body=row.map((v,i)=>{
      if(typeof v==='string')height=Math.max(height,lines(v,widths[i]-4)*16+5);
      return cell(col(i)+sheet.next,v,valueStyle(v,percent?.includes(i),n));
    });
    sheet.row(body.join(''),height);
  }
  if(rows.length)sheet.filter=`B4:${sheet.last}${sheet.rows.length}`;
  return sheet;
}

function relationships(parts:[string,string][]){
  return xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    parts.map(([type,target],i)=>`<Relationship Id="rId${i+1}" Type="${rel}/${type}" Target="${target}"/>`).join('')+
    '</Relationships>';
}
function addDiagrams(entries:ZipEntry[],images:Anchor[]){
  const anchors=images.map(({label,width,height,bytes,row},i)=>{
    const extent=`cx="${width*9525}" cy="${height*9525}"`;
    entries.push({name:`xl/media/image${i+1}.png`,data:bytes});
    return `<xdr:oneCellAnchor>
<xdr:from><xdr:col>1</xdr:col><xdr:colOff>114300</xdr:colOff><xdr:row>${row-1}</xdr:row><xdr:rowOff>57150</xdr:rowOff></xdr:from>
<xdr:ext ${extent}/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i+1}" name="图 ${i+1}" descr="${clean(label)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>
<xdr:blipFill><a:blip r:embed="rId${i+1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${extent}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
</xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
  });
  entries.push(
    {name:'xl/worksheets/_rels/sheet1.xml.rels',data:relationships([['drawing','../drawings/drawing1.xml']])},
    {name:'xl/drawings/_rels/drawing1.xml.rels',data:relationships(images.map((_,i)=>['image',`../media/image${i+1}.png`]))},
    {name:'xl/drawings/drawing1.xml',data:xml+`<xdr:wsDr xmlns:xdr="${drawing}spreadsheetDrawing" xmlns:a="${drawing}main" xmlns:r="${rel}">${anchors.join('')}</xdr:wsDr>`}
  );
}

export function makeWorkbook(title:string,project:string|undefined,data:ExcelData,images:Diagram[]){
  const summary=new Sheet([28,28,28,28],'Nest Studio    /    '+title,project?'项目　'+project:'报表概览');
  summary.fields('方案汇总',data.metrics);
  summary.fields('工艺参数',data.settings);
  for(const image of images)summary.diagram(image);
  const sheets=[summary,...data.tables.map(t=>details(t,title+(project?'　·　'+project:'')))];
  const names=['报表概览',...data.tables.map(t=>t.name)];
  const tabs=names.map((name,i)=>`<sheet name="${clean(name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`);
  const types=['<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>','<Default Extension="png" ContentType="image/png"/>'];
  const entries:ZipEntry[]=[];
  function add(path:string,kind:string,data:string){
    types.push(`<Override PartName="/xl/${path}" ContentType="application/vnd.openxmlformats-officedocument.${kind}+xml"/>`);
    entries.push({name:'xl/'+path,data});
  }
  const relations:[string,string][]=[];
  sheets.forEach((sheet,i)=>{
    const path=`worksheets/sheet${i+1}.xml`;
    relations.push(['worksheet',path]);
    add(path,'spreadsheetml.worksheet',sheet.toXml());
  });
  if(images.length){
    types.push('<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>');
    addDiagrams(entries,summary.images);
  }
  add('styles.xml','spreadsheetml.styles',styles());
  relations.push(['styles','styles.xml']);
  add('workbook.xml','spreadsheetml.sheet.main',xml+`<workbook xmlns="${main}" xmlns:r="${rel}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${tabs.join('')}</sheets></workbook>`);
  entries.push({name:'_rels/.rels',data:relationships([['officeDocument','xl/workbook.xml']])},
    {name:'xl/_rels/workbook.xml.rels',data:relationships(relations)},
    {name:'[Content_Types].xml',data:xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+types.join('')+'</Types>'});
  return zip(entries);
}
