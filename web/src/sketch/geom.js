export function reviewSketch(outer, holes = []) {
  const eps = 1e-7;
  const fail = error => ({error, area: 0, perimeter: 0});
  const dist = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);
  const turn = (a,b,c) => (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
  const gap = (p,a,b) => {
    const x = b[0]-a[0], y = b[1]-a[1];
    const t = Math.max(0, Math.min(1, ((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y)));
    return Math.hypot(p[0]-a[0]-t*x, p[1]-a[1]-t*y);
  };
  const cross = ([a,b],[c,d]) =>
    (turn(a,b,c)*turn(a,b,d)<0 && turn(c,d,a)*turn(c,d,b)<0) ||
    Math.min(gap(a,c,d),gap(b,c,d),gap(c,a,b),gap(d,a,b)) <= eps;

  function measure(shape, name) {
    if (shape?.kind === 'circle') {
      const {x,y,r} = shape;
      if (![x,y,r].every(Number.isFinite) || r <= eps) return fail(name+'的半径必须大于零。');
      return {center:[x,y], r, area:Math.PI*r*r, perimeter:2*Math.PI*r};
    }
    const p = shape?.pts;
    if (!Array.isArray(p) || p.length<3) return fail(name+'至少需要三个顶点。');
    if (!p.every(v => Array.isArray(v) && v.length===2 && v.every(Number.isFinite)))
      return fail('请检查'+name+'的顶点坐标。');
    const edges = p.map((a,i) => [a,p[(i+1)%p.length]]);
    if (edges.some(([a,b]) => dist(a,b)<=eps)) return fail(name+'有重合的顶点。');
    let area = 0, perimeter = 0;
    for (let i=0; i<p.length; i++) {
      const [a,b] = edges[i], c = p[(i+2)%p.length];
      if (gap(c,a,b)<=eps || gap(a,b,c)<=eps) return fail(name+'有折返重叠的边。');
      for (let j=i+2; j<p.length; j++) {
        if (i===0 && j===p.length-1) continue;
        if (cross(edges[i],edges[j])) return fail(name+'有自交，请调整顶点。');
      }
      area += turn(p[0],a,b)/2;
      perimeter += dist(a,b);
    }
    if (Math.abs(area)<=eps*eps) return fail(name+'的面积必须大于零。');
    return {edges, pts:p, area:Math.abs(area), perimeter};
  }

  function inside([x,y],poly) {
    let inShape = false;
    for (const [[x1,y1],[x2,y2]] of poly.edges) {
      if ((y1>y)!==(y2>y) && x<x1+(y-y1)*(x2-x1)/(y2-y1)) inShape = !inShape;
    }
    return inShape;
  }
  const hits = (a,b) => a.edges.some(e => b.edges.some(f => cross(e,f)));
  const near = (poly,circle) => poly.edges.some(([a,b]) => gap(circle.center,a,b)<=circle.r+eps);
  function contains(a,b) {
    if (a.center) return b.center ? dist(a.center,b.center)+b.r < a.r-eps :
      b.pts.every(p => dist(a.center,p)<a.r-eps);
    if (b.center) return inside(b.center,a) && !near(a,b);
    return inside(b.pts[0],a) && !hits(a,b);
  }
  function overlap(a,b) {
    if (a.center && b.center) return dist(a.center,b.center)<=a.r+b.r+eps;
    if (a.center) return overlap(b,a);
    if (b.center) return inside(b.center,a) || near(a,b);
    return inside(a.pts[0],b) || inside(b.pts[0],a) || hits(a,b);
  }

  if (!outer) return fail('请先绘制外轮廓。');
  const outline = measure(outer,'外轮廓');
  if (outline.error) return outline;
  let {area,perimeter} = outline;
  const cuts = [];
  for (const hole of holes) {
    const name = '第'+(cuts.length+1)+'个孔';
    const cut = measure(hole,name);
    if (cut.error) return cut;
    if (!contains(outline,cut)) return fail(name+'须位于外轮廓内，且不能接触边界。');
    if (cuts.some(other => overlap(cut,other))) return fail(name+'与其他孔重叠或相切。');
    area -= cut.area;
    perimeter += cut.perimeter;
    cuts.push(cut);
  }
  return {error:'',area,perimeter};
}
