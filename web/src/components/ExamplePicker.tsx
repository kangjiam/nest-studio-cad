import {useEffect,useState} from 'react';
import {example,type Document} from '../model';
import {errorText} from '../labels';
import {loadCatalog,loadExample,type Dataset} from '../datasets';
import {normalizeSampleDocument} from '../import/library';
import Modal from './Modal';

export default function ExamplePicker({onChoose,onClose}:{onChoose:(doc:Document,nest:boolean)=>void|Promise<void>;onClose:()=>void}) {
  const [catalog,setCatalog]=useState<Dataset[]>([]),[selected,setSelected]=useState('workshop');
  const [doc,setDoc]=useState<Document|undefined>(()=>normalizeSampleDocument(example())),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[catalogError,setCatalogError]=useState(''),[warnings,setWarnings]=useState<string[]>([]);
  useEffect(()=>{
    let current=true;
    loadCatalog().then(data=>{if(current)setCatalog(data);})
      .catch(e=>{if(current)setCatalogError(errorText(e));});
    return()=>{current=false;};
  },[]);
  async function choose(id:string) {
    setSelected(id);setError('');setWarnings([]);setDoc(undefined);
    if(id==='workshop'){setDoc(normalizeSampleDocument(example()));return;}
    const dataset=catalog.find(d=>d.id===id);if(!dataset)return;
    setBusy(true);
    try {
      const reply=await loadExample(dataset);
      setDoc(reply.document);setWarnings(reply.warnings);
    } catch(e){setError(errorText(e));}
    finally{setBusy(false);}
  }
  async function open(nest=false) {
    if(!doc||busy)return;setBusy(true);
    try{await onChoose(doc,nest);}catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  const dataset=catalog.find(d=>d.id===selected);
  return <Modal kind="example" title="选择示例" onClose={onClose} locked={busy}>
    <label>数据集<select value={selected} disabled={busy} onChange={e=>void choose(e.target.value)}>
      <option value="workshop">车间示例</option>
      {['Main','Gardeyn'].map(group=><optgroup key={group} label={group==='Main'?'主数据集':group}>{catalog.filter(d=>d.group===group).map(d=><option key={d.id} value={d.id}>{d.id}{d.continuous?' · 自由旋转':''}</option>)}</optgroup>)}
    </select></label>
    <p>{dataset?.partTypes ?? 4} 种零件 · 共 {dataset?.copies ?? 12} 件 · 排样会自动停止</p>
    {busy&&<p role="status">正在加载示例…</p>}
    {catalogError&&<p role="alert" className="field-error">{catalogError} 仍可使用车间示例。</p>}
    {error&&<p role="alert" className="field-error">{error}</p>}
    {!!warnings.length&&<ul>{warnings.map(warning=><li key={warning}>{warning}</li>)}</ul>}
    <div className="modal-actions"><button disabled={busy} onClick={onClose}>取消</button><button disabled={busy||!doc} onClick={()=>void open(true)}>打开并排样</button><button className="primary" disabled={busy||!doc} onClick={()=>void open()}>打开示例</button></div>
  </Modal>;
}
