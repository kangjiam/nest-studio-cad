import {describe, expect, it} from 'vitest';
import {cargoTableCsv,loadListCsv,parseCargoTable,type CargoRow} from '../src/loading/csv';
import {checkLoadPlan} from '../src/loading/validate';
import type {LoadInput,LoadPlan,Placement} from '../src/loading/solver';

function fixture():{input:LoadInput;plan:LoadPlan} {
  const input:LoadInput={
    goal:'count', bin:{length:1200,width:1000,height:1500,capacity:5001,limit:1},
    items:[
      {length:1000,width:600,height:500,quantity:2,rotation:'upright',stackable:true,weight:1500},
      {length:1200,width:1000,height:200,quantity:2,rotation:'fixed',stackable:false,weight:2001},
    ],
  };
  const base:Placement={item:0,x:0,y:0,z:0,length:600,width:1000,height:500};
  const lid:Placement={item:1,x:0,y:0,z:500,length:1200,width:1000,height:200};
  return {input,plan:{bins:[[base,{...base,x:600},lid]],unplaced:[0,1]}};
}

describe('三维方案复核',()=>{
  it('两个相接的支撑面可共同托住禁止顶面堆叠的货物，边缘外的支撑面积不重复计算',()=>{
    const {input,plan}=fixture();
    expect(checkLoadPlan(input,plan)).toBeUndefined();
    input.items[1].length=1100;
    Object.assign(plan.bins[0][2],{x:50,length:1100});
    expect(checkLoadPlan(input,plan)).toBeUndefined();
    input.bin.length++;
    plan.bins[0][1].x++;
    expect(()=>checkLoadPlan(input,plan)).toThrow(/第 1 箱第 3 件.*完整支撑/);
  });

  it('不允许悬空、错序、挤入下方货物或压在禁止堆叠的顶面上',()=>{
    const {input,plan}=fixture(), [left,right,lid]=plan.bins[0];
    const check=(bins:Placement[][])=>()=>checkLoadPlan(input,{...plan,bins});
    expect(check([[left,lid,right]])).toThrow(/第 2 件.*支撑/);
    expect(check([[left,right,{...lid,z:501}]])).toThrow(/支撑/);
    expect(check([[left,right,{...lid,z:499}]])).toThrow(/重叠/);
    expect(check([[left,{...right,x:599},lid]])).toThrow(/第 2 件.*第 1 件.*重叠/);
    input.items[0].stackable=false;
    expect(check(plan.bins)).toThrow(/顶面禁止堆叠/);
  });

  it('固定方向、仅水平旋转和任意正交旋转分别允许 1、2 和 6 种排列',()=>{
    const {input,plan}=fixture();
    input.bin.length=input.bin.width=1500;
    input.items[0].quantity=1;
    plan.unplaced=[0,2];
    const dims=[[1000,600,500],[600,1000,500],[500,1000,600],[500,600,1000],[600,500,1000],[1000,500,600],[600,600,500]];
    for(const [rotation,n] of [['fixed',1],['upright',2],['free',6]] as const){
      input.items[0].rotation=rotation;
      dims.forEach(([length,width,height],i)=>{
        plan.bins=[[{item:0,x:0,y:0,z:0,length,width,height}]];
        const check=()=>checkLoadPlan(input,plan);
        if(i<n) expect(check).not.toThrow();
        else expect(check).toThrow(/尺寸或朝向/);
      });
    }
  });

  it('同箱精确到克，分箱重新计重，容器库存和货物数量按整单核验',()=>{
    const {input,plan}=fixture();
    input.bin.capacity=5000;
    expect(()=>checkLoadPlan(input,plan)).toThrow(/超出载重/);
    input.bin.capacity=5001;
    const lid=plan.bins[0][2];
    plan.bins.push([{...lid,z:0}]);
    plan.unplaced[1]=0;
    expect(()=>checkLoadPlan(input,plan)).toThrow(/库存/);
    input.bin.limit=null;
    expect(()=>checkLoadPlan(input,plan)).not.toThrow();
    plan.bins[1][0].z=500;
    expect(()=>checkLoadPlan(input,plan)).toThrow(/第 2 箱.*支撑/);
    plan.bins[1][0].z=0;
    input.items[1].quantity--;
    expect(()=>checkLoadPlan(input,plan)).toThrow(/需求数量/);
  });

  it('拒绝三轴越界、负坐标、小数坐标、无效尺寸和伪造的货物编号',()=>{
    for(const change of [{x:1},{y:1},{z:1301},{z:-1},{x:0.5},{x:Infinity},{item:-1},{item:2},{item:'1'},{width:0},{length:NaN}]){
      const {input,plan}=fixture();
      Object.assign(plan.bins[0][2],change);
      expect(()=>checkLoadPlan(input,plan)).toThrow(/第 1 箱第 3 件/);
    }
  });

  it('拒绝损坏的 JSON 结构、隐藏的件数差异和不合法输入，均给出中文提示',()=>{
    const {input,plan}=fixture();
    for(const data of [null,{},[],{...plan,bins:[null]},{...plan,bins:[[]]},{...plan,bins:[[null]]},
      {...plan,unplaced:[0]},{...plan,unplaced:[0,'1']},{...plan,unplaced:[0,-1]},{...plan,unplaced:[0,2]}])
      expect(()=>checkLoadPlan(input,data as LoadPlan)).toThrow(/[\u4e00-\u9fff]/);
    for(const data of [null,{},[],{...input,bin:null},{...input,items:[null]},{...input,goal:'foo'},
      ...[{capacity:0},{limit:-1},{length:0}].map(b=>({...input,bin:{...input.bin,...b}})),
      ...[{rotation:'bad'},{quantity:0},{weight:-1},{stackable:'false'},{quantity:1001}].map(changes=>
        ({...input,items:[{...input.items[0],...changes}]}))])
      expect(()=>checkLoadPlan(data as LoadInput,plan)).toThrow(/[\u4e00-\u9fff]/);
  });
});

