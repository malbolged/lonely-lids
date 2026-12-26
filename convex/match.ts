// Pair lids with tubs at the lowest total misfit. Same rule as vision/measure.py, kept here so that
// a "nope" re-solves the whole drawer instantly without starting another sandbox.
export const MAX_COST = 0.25;
export const SURE_COST = 0.15;
const CLOSE_CALL = 0.05;

export type Cost = { lid: string; tub: string; cost: number };
export type Pair = Cost & { close: boolean };

export function solve(costs: Cost[], banned: Set<string>, fixed: Cost[]): Pair[] {
  const usedL = new Set(fixed.map((f) => f.lid));
  const usedT = new Set(fixed.map((f) => f.tub));
  const open = costs.filter((c) => c.cost <= MAX_COST && !banned.has(`${c.lid}|${c.tub}`) && !usedL.has(c.lid) && !usedT.has(c.tub));
  const lids = [...new Set(open.map((c) => c.lid))];
  const tubs = [...new Set(open.map((c) => c.tub))];
  const at = new Map(open.map((c) => [`${c.lid}|${c.tub}`, c.cost]));
  const n = lids.length;
  const m = tubs.length;
  if (!n || !m) return [];

  // Hungarian method. Every lid also gets a private "stay single" column at MAX_COST.
  const cols = m + n;
  const price = (i: number, j: number) => (j < m ? (at.get(`${lids[i]}|${tubs[j]}`) ?? 9) : j - m === i ? MAX_COST : 9);
  const u = Array<number>(n + 1).fill(0);
  const pot = Array<number>(cols + 1).fill(0);
  const owner = Array<number>(cols + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    owner[0] = i;
    let j0 = 0;
    const min = Array<number>(cols + 1).fill(Infinity);
    const seen = Array<boolean>(cols + 1).fill(false);
    const way = Array<number>(cols + 1).fill(0);
    do {
      seen[j0] = true;
      const i0 = owner[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= cols; j++) {
        if (seen[j]) continue;
        const cur = price(i0 - 1, j - 1) - u[i0] - pot[j];
        if (cur < min[j]) [min[j], way[j]] = [cur, j0];
        if (min[j] < delta) [delta, j1] = [min[j], j];
      }
      for (let j = 0; j <= cols; j++) {
        if (seen[j]) {
          u[owner[j]] += delta;
          pot[j] -= delta;
        } else min[j] -= delta;
      }
      j0 = j1;
    } while (owner[j0] !== 0);
    do {
      owner[j0] = owner[way[j0]];
      j0 = way[j0];
    } while (j0);
  }

  const out: Pair[] = [];
  for (let j = 1; j <= m; j++) {
    if (!owner[j]) continue;
    const lid = lids[owner[j] - 1];
    const tub = tubs[j - 1];
    const cost = at.get(`${lid}|${tub}`);
    if (cost === undefined) continue;
    const rival = Math.min(...open.filter((c) => (c.lid === lid) !== (c.tub === tub)).map((c) => c.cost));
    out.push({ lid, tub, cost, close: cost > SURE_COST || rival - cost < CLOSE_CALL });
  }
  return out;
}

export type Kind = 'lid' | 'tub' | 'card';
export type RimCost = { a: string; b: string; cost: number };

// Keep only lid-with-tub combinations.
export function lidToTub(costs: RimCost[], kindOf: Map<string, Kind>): Cost[] {
  return costs.flatMap(({ a, b, cost }) => {
    if (kindOf.get(a) === 'lid' && kindOf.get(b) === 'tub') return [{ lid: a, tub: b, cost }];
    if (kindOf.get(b) === 'lid' && kindOf.get(a) === 'tub') return [{ lid: b, tub: a, cost }];
    return [];
  });
}

// The model looked twice and disagreed with itself about some things. Let the measurements decide:
// pick the lid/tub answers that leave the drawer best paired up, staying near the first look.
export function settle(first: Map<string, Kind>, disputed: string[], costs: RimCost[]): Map<string, Kind> {
  const open = disputed.slice(0, 9);
  let best = first;
  let bestScore = Infinity;
  for (let bits = 0; bits < 1 << open.length; bits++) {
    const kinds = new Map(first);
    let flips = 0;
    open.forEach((k, i) => {
      if (bits & (1 << i)) {
        kinds.set(k, first.get(k) === 'lid' ? 'tub' : 'lid');
        flips++;
      }
    });
    const pairs = solve(lidToTub(costs, kinds), new Set(), []);
    const score = pairs.reduce((s, p) => s + p.cost - MAX_COST, 0) + flips * 0.01;
    if (score < bestScore - 1e-9) [best, bestScore] = [kinds, score];
  }
  return best;
}
