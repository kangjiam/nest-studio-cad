import {test,expect} from 'vitest';
import {example,type Result} from '../src/model';
import {localRequest} from '../src/algorithms';
import {engineMessage} from '../src/workers/engineMessages';
import {normalizeDocument} from '../src/geometry/normalize';
import {validate} from '../src/geometry/validate';
import {exportProject,importProject} from '../src/import/project';

test('an old Studio job still defaults to sparrow, an unknown engine cannot execute',()=>{
  const document=example();
  expect(importProject(exportProject(document,1)).document.settings.algorithm??'sparrow').toBe('sparrow');
  Object.assign(document.settings,{algorithm:'unknown.exe'});
  expect(()=>normalizeDocument(document)).toThrow('无法识别排样算法');
});

test('the local request contains anonymous active footprints and legal rotations',()=>{
  const doc=example();doc.parts[0].quantity=0;doc.settings.algorithm='svgnest';
  const req=localRequest(doc,'4');
  expect(req.parts.length).toBe(3);
  expect(req.parts[0]).toEqual({outer:doc.parts[1].outer,rotations:doc.parts[1].rotations,quantity:3});
  expect(req).not.toHaveProperty('name');
  expect(req.engine).toBe('svgnest');
});

test('worker errors identify the original part name after zero-demand parts have been filtered',()=>{
  const {parts}=example();parts[0].quantity=0;parts[1].name='Custom 02';
  for (const error of ['No valid initial placement could be constructed for item 0. Review its dimensions.',
    'Part 0 cannot fit at the permitted angles.']) {
    expect(engineMessage(new Error(error),parts)).toBe('无法放置“Custom 02”。请检查零件尺寸、允许角度、材料幅宽和零件间距。');
  }
  expect(engineMessage('Material width must exceed the two edge allowances.')).toBe('材料幅宽必须大于两侧留边之和。');
  expect(engineMessage('无法放置零件。')).toBe('无法放置零件。');
});

test('strictly check identity, four edge allowances, angles and clearance on local layouts',()=>{
  const doc=example();
  doc.parts=[{...doc.parts[3],quantity:2}];
  doc.settings={algorithm:'libnest2d',materialWidthMm:36,clearanceMm:3,timeLimitSeconds:null};
  const solution:Result={documentRevision:1,solverRevision:'0'.repeat(40)+'+libnest2d',seed:'7',
    usedLengthMm:69,elapsedSeconds:1,placements:[0,1].map(i=>({copyIndex:i,partId:doc.parts[0].id,xMm:3+i*33,yMm:3,angleDeg:0})),
    validation:{status:'pending',errors:[],minClearanceMm:null,maxBoundaryViolationMm:null,overlapAreaMm2:null}};
  expect(validate(doc,solution).status).toBe('passed');
  for(const change of [{copyIndex:0},{angleDeg:90},{xMm:35.999},{xMm:37},{yMm:2},{yMm:4},{xMm:15}]){
    const bad=structuredClone(solution);Object.assign(bad.placements[1],change);
    expect(validate(doc,bad).status).toBe('failed');
  }
  const saved=importProject(exportProject(doc,1,solution));
  expect(saved.result?.validation.status).toBe('passed');
  expect(saved.document.settings.algorithm).toBe('libnest2d');
});

