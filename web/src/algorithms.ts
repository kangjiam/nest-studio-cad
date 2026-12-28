export const algorithms = {
  sparrow: 'Sparrow',
  svgnest: 'SVGnest',
  packingsolver: 'PackingSolver',
  'deepnest-next': 'deepnest-next',
  libnest2d: 'libnest2d',
  irregular: '2D-Irregular-Packing-Algorithm',
} as const;
export type Algorithm = keyof typeof algorithms;
export const isAlgorithm = (value: unknown): value is Algorithm =>
  typeof value === 'string' && Object.hasOwn(algorithms, value);

export const localInfo: Record<Exclude<Algorithm,'sparrow'>,string> = {
  svgnest: '采用遗传算法搜索，由 SVGnest 放置零件。复杂轮廓可能使用保守包络，部分空隙可能无法利用。',
  packingsolver: '在固定幅宽的材料上进行不规则排样，不允许镜像翻转。',
  'deepnest-next': '结合遗传算法和重力定位来排列零件。复杂轮廓可能使用保守包络，部分空隙可能无法利用。',
  libnest2d: '使用凸包计算临界多边形（NFP）来放置零件，凹槽内不放置其他零件。',
  irregular: '采用左下填充法。复杂轮廓可能使用保守包络，部分空隙可能无法利用。',
};
export function localRequest(doc: import('./model').Document, seed:string) {
  const {algorithm,materialWidthMm,clearanceMm,timeLimitSeconds}=doc.settings;
  return {engine:algorithm, seed, settings:{materialWidthMm,clearanceMm,timeLimitSeconds},
    parts:doc.parts.filter(p=>p.quantity>0).map(({outer,quantity,rotations})=>({outer,quantity,rotations}))};
}
