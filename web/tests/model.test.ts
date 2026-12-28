import {expect,test,vi} from 'vitest';
import {example,newPartId} from '../src/model';

test('the built-in workshop example uses localized names',()=>{
  const document=example();
  expect(document.name).toBe('车间零件');
  expect(document.parts.map(p=>p.name)).toEqual(['支架','护板','凸片','平板']);
});

test('part IDs and examples work without secure-context crypto APIs',()=>{
  const getRandomValues=crypto.getRandomValues.bind(crypto);
  vi.stubGlobal('crypto',{getRandomValues});
  try {
    const ids=[newPartId(),...example().parts.map(part=>part.id)];
    expect(new Set(ids).size).toBe(ids.length);
    for(const id of ids)expect(id).toMatch(/^[0-9a-f]{32}$/);
  } finally {vi.unstubAllGlobals();}
});
