import {expect, it, vi} from 'vitest';
import {makeBatch, type Row} from '../src/comparison/model';
import {comparisonArchive} from '../src/comparison/report';
import {importProject} from '../src/import/project';
import {DEFAULT_SETTINGS, newPart, SOLVER_REVISION, type Result} from '../src/model';
import * as svg from '../src/export/svg';

// Studio's ZIP writer stores files without compression or data descriptors.
function entries(data: Uint8Array) {
  const files = new Map<string,string>(), view = new DataView(data.buffer,data.byteOffset,data.byteLength);
  const decoder = new TextDecoder();
  let i = 0;
  while (view.getUint32(i,true) === 0x04034b50) {
    const n = view.getUint16(i+26,true), start = i+30+n+view.getUint16(i+28,true);
    const end = start + view.getUint32(i+18,true);
    files.set(decoder.decode(data.subarray(i+30,i+30+n)), decoder.decode(data.subarray(start,end)));
    i = end;
  }
  return files;
}

function fixture() {
  const part = newPart([[0,0],[10,0],[10,10],[0,10]]);
  part.holes = [[[1,1],[1,3],[3,3],[3,1]]];
  const batch = makeBatch({name:'有孔零件',parts:[part],settings:{...DEFAULT_SETTINGS,materialWidthMm:20}},7);
  const result: Result = {
    documentRevision:7,solverRevision:SOLVER_REVISION,seed:batch.seed,elapsedSeconds:0.5,usedLengthMm:10,
    placements:[{partId:part.id,copyIndex:0,xMm:0,yMm:1,angleDeg:0}],
    validation:{status:'passed',errors:[],overlapAreaMm2:0,maxBoundaryViolationMm:0,minClearanceMm:null},
  };
  const rows: Row[] = [
    {engine:'sparrow',status:'complete',elapsed:1,result},
    {engine:'svgnest',status:'limit',elapsed:30,result:{...result,solverRevision:'a'.repeat(40)+'+svgnest',
      placements:[{...result.placements[0],yMm:2}]}},
    {engine:'irregular',status:'failed',elapsed:1,reason:'=bad,"text"\nnext line'},
  ];
  return {batch, rows};
}

it('writes ranked net-area metrics and independently reopenable layouts without changing the snapshot',()=>{
  const {batch,rows}=fixture(), before=structuredClone(batch);
  const files=entries(comparisonArchive(batch,rows)), csv=files.get('summary.csv')!;
  const chinese=files.get('排样对比.csv')!;
  expect(chinese).toContain('算法,状态,时限（秒）,实际用时（秒）,材料利用率（%）,用料长度（mm）');
  expect(chinese).toContain('Sparrow,已完成,30,1.000000,48.000000,10.000000,1,42,1');
  expect(chinese).toContain('SVGnest,达到时限,30,30.000000,48.000000,10.000000,1,42,1');
  expect(chinese).toContain('2D-Irregular-Packing-Algorithm,运行失败,30,1.000000,,,,42,1');
  expect(chinese).toContain(`"'=bad,""text"" next line"`);
  expect(csv).toContain('Sparrow,complete,30,1.000000,48.000000,10.000000,1,42,1');
  expect(csv).toContain('SVGnest,limit,30,30.000000,48.000000,10.000000,1,42,1');
  expect(csv).toContain('2D-Irregular-Packing-Algorithm,failed,30,1.000000,,,,42,1');
  expect(csv).toContain(`"'=bad,""text"" next line"`);
  expect(files.has('irregular.sparrow-project.json')).toBe(false);
  for (const {engine,result} of rows.slice(0,2)) {
    const saved=importProject(files.get(engine+'.sparrow-project.json')!);
    expect(saved.document.settings).toMatchObject({algorithm:engine,timeLimitSeconds:30});
    expect(saved.document.placements).toEqual(result!.placements);
    expect(saved.result?.validation.status).toBe('passed');
    expect(files.get(engine+'.svg')).toContain('fill-rule="evenodd"');
  }
  expect(batch).toEqual(before);
});

it('keeps all valid projects when one SVG preview cannot be generated',()=>{
  const {batch,rows}=fixture();
  const mock=vi.spyOn(svg,'exportSVG').mockImplementationOnce(()=>{throw Error('preview error');});
  try {
    const files=entries(comparisonArchive(batch,rows));
    expect(files.has('sparrow.svg')).toBe(false);
    expect(files.has('svgnest.svg')).toBe(true);
    expect(files.has('sparrow.sparrow-project.json')).toBe(true);
    expect(files.has('svgnest.sparrow-project.json')).toBe(true);
    expect(files.get('summary.csv')).toContain('preview error');
  } finally { mock.mockRestore(); }
});
