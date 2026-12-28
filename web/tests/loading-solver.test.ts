import {expect, it} from 'vitest';
import {solveLoad, type Cargo, type LoadInput, type Rotation} from '../src/loading/solver';
import {checkLoadPlan} from '../src/loading/validate';

function cargo(length: number, width: number, height: number, options: Partial<Cargo> = {}): Cargo {
  return {length, width, height, quantity: 1, weight: 1, rotation: 'fixed', stackable: true, ...options};
}

function load(length: number, width: number, height: number, items: Cargo[],
              options: Partial<LoadInput['bin']> = {}, goal: LoadInput['goal'] = 'count') {
  const input = {bin: {length, width, height, capacity: null, limit: 1, ...options}, items, goal};
  const plan = solveLoad(input);
  checkLoadPlan(input, plan);
  return plan;
}

it.each([
  [2, 3, 5, 0], [3, 2, 5, 1], [2, 5, 3, 2],
  [5, 2, 3, 2], [3, 5, 2, 2], [5, 3, 2, 2],
])('respects the allowed axes for a %i × %i × %i container', (x, y, z, minimum) => {
  const rotations: Rotation[] = ['fixed', 'upright', 'free'];
  for (const [i, rotation] of rotations.entries()) {
    const plan = load(x, y, z, [cargo(2, 3, 5, {rotation})]);
    expect(plan.unplaced).toEqual([i < minimum ? 1 : 0]);
    expect(plan.bins).toHaveLength(i < minimum ? 0 : 1);
  }
});

it('places a non-stackable top across multiple earlier supports', () => {
  const plan = load(4, 4, 3, [
    cargo(4, 4, 1, {stackable: false, quantity: 2}),
    cargo(2, 2, 1, {quantity: 4}),
  ]);
  expect(plan.unplaced).toEqual([1, 0]);
  expect(plan.bins[0].map(p => [p.item, p.z])).toEqual([[1, 0], [1, 0], [1, 0], [1, 0], [0, 1]]);
});

it('does not bridge a hole, uneven heights or a forbidden support', () => {
  for (const other of [cargo(2, 2, 1), cargo(2, 4, 2), cargo(2, 4, 1, {stackable: false})]) {
    const plan = load(4, 4, 3, [cargo(4, 4, 1, {stackable: false}), cargo(2, 4, 1), other]);
    expect(plan.unplaced).toEqual([1, 0, 0]);
  }
});

it('packs a pinwheel by mixing upright orientations in one layer', () => {
  const plan = load(10, 10, 1, [cargo(6, 4, 1, {quantity: 4, rotation: 'upright'})]);
  expect(plan.bins[0].map(p => p.length).sort()).toEqual([4, 4, 6, 6]);
});

it('prioritizes the chosen objective when containers are limited', () => {
  const items = [cargo(10, 1, 1), cargo(3, 1, 1, {quantity: 3})];
  expect(load(10, 1, 1, items).unplaced).toEqual([1, 0]);
  expect(load(10, 1, 1, items, {}, 'volume').unplaced).toEqual([0, 3]);
  for (const goal of ['count', 'volume'] as const) {
    const plan = load(10, 1, 1, items, {limit: null}, goal);
    expect(plan.unplaced).toEqual([0, 0]);
    expect(plan.bins).toHaveLength(2);
  }
});

it('respects the gram limit, including zero-weight cargo in a full container', () => {
  const items = [
    cargo(1, 1, 1, {weight: 700, quantity: 2}),
    cargo(1, 1, 1, {weight: 300, quantity: 2}),
    cargo(1, 1, 1, {weight: 0, quantity: 4}),
    cargo(1, 1, 1, {weight: 1001}),
    cargo(11, 1, 1, {weight: 0, rotation: 'free'}),
  ];
  const plan = load(10, 1, 1, items, {limit: null, capacity: 1000});
  expect(plan.unplaced).toEqual([0, 0, 0, 1, 1]);
  expect(plan.bins).toHaveLength(2);
  expect(load(10, 1, 1, items, {limit: 1, capacity: 1000}).bins[0]).toHaveLength(6);
  expect(load(10, 1, 1, items.slice(3), {capacity: 1000})).toEqual({bins: [], unplaced: [1, 1]});
});

it('prefers a low center of gravity when the space and count agree', () => {
  const plan = load(1, 1, 2, [cargo(1, 1, 1), cargo(1, 1, 1, {weight: 100})]);
  expect(plan.bins[0].map(p => [p.item, p.z])).toEqual([[1, 0], [0, 1]]);
});

it('fits all 55 cartons of a mixed order into one truck', () => {
  const items = [
    [600, 400, 400, 12, 18000], [400, 400, 350, 12, 12500], [400, 300, 300, 10, 6000],
    [800, 400, 300, 9, 15000], [300, 300, 250, 12, 3000],
  ].map(([l, w, h, quantity, weight]) => cargo(l, w, h, {quantity, weight, rotation: 'upright'}));
  const plan = load(2400, 1200, 1400, items, {capacity: 1200000});
  expect(plan.bins[0]).toHaveLength(55);
});

it('handles 1000 items and the largest allowed weight and dimensions', () => {
  const items = [cargo(10000, 10000, 10000, {quantity: 1000, weight: 1e9})];
  expect(load(100000, 100000, 100000, items, {capacity: 1e12}).bins[0]).toHaveLength(1000);
  const large = [cargo(100000, 100000, 100000, {quantity: 1000})];
  expect(load(100000, 100000, 100000, large, {limit: null}, 'volume').bins).toHaveLength(1000);
});

it('produces repeatable, valid plans for mixed inventories without changing the order', () => {
  let seed = 7291;
  function random(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * n);
  }
  const rotations: Rotation[] = ['fixed', 'upright', 'free'];
  for (let i = 0; i < 24; i++) {
    const input: LoadInput = {
      bin: {length: 12, width: 10, height: 9, capacity: i % 2 ? 150 : null, limit: i % 3 || null},
      items: Array.from({length: 8}, () => cargo(1 + random(10), 1 + random(9), 1 + random(8), {
        rotation: rotations[random(3)], stackable: random(4) > 0, quantity: 2 + random(3), weight: random(25),
      })),
      goal: i % 2 ? 'count' : 'volume',
    };
    const copy = structuredClone(input);
    const plan = solveLoad(input);
    checkLoadPlan(copy, plan);
    expect(plan.bins.length).toBeGreaterThan(0);
    if (input.bin.limit === null) expect(plan.unplaced).toEqual(Array(8).fill(0));
    expect(input).toEqual(copy);
    expect(solveLoad(copy)).toEqual(plan);
  }
});
