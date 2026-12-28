import {expect, it} from 'vitest';
import {solveLinear, type LinearInput, type LinearPlan} from '../src/linear/solver';

function job(length: number, pieces: number[], options: Partial<LinearInput> = {}): LinearInput {
  return {
    stocks: [{length, quantity: null}], parts: pieces.map(length => ({length, quantity: 1})),
    kerf: 0, trimStart: 0, trimEnd: 0, goal: 'length', ...options,
  };
}

// Simulate a saw moving from the head to the tail, independently of the
// solver's effective-length representation.
function verify(input: LinearInput, plan: LinearPlan) {
  const left = input.parts.map(p => p.quantity);
  const stock = input.stocks.map(s => s.quantity ?? Infinity);
  for (const bar of plan.bars) {
    expect(--stock[bar.stock]).toBeGreaterThanOrEqual(0);
    expect(bar.pieces.length).toBeGreaterThan(0);
    const end = input.stocks[bar.stock].length - input.trimEnd;
    let at = input.trimStart, cuts = 0, loss = 0;
    for (const id of bar.pieces) {
      expect(--left[id]).toBeGreaterThanOrEqual(0);
      at += input.parts[id].length;
      expect(at).toBeLessThanOrEqual(end);
      if (at < end) {
        const width = Math.min(input.kerf, end - at);
        cuts++; loss += width; at += width;
      }
    }
    expect([bar.cuts, bar.kerfLoss, bar.remainder]).toEqual([cuts, loss, end - at]);
  }
  expect(plan.unplaced).toEqual(left);
}

it.each([
  // kerf, part lengths, expected cuts, saw loss and usable remainder after trimming
  [3, [100], 0, 0, 0],
  [3, [40, 57], 1, 3, 0],
  [3, [40, 55], 2, 5, 0],
  [3, [40, 54], 2, 6, 0],
  [3, [40, 50], 2, 6, 4],
  [0, [40, 60], 1, 0, 0],
  [0, [40, 59], 2, 0, 1],
  [120, [99], 1, 1, 0],
] as [number, number[], number, number, number][])('accounts for kerf %i and pieces %j', (kerf, lengths, cuts, kerfLoss, remainder) => {
  const input = job(112, lengths, {kerf, trimStart: 5, trimEnd: 7});
  const plan = solveLinear(input);
  verify(input, plan);
  expect(plan.bars).toHaveLength(1);
  expect(plan.bars[0]).toMatchObject({stock: 0, cuts, kerfLoss, remainder});
});

it('requires the full kerf between pieces even if only one micrometre is missing', () => {
  const input = job(100, [40, 58], {kerf: 3});
  const plan = solveLinear(input);
  verify(input, plan);
  expect(plan.bars).toHaveLength(2);
  expect(plan.unplaced).toEqual([0, 0]);
});

it('distinguishes shortest total stock from fewest bars, preserving the original stock indices', () => {
  const input = job(0, [6, 5], {stocks: [{length: 14, quantity: 1}, {length: 6, quantity: null}]});
  const byLength = solveLinear(input);
  const byBars = solveLinear({...input, goal: 'bars'});
  verify(input, byLength); verify(input, byBars);
  expect(byLength.bars.map(b => b.stock)).toEqual([1, 1]);
  expect(byBars.bars.map(b => b.stock)).toEqual([0]);
  expect(byLength.unplaced).toEqual([0, 0]);
  expect(byBars.unplaced).toEqual([0, 0]);
});

it('avoids the decreasing first-fit trap and repeats a tight pattern', () => {
  for (const scale of [1, 40]) {
    const input = job(10, [], {parts: [6, 5, 3, 2].map((length, i) => ({length, quantity: scale * (i === 3 ? 3 : 1)}))});
    const plan = solveLinear(input);
    verify(input, plan);
    expect(plan.bars).toHaveLength(2 * scale);
    expect(plan.unplaced).toEqual([0, 0, 0, 0]);
  }
});

it('chooses a mix of bounded and unlimited stocks for identical lengths with distinct IDs', () => {
  const input = job(0, [], {
    stocks: [{length: 10, quantity: 2}, {length: 16, quantity: null}, {length: 10, quantity: 1}],
    parts: [{length: 5, quantity: 4}, {length: 5, quantity: 5}],
  });
  const original = structuredClone(input);
  const plan = solveLinear(input);
  verify(input, plan);
  expect(plan.bars.map(b => b.stock).sort()).toEqual([0, 0, 1, 2]);
  expect(plan.unplaced).toEqual([0, 0]);
  expect(solveLinear({...input, goal: 'bars'}).bars).toHaveLength(3);
  expect(input).toEqual(original);
  expect(solveLinear(input)).toEqual(plan);
});

