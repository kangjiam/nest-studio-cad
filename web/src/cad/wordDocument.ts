import {zip,type ZipEntry} from '../zip';
import type {Diagram} from './excelBook';

// Minimal WordprocessingML parts. Report text is always a literal run, never
// a field or raw HTML. Only the two fixed page counters use Word fields.
const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const w='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const r='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const drawing='http://schemas.openxmlformats.org/drawingml/2006/';
const ink='162D47',blue='20558D',muted='45617F',rule='B4C8DE';
const width=10540; // twips, A4 with 12 mm side margins
const escape=(s:string)=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/gu,'')
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const fonts='<w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI" w:eastAsia="Microsoft YaHei" w:cs="Segoe UI"/>';
const textStyle=(size:number,color:string,bold:boolean)=>fonts+(bold?'<w:b/>':'')+
  `<w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`;
const spacing=(before:number,after:number)=>
  `<w:spacing w:before="${before}" w:after="${after}" w:line="244" w:lineRule="auto"/>`;

function style(id:string,name:string,size:number,color:string,bold=false,level?:number){
  return `<w:style w:type="paragraph" w:styleId="${id}"${id==='Normal'?' w:default="1"':''}>
<w:name w:val="${name}"/>${id==='Normal'?'':'<w:basedOn w:val="Normal"/>'}<w:next w:val="Normal"/><w:qFormat/>
<w:pPr>${id==='Normal'?'':'<w:keepNext/>'}${spacing(0,0)}${level===undefined?'':'<w:outlineLvl w:val="'+level+'"/>'}</w:pPr>
<w:rPr>${textStyle(size,color,bold)}</w:rPr></w:style>`;
}
const styles=xml+`<w:styles xmlns:w="${w}">${style('Normal','Normal',18,ink)}
${style('Title','Title',29,ink,true)}${style('Heading1','heading 1',22,blue,true,0)}
${style('Heading2','heading 2',19,blue,true,1)}</w:styles>`;

export type Align='left'|'right'|'center';
type Options={style?:string;align?:Align;keep?:boolean;before?:number;after?:number;line?:'top'|'bottom';tabs?:boolean};
export function run(value:string,size=18,color=ink,bold=false){
  const content=escape(value).split(/\r\n?|\n/).map(v=>`<w:t xml:space="preserve">${v}</w:t>`).join('<w:br/>');
  return `<w:r><w:rPr>${textStyle(size,color,bold)}</w:rPr>${content}</w:r>`;
}
export function paragraph(content:string,opt:Options={}){
  const {style,align='left',before=0,after=0,line,keep,tabs}=opt;
  const border=line?`<w:pBdr><w:${line} w:val="single" w:sz="${line==='top'?5:10}" w:space="5" w:color="${line==='top'?rule:blue}"/></w:pBdr>`:'';
  return '<w:p><w:pPr>'+(style?`<w:pStyle w:val="${style}"/>`:'')+
    (keep?'<w:keepNext/>':'')+border+
    (tabs?`<w:tabs><w:tab w:val="right" w:pos="${width}"/></w:tabs>`:'')+
    spacing(before,after)+`<w:jc w:val="${align}"/></w:pPr>${content}</w:p>`;
}

