import {describe, expect, it} from 'vitest';
import {
  areaOf, efficiency, initialRows, job, makeBatch, order, rankOf, rankRows, type Row,
} from '../src/comparison/model';
import {validate} from '../src/geometry/validate';
import {newPart, type Document, type Result} from '../src/model';

function fixture() {
  const plate = newPart([[0,0],[20,0],[20,10],[0,10]], 'Plate');
  plate.quantity = 2;
  plate.holes = [[[1,1],[1,4],[3,4],[3,1]]];
  const doc: Document = {
    name: 'Comparison', parts: [plate],
    settings: {algorithm:'sparrow', materialWidthMm:16, clearanceMm:3, timeLimitSeconds:null},
    placements: [0,1].map(copyIndex => ({
      partId:plate.id, copyIndex, xMm:3 + 23*copyIndex, yMm:3, angleDeg:0,
    })),
  };
  return doc;
}

function layout(doc: Document, usedLengthMm = 49): Result {
  const result: Result = {
    documentRevision:7, solverRevision:'test', seed:'42', elapsedSeconds:1,
    placements:structuredClone(doc.placements!), usedLengthMm,
    validation:{status:'pending', errors:[], overlapAreaMm2:null, maxBoundaryViolationMm:null, minClearanceMm:null},
  };
  result.validation = validate(doc, result, undefined, doc.settings.clearanceMm);
  return result;
}

describe('comparison inputs', () => {
  it('isolates geometry, demand, rotations, placements and settings from later editor changes', () => {
    const doc = fixture(), before = structuredClone(doc);
    const batch = makeBatch(doc, 7, 2);
    doc.parts[0].quantity = 1;
    doc.parts[0].outer[0][0] = 1;
    doc.parts[0].holes[0][1][1] = 6;
    const rule = doc.parts[0].rotations;
    if (rule.kind === 'discrete') rule.degrees.push(90);
    doc.placements![0].angleDeg = 180;
    doc.settings.clearanceMm = 5;
    expect(batch.doc).toEqual(before);
    expect(batch).toMatchObject({revision:7, threads:2, seed:'42'});
  });

  it('runs all six engines once with the same 30 s default without changing Automatic', () => {
    const doc = fixture(), batch = makeBatch(doc, 7);
    const engines = ['sparrow','svgnest','packingsolver','deepnest-next','libnest2d','irregular'];
    expect(initialRows()).toEqual(engines.map(engine => ({engine, status:'waiting', elapsed:0})));
    expect(batch.seconds).toBe(30);
    for (const engine of order) {
      expect(job(batch, engine)).toEqual({...doc, settings:{...doc.settings, algorithm:engine, timeLimitSeconds:30}});
    }
    expect(batch.doc).toEqual(doc);
    expect(doc.settings.timeLimitSeconds).toBeNull();
  });

  it.each([10, 60, 120, 300, 600] as const)('keeps the explicit %i s limit for every job', seconds => {
    const doc = fixture();
    doc.settings.timeLimitSeconds = seconds;
    const batch = makeBatch(doc, 7);
    expect(batch.seconds).toBe(seconds);
    for (const engine of order) expect(job(batch, engine).settings.timeLimitSeconds).toBe(seconds);
  });
});

describe('comparison scores', () => {
  it('uses net area times quantity and the entire strip including edge allowances', () => {
    const doc = fixture();
    doc.parts.push({...newPart([[0,0],[8,0],[8,8],[0,8]]), quantity:0});
    expect(areaOf(doc)).toBe(2*(200-6));
    expect(efficiency(areaOf(doc), doc.settings.materialWidthMm, layout(doc, 50))).toBeCloseTo(48.5);
  });

  it('ranks valid solutions by unrounded length, shares ties and preserves the display order', () => {
    const doc = fixture();
    const rows: Row[] = [
      {engine:'sparrow', status:'complete', elapsed:1, result:layout(doc, 50.000002)},
      {engine:'svgnest', status:'complete', elapsed:2, result:layout(doc, 50.0000005)},
      {engine:'libnest2d', status:'limit', elapsed:30, result:layout(doc, 50)},
    ];
    const ranked = rankRows(rows);
    expect(ranked.map(row => row.engine)).toEqual(['libnest2d','svgnest','sparrow']);
    expect(rows.map(row => rankOf(row, ranked))).toEqual([3,1,1]);
  });

  it('excludes unfinished, missing, cancelled and unchecked results even when shorter', () => {
    const doc = fixture(), short = layout(doc), pending = layout(doc);
    pending.validation.status = 'pending';
    const excluded: Row[] = [
      ...(['waiting','running','checking','cancelled','failed','skipped'] as const).map(status =>
        ({engine:'irregular' as const, status, elapsed:1, result:short})),
      {engine:'svgnest', status:'limit', elapsed:30},
      {engine:'packingsolver', status:'complete', elapsed:1, result:pending},
      {engine:'sparrow', status:'complete', elapsed:1, result:layout(doc, 48)},
    ];
    const winner: Row = {engine:'deepnest-next', status:'complete', elapsed:10, result:layout(doc, 55)};
    const ranked = rankRows([...excluded, winner]);
    expect(ranked).toEqual([winner]);
    for (const row of excluded) expect(rankOf(row, ranked)).toBe(0);
  });
});

it.each(order)('applies the same four edge margins and part clearance to %s', engine => {
  const doc = job(makeBatch(fixture(), 7), engine);
  const result = layout(doc);
  expect(result.validation).toMatchObject({status:'passed', maxBoundaryViolationMm:0, minClearanceMm:3});
  for (const [i, offset] of [[0,{xMm:2}], [1,{xMm:27}], [0,{yMm:2}], [1,{yMm:4}]] as const) {
    const moved = structuredClone(result);
    Object.assign(moved.placements[i], offset);
    if (engine === 'sparrow') expect(validate(doc, moved).status).toBe('passed');
    expect(validate(doc, moved, undefined, 3)).toMatchObject({status:'failed', maxBoundaryViolationMm:1});
  }
  result.placements[1].xMm = 25;
  expect(validate(doc, result, undefined, 3)).toMatchObject({
    status:'failed', minClearanceMm:2, maxBoundaryViolationMm:0,
  });
});
