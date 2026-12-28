export type Point=[number,number];
export type FigurePlot={
  path:(pts:Point[],closed:boolean,color?:string,fill?:string)=>void;
  text:(value:string,at:Point,height:number,rotation:number)=>void;
};

type Contour={points:Point[];closed:boolean};

// geometry/path.ts emits M, L and Z for every outer ring and hole. The
// dimension marks in SheetDrawing also use H, V and relative line segments.
// Read vertices directly: sampling by arc length would round off small cuts.
function contours(d:string):Contour[]{
  const tokens=d.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[a-z]/gi)??[];
  const paths:Contour[]=[];
  let x=0,y=0,i=0,cmd='',current:Contour|undefined;
  while(i<tokens.length){
    if(/[a-z]/i.test(tokens[i][0]))cmd=tokens[i++];
    const op=cmd.toUpperCase(),relative=cmd!==op;
    if(op==='Z'){
      if(current){
        current.closed=true;
        [x,y]=current.points[0];
        current=undefined;
      }
      cmd='';
      continue;
    }
    if(op!=='M'&&op!=='L'&&op!=='H'&&op!=='V')break;
    const x0=x,y0=y;
    if(op!=='V')x=Number(tokens[i++])+(relative?x0:0);
    if(op!=='H')y=Number(tokens[i++])+(relative?y0:0);
    if(!Number.isFinite(x)||!Number.isFinite(y))break;
    if(op==='M'){
      current={points:[],closed:false};
      paths.push(current);
      cmd=relative?'l':'L';
    }else if(!current){
      current={points:[[x0,y0]],closed:false};
      paths.push(current);
    }
    current.points.push([x,y]);
  }
  return paths;
}

function screen(m:DOMMatrix,x:number,y:number):Point{
  return [m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f];
}

// Computed SVG paint resolves inherited strokes, CSS variables and cargo tints.
function paint(value:string):string|undefined{
  if(/^#[0-9a-f]{6}$/i.test(value))return value.toUpperCase();
  if(!/^rgba?\(/i.test(value))return undefined;
  const rgb=value.match(/[\d.]+/g);
  if(!rgb||rgb.length<3||Number(rgb[3])===0)return undefined;
  return '#'+rgb.slice(0,3).map(c=>Math.round(Number(c)).toString(16).padStart(2,'0')).join('').toUpperCase();
}

/** Coordinates stay in viewport pixels, just like the report's DOM boxes.
 * The DXF writer handles page offsets, physical units and the Y-axis flip. */
export function drawFigures(root:HTMLElement,plot:FigurePlot):void{
  const figures=root.querySelectorAll<SVGSVGElement>('svg.ns-sheet,.cad-report-table svg,svg.ns-load-drawing');
  for(const svg of Array.from(figures)){
    // A preview and its export clone may contain the exact same React IDs.
    // Resolve references within this particular drawing, never the document.
    const defs=new Map<string,SVGPathElement>();
    svg.querySelectorAll<SVGPathElement>('defs path[id]').forEach(p=>defs.set(p.id,p));
    const cache=new Map<SVGPathElement,Contour[]>();
    const shapes=svg.querySelectorAll<SVGGraphicsElement>('rect,path,use,text,polygon,polyline');
    for(const shape of Array.from(shapes)){
      if(shape.closest('defs'))continue;
      let m=shape.getScreenCTM();
      if(!m)continue;
      const css=getComputedStyle(shape);
      const stroke=paint(css.stroke),fill=paint(css.fill);
      if(shape instanceof SVGPolygonElement||shape instanceof SVGPolylineElement){
        // Preserve painter's order, including the frame behind and in front
        // of the cargo. Each projected face is a separate editable polygon.
        const points:Point[]=[];
        for(let i=0;i<shape.points.numberOfItems;i++){
          const p=shape.points.getItem(i);
          points.push(screen(m,p.x,p.y));
        }
        const closed=shape instanceof SVGPolygonElement;
        if(points.length>=2)plot.path(points,closed,stroke,closed?fill:undefined);
      }else if(shape instanceof SVGTextElement){
        const x=shape.x.baseVal,y=shape.y.baseVal;
        const at=screen(m,x.numberOfItems?x.getItem(0).value:0,y.numberOfItems?y.getItem(0).value:0);
        const height=parseFloat(css.fontSize)*Math.hypot(m.c,m.d);
        const rotation=Math.atan2(-m.b,m.a)*180/Math.PI||0;
        plot.text(shape.textContent??'',at,height,rotation);
      }else if(shape instanceof SVGRectElement){
        const x=shape.x.baseVal.value,y=shape.y.baseVal.value;
        const right=x+shape.width.baseVal.value,bottom=y+shape.height.baseVal.value;
        plot.path([screen(m,x,y),screen(m,right,y),screen(m,right,bottom),screen(m,x,bottom)],true,stroke);
      }else{
        let source:SVGPathElement|undefined;
        if(shape instanceof SVGUseElement){
          source=defs.get(shape.href.baseVal.slice(1));
          if(!source)continue;
          m=m.translate(shape.x.baseVal.value,shape.y.baseVal.value);
          const transforms=source.transform.baseVal;
          for(let i=0;i<transforms.numberOfItems;i++)m=m.multiply(transforms.getItem(i).matrix);
        }else if(shape instanceof SVGPathElement)source=shape;
        if(!source)continue;
        let rings=cache.get(source);
        if(!rings){
          rings=contours(source.getAttribute('d')??'');
          cache.set(source,rings);
        }
        const matrix=m;
        for(const ring of rings){
          if(ring.points.length>=2)plot.path(ring.points.map(([x,y])=>screen(matrix,x,y)),ring.closed,stroke??fill);
        }
      }
    }
  }
}
