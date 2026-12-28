/** All lengths are integer micrometres. The caller validates the input. */
export type LinearInput = {
  stocks: {length: number, quantity: number | null}[]
  parts: {length: number, quantity: number}[]
  kerf: number
  trimStart: number
  trimEnd: number
  goal: 'length' | 'bars'
};
export type LinearBar = {
  stock: number
  pieces: number[]
  cuts: number
  kerfLoss: number
  remainder: number
};
export type LinearPlan = {bars: LinearBar[], unplaced: number[]};

type Stock = {index: number, length: number, capacity: number, count: number};
type Load = {size: number, pieces: number[], minStock: number};

function better(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return false;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** Minimum length for the current loads. An unfilled request for a small
 * stock size can always be passed up to the next larger size. */
function price(stocks: Stock[], demand: number[]) {
  let total = 0, carry = 0;
  for (let i = 0; i < stocks.length; i++) {
    carry += demand[i];
    const count = Math.min(carry, stocks[i].count);
    total += count * stocks[i].length;
    carry -= count;
  }
  return carry ? Infinity : total;
}

function firstFit(stocks: Stock[], size: number) {
  let lo = 0, hi = stocks.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (stocks[mid].capacity < size) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Exact bounded knapsack for one repeated part length. Split each stock
 * count into binary batches so 5,000 copies do not require quadratic work. */
function equalPieces(stocks: Stock[], ids: number[], size: number, byLength: boolean): Load[] {
  type Choice = {bars: number, length: number, batch: number, perBar: number, previous?: Choice};
  const n = ids.length;
  const dp: (Choice | undefined)[] = Array(n + 1);
  dp[0] = {bars: 0, length: 0, batch: 0, perBar: 0};
  for (const stock of stocks) {
    const perBar = Math.floor(stock.capacity / size);
    if (!perBar) continue;
    let left = Math.min(stock.count, Math.ceil(n / perBar));
    for (let power = 1; left > 0; power *= 2) {
      const batch = Math.min(left, power);
      left -= batch;
      for (let used = n - 1; used >= 0; used--) {
        const previous = dp[used];
        if (!previous) continue;
        const next = Math.min(n, used + batch * perBar);
        const bars = previous.bars + batch, length = previous.length + batch * stock.length;
        const old = dp[next];
        if (!old || (byLength
          ? length < old.length || (length === old.length && bars < old.bars)
          : bars < old.bars || (bars === old.bars && length < old.length))) {
          dp[next] = {bars, length, batch, perBar, previous};
        }
      }
    }
  }
  let amount = n;
  while (!dp[amount]) amount--;
  const loads: Load[] = [];
  let at = 0;
  for (let choice = dp[amount]; choice?.previous; choice = choice.previous) {
    for (let i = 0; i < choice.batch && at < amount; i++) {
      const pieces = ids.slice(at, Math.min(amount, at + choice.perBar));
      at += pieces.length;
      const used = pieces.length * size;
      loads.push({size: used, pieces, minStock: firstFit(stocks, used)});
    }
  }
  return loads;
}

/** Try packing existing bars densely, tightly against a stock boundary, or
 * by minimum extra stock cost. Stock assignments can change after each piece. */
function greedy(stocks: Stock[], ids: number[], sizes: number[], policy: 'dense' | 'tight' | 'cost') {
  const m = stocks.length, maxSize = stocks[m - 1].capacity;
  const smallest = Math.min(sizes[ids[0]], sizes[ids[ids.length - 1]]);
  const loads: Load[] = [], active: Load[] = [];
  const demand = new Array<number>(m).fill(0);
  const cache = new Float64Array(m * (m + 1));
  let currentCost = 0;
  for (const id of ids) {
    const size = sizes[id];
    cache.fill(-1);
    let choice = -1, bestType = -1, bestCost = Infinity, bestGap = Infinity;
    let previousSize = -1;
    for (let i = 0; i <= active.length; i++) {
      const load = active[i], old = load?.size ?? 0;
      if (old === previousSize || old + size > maxSize) continue;
      previousSize = old;
      if (policy === 'dense' && bestType >= 0 && maxSize - old - size >= bestGap) continue;
      const from = load?.minStock ?? m;
      const to = load && old + size <= stocks[from].capacity ? from : firstFit(stocks, old + size);
      const gap = (policy === 'dense' ? maxSize : stocks[to].capacity) - old - size;
      if (policy === 'tight' && gap > bestGap) continue;
      const key = from * m + to;
      if (cache[key] < 0) {
        if (from === to) cache[key] = currentCost;
        else {
          if (load) demand[from]--;
          demand[to]++;
          cache[key] = price(stocks, demand);
          demand[to]--;
          if (load) demand[from]++;
        }
      }
      const cost = cache[key];
      if (cost === Infinity) continue;
      if (policy === 'cost' ? cost < bestCost || (cost === bestCost && gap < bestGap)
        : gap < bestGap || (gap === bestGap && cost < bestCost)) {
        choice = i;
        bestType = to;
        bestCost = cost;
        bestGap = gap;
      }
    }
    if (choice < 0) continue;
    let load = active[choice];
    if (load) demand[load.minStock]--;
    else {
      load = {size: 0, pieces: [], minStock: bestType};
      loads.push(load);
      active.push(load);
    }
    demand[bestType]++;
    currentCost = bestCost;
    load.minStock = bestType;
    load.size += size;
    load.pieces.push(id);
    if (load.size + smallest > maxSize) {
      active[choice] = active[active.length - 1];
      active.pop();
    }
  }
  return loads;
}

/** Construct cutting patterns by filling around the longest outstanding
 * piece. Search alternative combinations of repeated lengths within a fixed
 * work budget and fall back to decreasing fill for the rest. */
function patterns(stocks: Stock[], ids: number[], sizes: number[], byLength: boolean) {
  const buckets: {size: number, ids: number[]}[] = [];
  for (const id of ids) {
    if (buckets.at(-1)?.size !== sizes[id]) buckets.push({size: sizes[id], ids: []});
    buckets[buckets.length - 1].ids.push(id);
  }
  const available = stocks.map(stock => stock.count);
  const loads: Load[] = [];
  let budget = 220_000;
  for (let first = 0; first < buckets.length;) {
    const head = buckets[first];
    if (!head.ids.length) { first++; continue; }
    const anchor = head.ids.pop()!;
    let chosen = -1, best = -1, bestSize = 0;
    const pattern: number[] = [];
    for (let s = 0; s < stocks.length; s++) {
      const stock = stocks[s];
      if (!available[s] || stock.capacity < head.size) continue;
      const room = stock.capacity - head.size;
      const take: number[] = [], saved: number[] = [];
      let gap = Infinity, extra = Math.min(3_000, budget);
      function fill(i: number, remaining: number) {
        while (i < buckets.length && (!buckets[i].ids.length || buckets[i].size > remaining)) i++;
        if (i === buckets.length) {
          if (remaining < gap) { gap = remaining; for (let j = first; j < i; j++) saved[j] = take[j] ?? 0; }
          return;
        }
        const {size, ids: rest} = buckets[i];
        const max = Math.min(rest.length, Math.floor(remaining / size));
        for (let n = max; n >= 0; n--) {
          if (n < max) {
            if (extra <= 0 || !gap) break;
            extra--; budget--;
          }
          take[i] = n;
          fill(i + 1, remaining - n * size);
        }
        take[i] = 0;
      }
      fill(first, room);
      const used = stock.capacity - gap;
      const score = byLength ? used / stock.length : used;
      if (score > best || (score === best && used > bestSize)) {
        chosen = s; best = score; bestSize = used;
        for (let i = first; i < buckets.length; i++) pattern[i] = saved[i];
      }
    }
    if (chosen < 0) { head.ids.length = 0; continue; }
    available[chosen]--;
    const pieces = [anchor];
    for (let i = first; i < buckets.length; i++) {
      for (let n = pattern[i]; n > 0; n--) pieces.push(buckets[i].ids.pop()!);
    }
    loads.push({size: bestSize, pieces, minStock: firstFit(stocks, bestSize)});
  }
  return loads;
}

export function solveLinear(input: LinearInput): LinearPlan {
  const {parts, kerf, trimStart, trimEnd, goal} = input;
  const trim = trimStart + trimEnd, byLength = goal === 'length';
  const total = parts.reduce((n, part) => n + part.quantity, 0);
  const empty: LinearPlan = {bars: [], unplaced: parts.map(part => part.quantity)};
  // Adding one kerf to both the bin and every piece charges only internal cuts.
  const stocks = input.stocks.map(({length, quantity}, index) => ({
    length, index, capacity: length - trim + kerf, count: Math.min(total, quantity ?? total),
  })).filter(stock => stock.count > 0 && stock.capacity > kerf).sort((a, b) => a.length - b.length);
  if (!stocks.length || !total) return empty;
  const maxSize = stocks[stocks.length - 1].capacity;
  const sizes = parts.map(part => part.length + kerf);
  const ids = parts.flatMap((part, id) => sizes[id] <= maxSize ? new Array<number>(part.quantity).fill(id) : []);
  if (!ids.length) return empty;
  ids.sort((a, b) => sizes[b] - sizes[a]);

  let best = empty;
  let rank = [Infinity];
  // Only the total load of each bar constrains stock choice. Matching the
  // largest loads first to the shortest available fitting stock is optimal
  // for a fixed partition, even with mixed inventory limits.
  function consider(loads: Load[]) {
    const available = stocks.map(stock => stock.count);
    const unplaced = empty.unplaced.slice(), bars: LinearBar[] = [];
    let placed = 0, product = 0, length = 0, cuts = 0, loss = 0, longest = 0;
    for (const load of loads.slice().sort((a, b) => b.size - a.size)) {
      let s = load.minStock;
      while (s < stocks.length && !available[s]) s++;
      if (s === stocks.length) throw new Error('原料库存不足以匹配排样方案。');
      available[s]--;
      const stock = stocks[s], count = load.pieces.length;
      const slack = stock.capacity - load.size;
      const finalLoss = Math.min(kerf, slack);
      const bar = {
        stock: stock.index, pieces: load.pieces.slice(), cuts: count - (slack === 0 ? 1 : 0),
        kerfLoss: (count - 1) * kerf + finalLoss, remainder: slack - finalLoss,
      };
      bars.push(bar);
      for (const id of load.pieces) unplaced[id]--;
      placed += count;
      product += load.size - count * kerf;
      length += stock.length;
      cuts += bar.cuts;
      loss += bar.kerfLoss;
      longest = Math.max(longest, bar.remainder);
    }
    const score = [ids.length - placed, -product, byLength ? length : bars.length,
      byLength ? bars.length : length, cuts, loss, -longest];
    if (better(score, rank)) { best = {bars, unplaced}; rank = score; }
  }

  if (sizes[ids[0]] === sizes[ids[ids.length - 1]]) {
    consider(equalPieces(stocks, ids, sizes[ids[0]], byLength));
    return best;
  }
  consider(greedy(stocks, ids, sizes, 'dense'));
  if (stocks.length > 1) {
    consider(greedy(stocks, ids, sizes, 'tight'));
    consider(greedy(stocks, ids, sizes, 'cost'));
  }
  consider(patterns(stocks, ids, sizes, byLength));
  if (rank[0] > 0) {
    const ascending = ids.slice().reverse();
    consider(greedy(stocks, ascending, sizes, 'dense'));
    if (stocks.length > 1) consider(greedy(stocks, ascending, sizes, 'cost'));
  }

  // For repeated assemblies, try solving one batch and replicating it.
  // Rounding down finite inventories keeps the replicated plan feasible.
  const searchLimit = 60;
  if (ids.length > searchLimit) {
    const repeats = parts.reduce((n, part) => gcd(n, part.quantity), 0);
    if (repeats > 1 && ids.length <= searchLimit * repeats) {
      const batch = solveLinear({
        ...input,
        parts: parts.map(p => ({...p, quantity: p.quantity / repeats})),
        stocks: input.stocks.map(s => ({...s, quantity: s.quantity === null ? null : Math.floor(s.quantity / repeats)})),
      });
      const pattern = batch.bars.map(({pieces}) => {
        const size = pieces.reduce((sum, id) => sum + sizes[id], 0);
        return {size, pieces, minStock: firstFit(stocks, size)};
      });
      consider(Array.from({length: repeats}, () => pattern).flat());
    }
    return best;
  }

  // Bounded enumeration of distinct partitions for small jobs. Equivalent
  // loads are interchangeable. Search work is deterministic, not clock based.
  const loads: Load[] = [], demand = new Array<number>(stocks.length).fill(0);
  const seen = new Set<string>();
  let budget = ids.length <= 22 ? 180_000 : 55_000;
  const totalSize = ids.reduce((sum, id) => sum + sizes[id], 0);
  const minBars = Math.max(Math.ceil(totalSize / maxSize), ids.filter(id => 2 * sizes[id] > maxSize).length);
  function search(at: number, skipped: number, cost: number) {
    if (--budget < 0 || skipped > rank[0]) return;
    if (!rank[0]) {
      const count = Math.max(loads.length, minBars);
      const lower = Math.max(cost, count * stocks[0].length, totalSize + (trim - kerf) * (trim >= kerf ? count : ids.length));
      if (byLength ? lower > rank[2] || (lower === rank[2] && count >= rank[3])
        : count > rank[2] || (count === rank[2] && Math.max(lower, totalSize + (trim - kerf) * count) >= rank[3])) return;
    }
    if (at === ids.length) { consider(loads); return; }
    const signature = at + '/' + skipped + '/' + loads.map(load => load.size).sort((a, b) => a - b).join(',');
    if (seen.has(signature)) return;
    seen.add(signature);
    const id = ids[at], size = sizes[id];
    for (let i = 0; i <= loads.length && budget > 0; i++) {
      const load = loads[i], old = load?.size ?? 0;
      if (old + size > maxSize || loads.some((other, j) => j < i && other.size === old)) continue;
      const from = load?.minStock, to = firstFit(stocks, old + size);
      if (load) demand[from]--;
      demand[to]++;
      const nextCost = from === to ? cost : price(stocks, demand);
      if (nextCost !== Infinity) {
        if (load) { load.size += size; load.pieces.push(id); load.minStock = to; }
        else loads.push({size, pieces: [id], minStock: to});
        search(at + 1, skipped, nextCost);
        if (load) { load.size -= size; load.pieces.pop(); load.minStock = from; }
        else loads.pop();
      }
      demand[to]--;
      if (load) demand[from]++;
    }
    if (skipped < rank[0]) {
      let end = at + 1;
      while (end < ids.length && sizes[ids[end]] === size) end++;
      search(end, skipped + end - at, cost);
    }
  }
  search(0, 0, 0);
  return best;
}
