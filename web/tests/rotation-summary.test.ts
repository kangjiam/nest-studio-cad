import {test,expect} from 'vitest';
import {rotationSummary} from '../src/model';

test('rotation summaries describe unique orientations including equivalent and offset angles',()=>{
  expect(rotationSummary({kind:'continuous'})).toBe('自由旋转');
  for(const [degrees,label] of [
    [[0,360,-360],'固定角度'],[[30,210],'每 180°'],
    [[315,45,135,225],'每 90°'],[[0,45,90],'3 个角度'],
  ] as const) expect(rotationSummary({kind:'discrete',degrees:[...degrees]})).toBe(label);
});
