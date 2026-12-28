import {describe,expect,it} from 'vitest';
import {cargoTableCsv,loadListCsv,parseCargoTable,type CargoRow} from '../src/loading/csv';
import {decode,editCargo,emptyDraft,encode,metrics,newCargo,readInput,volume,type Job} from '../src/loading/model';
import {orientPrism,rotateFootprint} from '../src/loading/prism';
import {solveLoad,type Placement} from '../src/loading/solver';

const angle:CargoRow={...newCargo(),name:'异形,支架',length:'300',width:'200',height:'50',
  footprint:[[0,0],[300,0],[300,100],[100,100],[100,200],[0,200]]};
const carton:CargoRow={...newCargo(),name:'配件',length:'100',width:'200',height:'50'};
function fixture(){
  const draft=emptyDraft();
  draft.items=[angle,carton];
  draft.bin={length:'200',width:'300',height:'50',capacity:'',limit:'1'};
  const input=readInput(draft);
  const first:Placement={item:0,x:0,y:0,z:0,length:200,width:300,height:50,
    turn:1,footprint:rotateFootprint(input.items[0],1)};
  const second:Placement={item:1,x:0,y:100,z:0,length:100,width:200,height:50};
  const job:Job={draft,plan:{bins:[[first,second]],unplaced:[0,0]}};
  return {input,first,second,job};
}
describe('绘制货物',()=>{
  it('使用实面积，矩形填入旋转后的 L 形缺口，装载清单保留转角与轮廓',()=>{
    const {input,first,second,job}=fixture();
    expect(volume(first)).toBe(2_000_000);
    expect(metrics(input,[first,second])).toMatchObject({space:3_000_000,utilization:'100.00%'});
    const csv=loadListCsv(input,job.plan!,['支架','配件']);
    expect(csv).toContain('装载体积(m³),0.003\r\n');
    expect(csv).toContain('体积利用率,100.00%');
    expect(csv).toContain('底面轮廓(mm)');
    expect(csv).toContain('水平 90°,0,0.002,仅水平旋转,是,90');
  });
  it('仅在异形装载单压缩重复底面，按方向还原，校验外部提供的轮廓',()=>{
    const {job,first}=fixture();
    const text=encode(job);
    const raw=JSON.parse(text),p=raw.plan.bins[0][0];
    expect(raw.version).toBe(2);
    expect(p.footprint).toBeUndefined();
    expect(decode(text)).toEqual(job);
    p.footprint=first.footprint;
    expect(decode(JSON.stringify(raw))).toEqual(job);
    p.footprint=angle.footprint;
    expect(()=>decode(JSON.stringify(raw))).toThrow(/底面/);
    delete p.footprint;
    delete p.turn;
    expect(()=>decode(JSON.stringify(raw))).toThrow();
    const ordinary={draft:{...emptyDraft(),items:[carton]}};
    expect(JSON.parse(encode(ordinary)).version).toBe(1);
    expect(decode(encode(ordinary))).toEqual(ordinary);
  });
  it('在输入时暂时清空尺寸仍可读回本地草稿，再沿轴缩放，原图未改变',()=>{
    const empty=editCargo(angle,'length','');
    const draft={...emptyDraft(),items:[empty]};
    const saved=encode({draft});
    expect(()=>decode(saved)).toThrow(/长度/);
    const row=decode(saved,true).draft.items[0];
    const edited=editCargo(editCargo(row,'length','150'),'width','250');
    expect(edited.footprint).toEqual([[0,0],[150,0],[150,125],[50,125],[50,250],[0,250]]);
    expect(angle.footprint?.[1][0]).toBe(300);
    expect(volume(readInput({...draft,items:[edited]}).items[0])).toBe(1_250_000);
  });
  it('混合货物表支持导出后重新导入，单件体积保留小数立方毫米',()=>{
    const tiny:CargoRow={...angle,length:'1',width:'1',height:'1',footprint:[[0,0],[1,0],[0,1]]};
    const table=cargoTableCsv([angle,carton,tiny]);
    expect(parseCargoTable(table)).toEqual([angle,carton,tiny]);
    const input=readInput({...emptyDraft(),items:[tiny]});
    const csv=loadListCsv(input,{bins:[],unplaced:[1]},[]);
    expect(csv).toContain('0.0000000005');
  });
  it('任意直角旋转保留 24 种装载朝向，装载单只补回缺失的轴和截面，清单给出实际截面坐标',()=>{
    const draft=emptyDraft();
    draft.items=[{...angle,rotation:'free',quantity:'24'},angle,carton];
    expect(parseCargoTable(cargoTableCsv(draft.items))).toEqual(draft.items);
    const input=readInput(draft);
    const placement=(item:number,turn:number):Placement=>({item,x:0,y:0,z:0,...orientPrism(input.items[item],turn)});
    const bins=Array.from({length:24},(_,turn)=>[placement(0,turn)]);
    expect(bins.every(([p])=>volume(p)===2_000_000)).toBe(true);
    // With a four-turn cache stride the next item's turn 0 would reuse turn 4.
    bins.push([placement(1,0)]);
    bins.push([{item:2,x:0,y:0,z:0,length:100,width:200,height:50}]);
    const plan={bins,unplaced:[0,0,0]};
    const text=encode({draft,plan});
    expect(decode(text)).toEqual({draft,plan});
    const csv=loadListCsv(input,plan,[]);
    expect(csv).toContain('装载体积(m³),0.051\r\n');
    expect(csv).toContain('长×宽×高,0,0.001,仅水平旋转,是,,,\r\n');
    expect(csv).toContain('倒置 180°,0,0.002,任意直角旋转,是,180,XY');
    expect(csv).toContain('侧放 +X 90°,0,0.002,任意直角旋转,是,90,YZ,"'+JSON.stringify(bins[9][0].footprint)+'"');
    expect(csv).toContain('侧放 -Y 270°,0,0.002,任意直角旋转,是,270,XZ');
    const raw=JSON.parse(text),p=raw.plan.bins[8][0];
    delete p.axis;
    expect(decode(JSON.stringify(raw))).toEqual({draft,plan});
    for(const change of [{axis:'y'},{footprint:bins[9][0].footprint},{turn:24},{length:51}]){
      const altered=JSON.parse(text);
      Object.assign(altered.plan.bins[8][0],change);
      expect(()=>decode(JSON.stringify(altered))).toThrow();
    }
    raw.draft.items[0].axis='x';
    expect(()=>decode(JSON.stringify(raw))).toThrow();
    delete raw.draft.items[0].axis;
    raw.draft.items[0].rotation='upright';
    expect(()=>decode(JSON.stringify(raw))).toThrow();
  });
  it.each([['50','300','x'],['300','50','y']])('导入货物表后能在 %s × %s × 200 容器内沿 %s 轴侧放', (length,width,axis)=>{
    const draft=emptyDraft();
    draft.bin={length,width,height:'200',capacity:'',limit:'1'};
    draft.items=[angle];
    expect(solveLoad(readInput(draft)).unplaced).toEqual([1]);
    draft.items=parseCargoTable(cargoTableCsv([{...angle,rotation:'free'}]));
    const input=readInput(draft),plan=solveLoad(input);
    expect(plan.unplaced).toEqual([0]);
    expect(plan.bins[0][0]).toMatchObject({length:+length,width:+width,height:200,axis});
    expect(metrics(input,plan.bins[0])).toMatchObject({space:2_000_000,utilization:'66.67%'});
    expect(decode(encode({draft,plan}))).toEqual({draft,plan});
  });
  it('拒绝尺寸不符、折返和无底面数据的异形件',()=>{
    for(const row of [{...angle,width:'199'},
      {...angle,footprint:[[0,0],[300,0],[100,0],[0,200]] as [number,number][]},{...angle,footprint:[]}]){
      expect(()=>readInput({...emptyDraft(),items:[row]})).toThrow();
      expect(()=>parseCargoTable(cargoTableCsv([row]))).toThrow(/第 2 行/);
    }
  });
});
