import {describe,expect,it} from 'vitest';
import {cutListCsv,parsePartTable,partTableCsv} from '../src/linear/csv';
import type {LinearInput,LinearPlan} from '../src/linear/solver';

describe('一维零件表格',()=>{
  it('识别 Excel 制表符、空行、带引号的字段和可调整顺序的表头',()=>{
    const table='\uFEFF\r\n件数\t下料长度（毫米）\t零件名称\r\n02\t12.500\t"顶梁, ""左"""\r\n\t\t\r\n3\t.001\t\r\n';
    expect(parsePartTable(table)).toEqual([
      {name:'顶梁, "左"',length:'12.5',quantity:'2'},
      {name:'零件 2',length:'0.001',quantity:'3'},
    ]);
    expect(parsePartTable('横梁,右\t250\t3')).toEqual([{name:'横梁,右',length:'250',quantity:'3'}]);
  });

  it('识别分号、英文别名和不含名称的表格',()=>{
    expect(parsePartTable('Part Name;Length [mm];QTY\r"A;B";1000000;5000')).toEqual([
      {name:'A;B',length:'1000000',quantity:'5000'},
    ]);
    const two=[{name:'零件 1',length:'100',quantity:'1'},{name:'零件 2',length:'2.5',quantity:'2'}];
    expect(parsePartTable('100,1\n2.5,2')).toEqual(two);
    expect(parsePartTable('长度,数量\n100,1\n2.5,2')).toEqual(two);
    expect(parsePartTable('数量(件);长度/mm\n1;100\n2;2.5')).toEqual(two);
    expect(parsePartTable('长度,50,2')[0].name).toBe('长度');
  });

  it('生成带 BOM 和 CRLF 的中文模板，支持含引号和分隔符的名称往返',()=>{
    const rows=[{name:'梁"一",左;右',length:'0.001',quantity:'3'},{name:'落料',length:'310',quantity:'1'}];
    expect(partTableCsv([])).toBe('\uFEFF零件名称,长度(mm),数量\r\n');
    const csv=partTableCsv(rows);
    expect(csv).toBe('\uFEFF零件名称,长度(mm),数量\r\n"梁""一"",左;右",0.001,3\r\n落料,310,1\r\n');
    expect(parsePartTable(csv)).toEqual(rows);
  });

  it('即使前面有空格或不可见字符，也阻止表格软件执行公式',()=>{
    const names=['=1+2',' +1','-7','@A1','\u200B=1','＝1','＝"A",+2'];
    const rows=names.map(name=>({name,length:'15',quantity:'1'}));
    expect(parsePartTable(partTableCsv(rows)).map(p=>p.name)).toEqual(names.map(name=>"'"+name));
    expect(partTableCsv([{name:'正品',length:'=1',quantity:'-2'}])).toContain("正品,'=1,'-2");
  });

  it.each([
    ['\n \t\n',/第 1 行.*表格为空/],
    ['\n名称,长度,数量\n',/第 2 行.*表头下方/],
    ['长度,数量,数量\n20,3,2',/第 1 行.*表头/],
    ['名称,长度(cm),数量\nA,3,2',/第 1 行.*表头/],
    ['名称,长度,数量\nA,50,2\n\nB,30',/第 4 行.*需要 3 列/],
    ['A,1,2\nB,3,4,5',/第 2 行.*超过 3 列/],
    ['1,2\r\n\r\n3;4',/第 3 行.*需要 2 列/],
    ['A,1,2\nB,,3\nC,4,5',/第 2 行.*长度/],
    ['A,1,2\nB,3,',/第 2 行.*数量/],
    ['\n\n"缺少引号,1,2',/第 3 行.*引号未闭合/],
    ['"零件"多余,1,2',/第 1 行.*结束引号/],
    ['前"后,3,1',/第 1 行.*双引号/],
    ['\n"跨\n行",1,1',/第 2 行.*单行文字/],
    ['\n'+ '长'.repeat(61)+',3,1',/第 2 行.*60/],
  ] as const)('无效表格指出原始行号及错误原因 %s',(text,error)=>{
    expect(()=>parsePartTable(text)).toThrow(error);
  });

  it('拒绝无效长度和非整数件数，不会部分导入',()=>{
    for(const length of ['0','-3','1.0001','0.000','1000000.001','1e3','NaN','Inf','45mm'])
      expect(()=>parsePartTable('名称,长度(mm),数量\n\n梁,'+length+',1')).toThrow(/第 3 行.*长度/);
    for(const quantity of ['0','-1','1.5','1e3','NaN','一'])
      expect(()=>parsePartTable('1,2\n3,'+quantity)).toThrow(/第 2 行.*正整数/);
  });

  it('允许恰好 200 种共 5000 件，准确定位第一条超限记录',()=>{
    const table='1;25\n'.repeat(200);
    expect(parsePartTable(table)).toHaveLength(200);
    expect(()=>parsePartTable(table+'2;1')).toThrow(/第 201 行.*200 种/);
    expect(()=>parsePartTable('1,4999\n2,2')).toThrow(/第 2 行.*5,000 件/);
    expect(parsePartTable('字'.repeat(60)+',1,1')[0].name).toHaveLength(60);
  });
});