describe('货物表格',()=>{
  const defaultRow:CargoRow={name:'货物 1',length:'600',width:'400',height:'200',quantity:'3',weight:'0',rotation:'upright',stackable:true};
  it('支持带或不带名称的无表头表格以及默认选项',()=>{
    expect(parseCargoTable('600,400,200,3')).toEqual([defaultRow]);
    expect(parseCargoTable('纸箱\t600\t400\t200\t3')).toEqual([{...defaultRow,name:'纸箱'}]);
    expect(parseCargoTable(',600,400,200,3,,,')).toEqual([defaultRow]);
    expect(parseCargoTable('产品;600;400;200;3;0.001;free;0')).toEqual([
      {...defaultRow,name:'产品',weight:'0.001',rotation:'free',stackable:false},
    ]);
  });

  it('按表头识别选填列，处理 BOM、制表符、空行、双引号和中文单位',()=>{
    const text='\uFEFF\r\n名称\t数量(件)\t长度（毫米）\t高\t宽\t允许顶面堆叠\t旋转限制\t单重(kg)\r\n'+
      '"防振, ""A"""\t3\t600\t200\t400\t否\t固定方向\t1.230\r\n\r\n'+
      '货品\t3\t600\t200\t400\r\n';
    expect(parseCargoTable(text)).toEqual([
      {...defaultRow,name:'防振, "A"',stackable:false,rotation:'fixed',weight:'1.23'},
      {...defaultRow,name:'货品'},
    ]);
    expect(parseCargoTable('length,width,height,qty,rotation\n600,400,200,3,upright')).toEqual([defaultRow]);
  });

  it('标准模板可往返，保护公式和含分隔符的字段',()=>{
    const rows:CargoRow[]=[defaultRow,{...defaultRow,name:'电机,"2"',rotation:'free',weight:'1.005',stackable:false}];
    expect(cargoTableCsv([])).toBe('\uFEFF货物名称,长(mm),宽(mm),高(mm),数量,单重(kg),旋转,允许顶面堆叠\r\n');
    expect(parseCargoTable(cargoTableCsv(rows))).toEqual(rows);
    for(const name of ['=1+1',' @A1','+2','-1','＝1']){
      const csv=cargoTableCsv([{...defaultRow,name}]);
      expect(parseCargoTable(csv)[0].name).toBe("'"+name);
    }
  });

  it.each([
    ['坏,12,3',/列数/],['坏,0,1,2,3',/长度/],['坏,1,100001,2,3',/宽度/],
    ['坏,1,2,1.5,3',/高度/],['坏,1,2,3,0',/数量/],['坏,1,2,3,1,-1',/单重/],
    ['坏,1,2,3,1,0.0001',/单重/],['坏,1,2,3,1,1000001',/单重/],['坏,1,2,3,1,2,斜放',/旋转/],
    ['坏,1,2,3,1,2,固定,-1',/堆叠/],['坏,1,2,3,1,2,固定,是,多余',/8 列/],
    ['"坏,1,2,3,1',/引号未闭合/],['名'.repeat(61)+',1,2,3,1',/60/],
  ] as const)('错误行号包括表头和空行 %s',(row,reason)=>{
    const parse=()=>parseCargoTable(cargoTableCsv([defaultRow])+'\r\n'+row);
    expect(parse).toThrow(/第 4 行/);
    expect(parse).toThrow(reason);
  });

  it('超限、空表、错误或重复表头不产生部分结果',()=>{
    const table='货物,100000,1,1,10,1000000\n'.repeat(100);
    expect(parseCargoTable(table)).toHaveLength(100);
    expect(()=>parseCargoTable(table+'1,1,1,1')).toThrow(/第 101 行.*100 种/);
    expect(()=>parseCargoTable('1,2,3,1000\n1,2,3,1')).toThrow(/第 2 行.*1,000 件/);
    expect(()=>parseCargoTable('\n\n')).toThrow(/为空/);
    expect(()=>parseCargoTable(cargoTableCsv([]))).toThrow(/表头下方/);
    for(const header of ['长,宽,宽,数量','长,宽,高,数量,重量(g)'])
      expect(()=>parseCargoTable(header+'\n1,2,3,1')).toThrow(/第 1 行.*表头/);
  });
});