it('can repeat a three-bar assembly without exhausting the short pieces prematurely', () => {
  const input = job(0, [], {
    stocks: [{length: 1000, quantity: 90}],
    parts: [923, 77, 390, 367, 221, 22, 853, 147].map(length => ({length, quantity: 30})),
  });
  const plan = solveLinear(input);
  verify(input, plan);
  expect(plan.unplaced).toEqual(Array(8).fill(0));
  expect(plan.bars).toHaveLength(90);
});

it('reports shortages by requested part and never consumes an extra bar', () => {
  const input = job(0, [20, 9, 6, 4, 3], {stocks: [{length: 10, quantity: 1}]});
  const plan = solveLinear(input);
  verify(input, plan);
  expect(plan.unplaced).toEqual([1, 1, 0, 0, 1]);
  expect(solveLinear(job(10, [11, 12]))).toEqual({bars: [], unplaced: [1, 1]});
  expect(solveLinear(job(10, [], {stocks: [{length: 10, quantity: 1}], parts: [{length: 5, quantity: 4}]})).unplaced).toEqual([2]);
});

// For tiny orders only, enumerate actual stock assignments, including the
// choice to leave a piece uncut. Compare the four objective components.
function exhaustive(input: LinearInput) {
  const pieces = input.parts.flatMap(p => Array<number>(p.quantity).fill(p.length));
  const inventory = input.stocks.map(s => s.quantity ?? pieces.length);
  const space: number[] = [];
  let best = [Infinity, Infinity, Infinity, Infinity];
  function visit(i: number, missing: number, product: number, total: number) {
    if (missing > best[0]) return;
    if (i === pieces.length) {
      const costs = input.goal === 'length' ? [total, space.length] : [space.length, total];
      const rank = [missing, -product, ...costs];
      const first = rank.findIndex((n, k) => n !== best[k]);
      if (first >= 0 && rank[first] < best[first]) best = rank;
      return;
    }
    const length = pieces[i];
    for (let j = 0; j < space.length; j++) {
      if (space[j] < input.kerf + length) continue;
      space[j] -= input.kerf + length;
      visit(i + 1, missing, product + length, total);
      space[j] += input.kerf + length;
    }
    input.stocks.forEach((s, j) => {
      const rest = s.length - input.trimStart - input.trimEnd - length;
      if (rest < 0 || !inventory[j]) return;
      inventory[j]--; space.push(rest);
      visit(i + 1, missing, product + length, total + s.length);
      space.pop(); inventory[j]++;
    });
    visit(i + 1, missing + 1, product, total);
  }
  visit(0, 0, 0, 0);
  return best;
}

it('matches exhaustive assignments on small mixed orders under both objectives', () => {
  let seed = 935;
  const random = (n: number) => (seed = seed * 16807 % 2147483647) % n;
  for (let trial = 0; trial < 45; trial++) {
    const input = job(0, Array.from({length: 6}, () => 1 + random(14)), {
      stocks: Array.from({length: 3}, () => ({length: 7 + random(12), quantity: random(4) || null})),
      trimStart: random(3), trimEnd: random(3), kerf: random(4),
    });
    for (const goal of ['length', 'bars'] as const) {
      input.goal = goal;
      const plan = solveLinear(input);
      verify(input, plan);
      const length = plan.bars.reduce((sum, b) => sum + input.stocks[b.stock].length, 0);
      const product = plan.bars.flatMap(b => b.pieces).reduce((sum, id) => sum + input.parts[id].length, 0);
      const costs = goal === 'length' ? [length, plan.bars.length] : [plan.bars.length, length];
      expect([plan.unplaced.reduce((a, b) => a + b, 0), -product, ...costs], JSON.stringify(input)).toEqual(exhaustive(input));
    }
  }
});

it('handles the 5,000-piece limit and lengths beyond 32-bit aggregate arithmetic', () => {
  const input = job(0, [], {
    stocks: Array.from({length: 20}, (_, i) => ({length: 1_000_000_000 - i, quantity: 250})),
    parts: Array.from({length: 200}, (_, i) => ({length: 600_000_000 + i, quantity: 25})),
    kerf: 3000, trimStart: 10000, trimEnd: 10000,
  });
  const plan = solveLinear(input);
  expect(plan.bars).toHaveLength(5000);
  expect(plan.unplaced.every(count => !count)).toBe(true);
  expect(plan.bars.every(b => b.pieces.length === 1 && b.cuts === 1 && b.kerfLoss === 3000)).toBe(true);
  expect(plan.bars.reduce((n, b) => n + input.stocks[b.stock].length, 0)).toBe(4_999_999_952_500);
});