describe('一维下料清单',()=>{
  const input:LinearInput={
    stocks:[{length:101500,quantity:null},{length:152000,quantity:2}],
    parts:[{length:40125,quantity:4},{length:57625,quantity:1},{length:200000,quantity:1}],
    trimStart:1125,trimEnd:375,kerf:2250,goal:'length',
  };
  const plan:LinearPlan={bars:[
    {stock:0,pieces:[1,0],cuts:1,kerfLoss:2250,remainder:0},
    {stock:1,pieces:[0,0],cuts:2,kerfLoss:4500,remainder:65750},
  ],unplaced:[1,0,1]};

  it('分别核对库存、未下料、刀数、锯耗、预留、余料和利用率',()=>{
    const rows=cutListCsv(input,plan,['立柱','梁,右','=1+1']).split('\r\n');
    expect(rows.slice(0,16)).toEqual([
      '\uFEFF一维下料清单','下料目标,用料总长最短','锯缝宽度(mm),2.25','每根料头预留(mm),1.125',
      '每根料尾预留(mm),0.375','需求总数(件),6','已下料(件),4','未下料(件),2',
      '用料根数,2','用料总长(mm),253.5','成品净长(mm),178','利用率,70.22%',
      '总刀数,3','锯缝损耗(mm),6.75','头尾预留合计(mm),3','余料合计(mm),65.75',
    ]);
    expect(rows).toContain('1,101.5,不限,1,不限,101.5,0');
    expect(rows).toContain('2,152,2,1,1,152,65.75');
    expect(rows).toContain('1,立柱,40.125,4,3,1,120.375');
    expect(rows).toContain("3,'=1+1,200,1,0,1,0");
    expect(rows).toContain('1,1,101.5,1.125,0.375,2,97.75,1,2.25,0,96.31%');
    expect(rows).toContain('2,2,152,1.125,0.375,2,80.25,2,4.5,65.75,52.80%');
  });

  it('起点含料头，终点不含随后锯缝，齐尾免切，下一根从料头重新计量',()=>{
    const rows=cutListCsv(input,plan,['立柱','梁,右','横撑']).split('\r\n');
    expect(rows.slice(-5)).toEqual([
      '1,1,2,"梁,右",1,57.625,1.125,58.75,1,2.25,40.125',
      '1,2,1,立柱,1,40.125,61,101.125,免切,0,0',
      '2,1,1,立柱,2,40.125,1.125,41.25,1,2.25,108.125',
      '2,2,1,立柱,3,40.125,43.5,83.625,2,2.25,65.75','',
    ]);
  });

  it.each([[2250,1,0],[0,0,1]])('末端只余 1 微米时按实际锯缝 %i 微米扣减，仍计最后一刀',(kerf,kerfLoss,remainder)=>{
    const job:LinearInput={...input,goal:'bars',kerf,parts:[{length:99999,quantity:1}]};
    const result:LinearPlan={bars:[{stock:0,pieces:[0],cuts:1,kerfLoss,remainder}],unplaced:[0]};
    const rows=cutListCsv(job,result,['+梁']).split('\r\n');
    expect(rows).toContain('下料目标,用料根数最少');
    expect(rows.at(-2)).toBe("1,1,1,'+梁,1,99.999,1.125,101.124,1,"+kerfLoss/1000+','+remainder/1000);
  });

  it('全未下料时保留需求，拒绝导出刀数或余量不符的方案',()=>{
    const rows=cutListCsv(input,{bars:[],unplaced:[4,1,1]},[]).split('\r\n');
    expect(rows).toContain('未下料(件),6');
    expect(rows).toContain('利用率,—');
    expect(rows).toContain('1,零件 1,40.125,4,0,4,0');
    for(const change of [{cuts:2},{remainder:1},{kerfLoss:0}]){
      const broken=structuredClone(plan);
      Object.assign(broken.bars[0],change);
      expect(()=>cutListCsv(input,broken,[])).toThrow(/下料方案未通过数量或长度校验/);
    }
  });
});
