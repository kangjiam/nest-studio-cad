import {CadIcon} from '../cad/Cad';
import {useRef,useState} from 'react';
import Modal from '../components/Modal';
import {example,type Part} from './model';
import {parsePartTable,partTableCsv} from './csv';

export function saveFile(name:string,text:string){
  const type=name.endsWith('.csv')?'text/csv;charset=utf-8':'application/json';
  const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');
  a.href=url;a.download='Nest Studio_'+name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

export function ImportDialog({current,onApply,onClose}:{
  current:Part[];onApply:(parts:Part[])=>void;onClose:()=>void;
}){
  const [text,setText]=useState('');
  const [error,setError]=useState('');
  const fileInput=useRef<HTMLInputElement>(null);
  let rows:Part[]=[];
  let parseError='';
  if(text.trim())try{rows=parsePartTable(text);}catch(e){parseError=(e as Error).message;}
  const appendOk=current.length+rows.length<=200&&
    [...current,...rows].reduce((n,p)=>n+Number(p.quantity),0)<=5000;
  async function load(file:File){
    try {
      if(file.size>1024*1024)throw Error('零件表不能超过 1 MB。');
      const value=await file.arrayBuffer();
      let table;
      try { table=new TextDecoder('utf-8',{fatal:true}).decode(value); }
      catch { table=new TextDecoder('gb18030',{fatal:true}).decode(value); }
      setText(table);setError('');
    }catch(e){setText('');setError(e instanceof TypeError?'请用 UTF-8 编码的 CSV 或制表符文本。':(e as Error).message);}
  }
  return <Modal kind="import" title="导入零件" onClose={onClose}>
    <p>从 Excel 粘贴「零件名称、长度、数量」三列，或只粘贴长度和数量。长度单位为 mm。</p>
    <div className="lc-row-actions">
      <button onClick={()=>fileInput.current?.click()}><CadIcon name="open" size={17}/>选择 CSV 或 TXT 文件</button>
      <button onClick={()=>saveFile('零件模板.csv',partTableCsv(example().parts.slice(0,2)))}><CadIcon name="template" size={17}/>下载模板</button>
      <input hidden type="file" ref={fileInput} accept=".txt,.tsv,.csv" onChange={e=>{
        if(e.target.files?.[0])void load(e.target.files[0]);e.target.value='';
      }}/>
    </div>
    <textarea aria-label="粘贴零件表" rows={7} value={text} maxLength={1024*1024}
      placeholder={'零件名称,长度(mm),数量\n立柱,2150,4\n横梁,1580,5'}
      onChange={e=>{setText(e.target.value);setError('');}}/>
    {error||parseError?<p role="alert" className="lc-error">{error||parseError}</p>:
     rows.length>0?<p role="status">识别到 {rows.length} 种零件，共 {rows.reduce((n,p)=>n+Number(p.quantity),0)} 件。
       {!appendOk&&'追加后将超过数量上限，请分批导入或替换清单。'}</p>:
     <p className="muted">支持带表头或无表头的零件表。每单最多 200 种、5,000 件。</p>}
    <div className="modal-actions">
      <button onClick={onClose}>取消</button>
      <button disabled={!rows.length} onClick={()=>onApply(rows)}>替换清单</button>
      <button className="primary" disabled={!rows.length||!appendOk}
        onClick={()=>onApply([...current,...rows])}>追加零件</button>
    </div>
  </Modal>;
}

export function Help({onClose}:{onClose:()=>void}){
  return <Modal kind="help" title="一维下料说明" onClose={onClose}>
    <p>每张下料单只放同一材质和截面的原料。不同长度和余料可分别添加，原料数量留空表示不限。长度统一用 mm，可保留三位小数。</p>
    <p>先从每根原料扣除料头、料尾预留，两者包含修边损耗。每件后扣一道锯缝，最后一件正好到达可用末端则免切。若末端剩余不足一道锯缝，只计入实际剩余长度。刀数不含修边。</p>
    <p>优先完成需求，再按选定目标减少原料总长或根数。结果为搜索得到的可行方案，不保证全局最优。缺料时请核对未下料清单。</p>
    <p>材料利用率为成品净长除以所用原料总长。点击图中料号一行展开明细，位置从原料左端 0 mm 起算，终点不含随后锯缝。</p>
    <p>本机浏览器会自动保存当前下料单。使用「文件」可另存、打开下料单或重新载入示例。</p>
    <div className="modal-actions"><button className="primary" onClick={onClose}>关闭</button></div>
  </Modal>;
}
