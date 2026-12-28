import {CadIcon} from '../cad/Cad';
import {useRef,useState} from 'react';
import Modal from '../components/Modal';
import {saveFile} from '../linear/ImportDialog';
import {cargoTableCsv,parseCargoTable,type CargoRow} from './csv';
import {example} from './model';

export function LoadImport({current,onApply,onClose}:{
  current:CargoRow[];onApply:(items:CargoRow[])=>void;onClose:()=>void;
}){
  const [text,setText]=useState('');
  const [error,setError]=useState('');
  const fileInput=useRef<HTMLInputElement>(null);
  let rows:CargoRow[]=[],parseError='';
  if(text.trim())try{rows=parseCargoTable(text);}catch(e){parseError=(e as Error).message;}
  const appendOk=current.length+rows.length<=100&&
    [...current,...rows].reduce((n,p)=>n+Number(p.quantity),0)<=1000;
  async function load(file:File){
    try {
      if(file.size>3*1024*1024)throw Error('货物表不能超过 3 MB。');
      const value=await file.arrayBuffer();
      let table;
      try{table=new TextDecoder('utf-8',{fatal:true}).decode(value);}
      catch{table=new TextDecoder('gb18030',{fatal:true}).decode(value);}
      setText(table);setError('');
    }catch(e){setText('');setError(e instanceof TypeError?'请用 UTF-8 编码的 CSV 或制表符文本。':(e as Error).message);}
  }
  return <Modal kind="import" title="导入货物" onClose={onClose}>
    <p>从 Excel 粘贴货物名称、长、宽、高、数量。还可填写单重、旋转方式、允许顶面堆叠和优先装载。后两项填写「是」或「否」。尺寸使用整数 mm，重量使用 kg。</p>
    <div className="lc-row-actions">
      <button onClick={()=>fileInput.current?.click()}><CadIcon name="open" size={17}/>选择 CSV 或 TXT 文件</button>
      <button onClick={()=>saveFile('货物模板.csv',cargoTableCsv(example().items.slice(0,2),true))}><CadIcon name="template" size={17}/>下载模板</button>
      <input hidden type="file" ref={fileInput} accept=".txt,.tsv,.csv" onChange={e=>{
        if(e.target.files?.[0])void load(e.target.files[0]);e.target.value='';
      }}/>
    </div>
    <textarea aria-label="粘贴货物表" rows={7} value={text} maxLength={3*1024*1024}
      placeholder={'货物名称,长,宽,高,数量,单重(kg)\n整机箱,600,400,400,12,18\n周转箱,400,400,350,12,12.5'}
      onChange={e=>{setText(e.target.value);setError('');}}/>
    {error||parseError?<p role="alert" className="lc-error">{error||parseError}</p>:
      rows.length?<p role="status">识别到 {rows.length} 种货物，共 {rows.reduce((n,p)=>n+Number(p.quantity),0)} 件。
       {!appendOk&&'追加后将超过上限，请分批导入或替换清单。'}</p>:
       <p className="muted">每单最多 100 种、1,000 件。单重省略时按 0 kg 计算，默认仅水平旋转，允许顶面堆叠。</p>}
    <div className="modal-actions">
      <button onClick={onClose}>取消</button>
      <button disabled={!rows.length} onClick={()=>onApply(rows)}>替换清单</button>
      <button className="primary" disabled={!rows.length||!appendOk}
        onClick={()=>onApply([...current,...rows])}>追加货物</button>
    </div>
  </Modal>;
}

