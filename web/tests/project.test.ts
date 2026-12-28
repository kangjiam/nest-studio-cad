import {it,expect,vi} from 'vitest';
import {newPart,DEFAULT_SETTINGS,SOLVER_REVISION,type Project} from '../src/model';
import {exportProject,importProject} from '../src/import/project';

it('reports malformed JSON in Chinese for both imported files and library datasets',async()=>{
  const postMessage=vi.fn(),ids={runId:4,documentRevision:7};
  vi.stubGlobal('self',{postMessage});
  try {
    await import('../src/workers/geometry.worker');
    for(const request of [
      {type:'import',files:[{name:'broken.json',text:'{"schemaVersion":'}],scale:1},
      {type:'library',fileName:'broken.json',text:'{invalid'},
    ]){
      postMessage.mockClear();
      await self.onmessage!(new MessageEvent('message',{data:{...ids,...request}}));
      expect(postMessage.mock.calls).toEqual([[{...ids,type:'error',message:'无法解析 JSON，请检查文件格式和内容是否完整。'}]]);
    }
  } finally {vi.unstubAllGlobals();}
});

function project():Project {
  const part={...newPart([[0,0],[10,0],[10,10],[0,10]]),holes:[[[2,2],[2,4],[4,4],[4,2]] as [number,number][]]};
  return {name:'Saved plate',schemaVersion:1,revision:9,parts:[part],settings:DEFAULT_SETTINGS,result:{documentRevision:9,solverRevision:SOLVER_REVISION,seed:'42',elapsedSeconds:1.25,usedLengthMm:10,placements:[{partId:part.id,copyIndex:0,xMm:0,yMm:0,angleDeg:0}],validation:{status:'failed',overlapAreaMm2:123,maxBoundaryViolationMm:123,minClearanceMm:null,errors:['Untrusted stored badge']}}};
}
it('round trips geometry, holes, provenance, settings and freshly checks the saved result',()=>{
  const p=project(),review=importProject(exportProject(p,p.revision,p.result));
  expect(review.replace).toBe(true);expect(review.document.parts).toEqual(p.parts);expect(review.document.settings).toEqual(p.settings);
  expect(review.result).toMatchObject({solverRevision:SOLVER_REVISION,seed:'42',elapsedSeconds:1.25,documentRevision:9,validation:{status:'passed',overlapAreaMm2:0,errors:[]}});
});
it('round trips independent explicit copy placements',()=>{
  const p=project(),part={...p.parts[0],quantity:2},placements=[
    {partId:part.id,copyIndex:0,xMm:30,yMm:20,angleDeg:0},
    {partId:part.id,copyIndex:1,xMm:60,yMm:40,angleDeg:180},
  ];
  const document={name:p.name,parts:[part],settings:p.settings,placements};
  const review=importProject(exportProject(document,10));
  expect(review.document.placements).toEqual(placements);
  expect(review.document.parts[0].preparationPosition).toEqual([30,20]);
});
it('discards a valid checked result that differs from explicit draft placements',()=>{
  const p=project(),part={...p.parts[0],quantity:2},draft=[
    {partId:part.id,copyIndex:0,xMm:30,yMm:20,angleDeg:0},
    {partId:part.id,copyIndex:1,xMm:60,yMm:40,angleDeg:0},
  ],checked=[draft[0],{...draft[1],xMm:80}];
  const saved={...p,parts:[part],placements:draft,result:{...p.result!,usedLengthMm:100,placements:checked,validation:{status:'passed',overlapAreaMm2:0,maxBoundaryViolationMm:0,minClearanceMm:null,errors:[]}}};
  const review=importProject(JSON.stringify(saved));
  expect(review.result).toBeUndefined();
  expect(review.document.placements).toEqual(draft);
  expect(review.document.parts[0].preparationPosition).toEqual([30,20]);
  expect(review.warnings[0]).toContain('保存的排样结果与项目中记录的副本位置不一致。');
});
it.each(['geometry','revision','provenance'] as const)('discards a saved result with invalid %s without losing parts',kind=>{
  const p=project();
  if(kind==='geometry')p.result!.placements[0].xMm=-1;
  if(kind==='revision')p.result!.documentRevision=8;
  if(kind==='provenance')p.result!.seed='18446744073709551616';
  const review=importProject(JSON.stringify(p));
  expect(review.result).toBeUndefined();expect(review.document.parts).toHaveLength(1);expect(review.warnings[0]).toContain('已忽略保存的排样结果');
});
it('rejects unknown versions and malformed documents, and saves without a result',()=>{
  const p=project();expect(()=>importProject(JSON.stringify({...p,schemaVersion:2}))).toThrow('版本 1');
  expect(()=>importProject(JSON.stringify({...p,parts:[null]}))).toThrow();
  expect(importProject(exportProject(p,9)).result).toBeUndefined();
  expect(()=>exportProject(p,10,p.result)).toThrow('旧版本的项目');
});

it('saves and opens an empty project while rejecting an empty layout',()=>{
  const p={...project(),parts:[]};
  expect(importProject(exportProject(p,9)).document.parts).toEqual([]);
  expect(()=>exportProject(p,9,p.result)).toThrow('空项目不能包含排样方案');
  expect(importProject(JSON.stringify(p)).warnings[0]).toContain('空项目不能包含排样方案');
  expect(()=>exportProject({...p,settings:{...p.settings,materialWidthMm:0}},9)).toThrow();
});

it('keeps the search preset in saved projects and rejects unknown presets',()=>{
  const p=project();p.settings={...p.settings,solverPreset:'fast'};
  expect(importProject(exportProject(p,p.revision)).document.settings.solverPreset).toBe('fast');
  const invalid=JSON.parse(exportProject(p,p.revision));invalid.settings.solverPreset='unknown';
  expect(()=>importProject(JSON.stringify(invalid))).toThrow('求解器预设无效');
});