const tab='<w:r><w:tab/></w:r>';
function field(name:'PAGE'|'NUMPAGES'){
  return `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${name} </w:instrText></w:r>
<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('1',17,muted)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
}
function footer(title:string){
  const label=run('Nest Studio　'+title,17,blue,true);
  const pages=run('第 ',17,muted)+field('PAGE')+run(' 页　/　共 ',17,muted)+field('NUMPAGES')+run(' 页',17,muted);
  return xml+`<w:ftr xmlns:w="${w}">${paragraph(label+tab+pages,{line:'top',tabs:true})}</w:ftr>`;
}

// Each row is one logical record. Word repeats the first row automatically
// and chooses page breaks from the actual fonts and page dimensions.
type Cell=string|{body:string;marker:string};
export function table(rows:Cell[][],weights:number[],repeat=true){
  const sum=weights.reduce((a,b)=>a+b,0);
  const widths=weights.map(n=>Math.round(n*width/sum));
  widths[widths.length-1]+=width-widths.reduce((a,b)=>a+b,0);
  const grid=widths.map(n=>`<w:gridCol w:w="${n}"/>`).join('');
  const borders=['top','left','bottom','right','insideH','insideV'].map(edge=>
    `<w:${edge} w:val="single" w:sz="4" w:color="${rule}"/>`).join('');
  const padding=repeat?14:38;
  const margins=['top','left','bottom','right'].map((edge,i)=>
    `<w:${edge} w:w="${i%2?76:padding}" w:type="dxa"/>`).join('');
  const body=rows.map((row,i)=>{
    const head=repeat&&i===0;
    const cells=row.map((value,j)=>{
      const fill=!repeat?(j===0?'E0ECFA':'F2F6FB'):head?'E3EDF8':i%2?'FFFFFF':'F4F7FB';
      const {body,marker}=typeof value==='string'?{body:value,marker:''}:value;
      const stripe=marker?`<w:tcBorders><w:left w:val="single" w:sz="18" w:color="${marker}"/></w:tcBorders>`:'';
      return `<w:tc><w:tcPr><w:tcW w:w="${widths[j]}" w:type="dxa"/>${stripe}<w:shd w:val="clear" w:fill="${fill}"/><w:vAlign w:val="center"/></w:tcPr>${body}</w:tc>`;
    }).join('');
    return `<w:tr><w:trPr><w:cantSplit/>${head?'<w:tblHeader/>':''}</w:trPr>${cells}</w:tr>`;
  }).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/><w:jc w:val="center"/>
<w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar>${margins}</w:tblCellMar>
</w:tblPr><w:tblGrid>${grid}</w:tblGrid>${body}</w:tbl>`;
}

function relationships(items:[string,string][]){
  return xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    items.map(([type,target],i)=>`<Relationship Id="rId${i+1}" Type="${r}/${type}" Target="${target}"/>`).join('')+'</Relationships>';
}

export class WordReport {
  private entries:ZipEntry[]=[];
  private links:[string,string][]=[['styles','styles.xml'],['footer','footer1.xml']];
  private content:string[]=[];
  constructor(private title:string,project:string|undefined,meta:string){
    // Let long project names wrap below the title rather than overrun a tab stop.
    const short=project&&Array.from(project).length<=17;
    this.add(paragraph(run('Nest Studio',25,blue,true)+run('　'+title,29,ink,true)+
      (short?tab+run(project,19,muted):''),{style:'Title',line:'bottom',tabs:true,after:175}));
    if(project&&!short)this.add(paragraph(run(project,20,muted,true),{keep:true,after:70}));
    this.add(paragraph(run(meta,17,muted),{keep:true,after:105}));
  }
  add(part:string){this.content.push(part)}
  heading(text:string,small=false){
    this.add(paragraph(run(text,small?19:22,blue,true),{style:small?'Heading2':'Heading1',keep:true,before:small?110:160,after:65}));
  }
  picture(image:Diagram,twips=width-60){
    const id=this.entries.length+1;
    const path='media/figure'+id+'.png';
    this.entries.push({name:'word/'+path,data:image.bytes});
    const link=this.links.push(['image',path]);
    const extent=`cx="${Math.round(twips*635)}" cy="${Math.round(twips*635*image.height/image.width)}"`;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${extent}/>
<wp:docPr id="${id}" name="图 ${id}" descr="${escape(image.label)}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
<a:graphic><a:graphicData uri="${drawing}picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="图 ${id}"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="rId${link}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${extent}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }
  save(){
    const section=`<w:sectPr><w:footerReference w:type="default" r:id="rId2"/>
<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="690" w:right="683" w:bottom="895" w:left="683" w:header="360" w:footer="400" w:gutter="0"/></w:sectPr>`;
    const body=xml+`<w:document xmlns:w="${w}" xmlns:r="${r}" xmlns:a="${drawing}main" xmlns:wp="${drawing}wordprocessingDrawing" xmlns:pic="${drawing}picture">
<w:body>${this.content.join('')}${section}</w:body></w:document>`;
    const overrides=['document','styles','footer'].map((name,i)=>
      `<Override PartName="/word/${i===2?'footer1':name}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${i===0?'document.main':name}+xml"/>`).join('');
    return zip([...this.entries,
      {name:'[Content_Types].xml',data:xml+`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${overrides}</Types>`},
      {name:'_rels/.rels',data:relationships([['officeDocument','word/document.xml']])},
      {name:'word/document.xml',data:body},{name:'word/styles.xml',data:styles},
      {name:'word/_rels/document.xml.rels',data:relationships(this.links)},
      {name:'word/footer1.xml',data:footer(this.title)}
    ]);
  }
}