describe('装载清单',()=>{
  it('与分箱、体积、未装件数、实际朝向和逐件坐标相符',()=>{
    const {input,plan}=fixture();
    const rows=loadListCsv(input,plan,['木箱,甲','=1+1']).split('\r\n');
    expect(rows[0]).toBe('\uFEFF三维装载清单');
    for(const row of ['已装(件),3','未装(件),1','已装总重(kg),5.001','装载体积(m³),0.84','体积利用率,46.67%',
      '1,3,5.001,0,700,0.84,0.96,46.67%',"2,'=1+1,1,2.001,0.24"]) expect(rows).toContain(row);
    expect(rows.slice(-4)).toEqual([
      '1,1,1,"木箱,甲",1,0,0,0,600,1000,500,宽×长×高,1.5,0.3,仅水平旋转,是',
      '1,2,1,"木箱,甲",2,600,0,0,600,1000,500,宽×长×高,1.5,0.3,仅水平旋转,是',
      "1,3,2,'=1+1,1,0,0,500,1200,1000,200,长×宽×高,2.001,0.24,固定方向,否",'',
    ]);
    plan.bins[0].reverse();
    expect(()=>loadListCsv(input,plan,[])).toThrow(/完整支撑/);
  });

  it('空方案保留全部需求，无除零和无穷值',()=>{
    const {input}=fixture();
    input.bin.capacity=null;
    input.bin.limit=null;
    const csv=loadListCsv(input,{bins:[],unplaced:[2,2]},[]);
    expect(csv).toContain('未装(件),4');
    expect(csv).toContain('货物 1,2,3,0.6');
    expect(csv).toContain('体积利用率,—');
    expect(csv).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('合计体积超过安全整数时仍保留 1 立方毫米，单箱重量不跨箱累加',()=>{
    const large={length:100000,width:100000,height:100000}, tiny={length:1,width:1,height:1};
    const input:LoadInput={goal:'volume',bin:{...large,limit:null,capacity:1},items:[
      {...large,quantity:999,weight:1,stackable:true,rotation:'free'},
      {...tiny,quantity:1,weight:1,stackable:true,rotation:'free'},
    ]};
    const bins=Array.from({length:1000},(_,i)=>[{item:i===999?1:0,x:0,y:0,z:0,...(i===999?tiny:large)}]);
    const csv=loadListCsv(input,{bins,unplaced:[0,0]},[]);
    expect(csv).toContain('装载体积(m³),999000000.000000001');
    expect(csv).toContain('剩余容积(m³),999999.999999999');
    expect(csv).toContain('已装总重(kg),1\r\n');
    expect(csv).toContain('1000,1,2,货物 2,1,0,0,0,1,1,1,长×宽×高,0.001,0.000000001');
  });
});