export function LoadHelp({onClose}:{onClose:()=>void}){
  return <Modal kind="help" title="三维装载说明" onClose={onClose}>
    <p>同一张单使用相同内尺寸的长方体容器。预设仅为示例，请填写实际可用的长、宽、高（整数 mm）。单箱最大载重和容器数量留空表示不限。单重 0 kg 的货物不计重量。</p>
    <p>用「绘制货物」画出单个闭合底面，再设置高度。异形货物按等截面直棱柱计算。货物表中的「底面轮廓(mm)」列记录原始底面顶点，修改时请保留该列。</p>
    <p>点击货物行可修改尺寸、单重、数量和方向。修改异形货物长宽会缩放底面。关闭「允许顶面堆叠」后，该件上方不可直接放置其他货物。</p>
    <p>「固定方向」保持原姿态，「仅水平旋转」保持原高度。选择「任意直角旋转」后，长方体和异形货物均可侧放。异形货物先按明细中的角度俯视逆时针旋转，再按标注倒置或侧放。±X、±Y 表示侧放后原顶面朝向哪一侧。</p>
    <p><strong>手动旋转异形货物。</strong>在立体预览上方或货物清单中点 X、Y、Z，每次绕容器的对应轴正向旋转 90°。可连续点击，顺序会影响结果。拖动预览只改变视角。点「复位」回到原始朝向，改选其他旋转方式即可退出手动模式。</p>
    <p>手动方向对同一行的所有副本生效。点「开始装载」后，放不下的货物会列为未装载。明细中「长+X 宽+Z 高-Y」表示原长度指向 X 正向、原宽度向上、原高度指向 Y 负向。</p>
    <p><strong>优先装载。</strong>在清单中勾选货物，或点「优先装载」批量指定。装载、重排和对比都会先尽量装入更多优先件，再按目标优化。若同一货物只有一部分需要优先，请分两行录入。</p>
    <p><strong>一键对比。</strong>六种算法同时计算，默认各限时 10 秒。点击图可放大查看，多个箱子可切换箱号。停止或完成后可改为 1 至 120 秒，再点「重新对比」。</p>
    <p>先比较优先件数，再比较装载目标和用箱数。异形货物在标有「外接框搜索」的方法中按外接长方体寻找位置，统一按实际轮廓复核并计算体积。点「采用最佳方案」可使用当前第一名，也可单独采用某个方案。关闭对比页保留原方案。</p>
    <p><strong>手动调整。</strong>左键拖动箱内货物，或把「待装货物」拖入箱内。立体和俯视图移动 X、Y，正视和侧视图可调高度。右键旋转视图，滚轮缩放。也可选择货物，输入坐标后点「应用坐标」或「放入箱内」。</p>
    <p><strong>吸附与碰撞。</strong>靠近箱壁或相邻件时自动对齐。开启「自动落位」可在平移时尝试箱底和支撑面。按住 Alt 临时关闭吸附。绿色表示可放置，红色表示无法放置，请查看图下的原因。无效拖动不会改变方案。</p>
    <p><strong>锁定与局部重排。</strong>选中单件点「锁定位置」，固定该件的箱号、坐标和朝向。重排时还会保留它下方的支撑。点击「局部重排」只调整当前箱和待装货物。需要腾出位置时先点「暂存未锁定件」。在调整窗口内点「应用方案」才会保存修改。</p>
    <p><strong>全局重排。</strong>在保留锁定件和支撑的前提下重新分配整单货物，尝试不同顺序、组合和分箱。可随时停止，原方案保留。计算结束后可查看变化，点「撤销重排」可恢复原方案。</p>
    <p><strong>剩余空间。</strong>点选矩形空位查看尺寸和坐标，切换「水平剖面」查看指定高度的空隙。拖动装载步骤可检查中间状态。载重和支撑条件仍会限制空位的使用。</p>
    <p><strong>未装诊断。</strong>逐种选择未装货物，查看尺寸、方向、重量和空位检查结果。可以直接设为优先并重排。未找到合适候选位置时，其他排列仍可能装下。</p>
    <p>程序优先尝试装齐货物并减少用箱数。无法装齐时，按目标优先装入更多件数或体积。体积利用率按已装货物总体积除以实际使用的容器总容积计算。</p>
    <p>拖动旋转，按住 Shift 拖动平移，滚轮或工具按钮缩放。点击货物查看位置。左前下角为原点，X 沿长、Y 沿宽、Z 向上。拖动装载进度条可逐件检查每箱方案。</p>
    <p>计算检查边界、重叠、旋转、总重和完整底面支撑。结果不保证全局最优，未评估包装承压、重心平衡、绑扎或搬运路径。实际装载前请另行核对。</p>
    <div className="modal-actions"><button className="primary" onClick={onClose}>关闭</button></div>
  </Modal>;
}
