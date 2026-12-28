import {useDismissibleMenu} from './useDismissibleMenu';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Document, Point, Result } from '../model';
import { partLabel } from '../labels';
import { bounds } from '../geometry/normalize';
import { pathData } from '../geometry/path';
import type { LiveGeometry } from '../geometry/live';
import { placementBounds, selectionBounds, type GeometryEdit } from '../geometry/manipulate';
import { moveDelta, resizeEdit, rotationEdit, screenTransform, pinchCamera, type Camera } from '../geometry/gestures';
import { documentPlacements, placementKey, type CopyRef } from '../geometry/placements';
import { displayLength, unitScale, type DisplayUnit } from '../units';
import './Workspace.css';
import { coordinateGrid } from '../geometry/grid';
import {CadIcon,useCadDesktop} from '../cad/Cad';
import {cadExtents,cadFit,cadSheetLength} from './cadSheet';
import {CadDrawing,centreMarks} from './CadDrawing';

type Gesture = {
  backgroundStart?: Point; pointer: number; start: Point;
  copies: { ref: CopyRef; position: Point }[]; delta: Point; anchor: Point;
  transform?: { kind: 'scale' | 'rotate'; pivot: Point; edit?: GeometryEdit };
};

import { colors } from '../colors';
export { colors } from '../colors';

const cornerLabel = { sw: '左下角', se: '右下角', nw: '左上角', ne: '右上角' };

export default function Workspace({ document: doc, result, live, selected, selectedCopies, onSelect, onSelectCopies, onMove, onTransform,
  disabled, optimizing, polygon, onDraw, fitRequest, unit: displayUnit = 'mm', materialWidthFocused = false }: {
  optimizing: boolean; materialWidthFocused?: boolean; unit?: DisplayUnit; fitRequest: number; document: Document; result?: Result;
  live?: LiveGeometry & { sequence: number }; selected: string[]; selectedCopies: CopyRef[];
  onSelect: (copy?: CopyRef, toggle?: boolean) => void;
  onSelectCopies: (copies: CopyRef[]) => void;
  onMove: (positions: { partId: string; copyIndex: number; position: Point }[]) => void | Promise<void>;
  disabled: boolean; onTransform: (edit: GeometryEdit, copies?: CopyRef[]) => void | Promise<void>;
  polygon?: Point[]; onDraw?: (point: Point) => void;
}) {
  const svg = useRef<SVGSVGElement>(null), space = useRef(false);
  const cad=useCadDesktop(),follow=useRef(true);
  const [cadGrid,setCadGrid]=useState(false);
  const showGrid=!cad||cadGrid;
  const touches = useRef(new Map<number, Point>());
  const pinch = useRef<{ camera: Camera; size: { width: number; height: number }; start: [Point, Point] } | undefined>(undefined);
  const touchDraw = useRef<{ pointer: number; screen: Point; world: Point } | undefined>(undefined);
  const [normalOutlines, setNormalOutlines] = useState(false), [liveOutlines, setLiveOutlines] = useState(true);
  const liveGhost = optimizing && !!live;
  const outlines = liveGhost ? liveOutlines : normalOutlines;
  const setOutlines = liveGhost ? setLiveOutlines : setNormalOutlines;
  useEffect(() => { setLiveOutlines(true); }, [liveGhost]);
  const [snapping, setSnapping] = useState(true), [grid, setGrid] = useState(1), [angleStep, setAngleStep] = useState(15);
  const [size, setSize] = useState({ width: 800, height: 500 });
  const [camera, setCamera] = useState<Camera>({ x: -20, y: -120, w: 220, h: 160 });
  const [marquee,setMarquee]=useState<{pointer:number;start:Point;end:Point;screen:Point;ref?:CopyRef}>();
  const [drag, setDrag] = useState<Gesture>(), [pending, setPending] = useState<Gesture>();
  const displayedDrag = drag ?? pending;
  const selection = useMemo(()=>selectionBounds(doc, selected, selectedCopies),[doc,selected,selectedCopies]), unit = Math.max(camera.w / size.width, camera.h / size.height);
  const coordinates = useMemo(()=>coordinateGrid(camera, size.width, size.height, unitScale(displayUnit)),[camera,size,displayUnit]);
  const showWidth = materialWidthFocused && Number.isFinite(doc.settings.materialWidthMm) && doc.settings.materialWidthMm > 0;
  const preview = displayedDrag?.transform?.edit, hit = (size.width < 700 ? 22 : 11) * unit;

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const {width,height}=entry.contentRect;
      // A hidden editor reports 0 × 0. Preserve its last valid grid scale.
      if(width>0 && height>0)setSize(old=>old.width===width&&old.height===height?old:{width,height});
    });
    observer.observe(svg.current!);
    return () => observer.disconnect();
  }, []);

  const moved = useMemo(() => new Map(displayedDrag?.copies.map(copy => [placementKey(copy.ref),
    [copy.position[0] + displayedDrag.delta[0], copy.position[1] + displayedDrag.delta[1]] as Point])), [displayedDrag]);
  const placements = useMemo(() => result?.placements ?? documentPlacements(doc), [result, doc]);
  const world = !!result;
  const manualBox=useMemo(()=>cad&&!world?cadExtents(doc,placements):undefined,[cad,world,placements,doc.parts]);
  const stockLength=cad&&(world||manualBox)?cadSheetLength(doc,result,manualBox):undefined;
  const {fitView,sheetLength}=useMemo(()=>{
    const view=cadFit(size,stockLength===undefined?manualBox:[0,0,stockLength,doc.settings.materialWidthMm]);
    // A small draft on a wide roll can otherwise collapse to a few pixels.
    // Leave room to pick the part and its handles before there is a solution.
    if(manualBox&&stockLength!==undefined&&Math.max(manualBox[2]-manualBox[0],manualBox[3]-manualBox[1])<88*view.w/size.width)
      return {fitView:cadFit(size,manualBox),sheetLength:undefined};
    return {fitView:view,sheetLength:stockLength};
  },[size,stockLength,manualBox,doc.settings.materialWidthMm]);
  const zoomPercent=Math.max(1,Math.round(100*fitView.w/size.width/unit));
  const partPaths = useMemo(() => doc.parts.map(part => pathData([part.outer, ...part.holes])), [doc.parts]);
  const marks=useMemo(()=>cad?doc.parts.map(p=>centreMarks(p.holes)):[],[cad,doc.parts]);
  const drawings = useMemo(() => {
    const parts = new Map(doc.parts.map((part, index) => [part.id, {part, index}]));
    return placements.slice().reverse().map(placement => {
      const {part, index} = parts.get(placement.partId)!;
      return {...placement, index, path:partPaths[index], outer:part.outer,
        box:bounds(part.outer) as [number,number,number,number], position:[placement.xMm,placement.yMm] as Point};
    });
  }, [placements, doc.parts, partPaths]);

  function fit() {
    if(cad){
      follow.current=true;
      setCamera(fitView);
      return;
    }
    const all: Point[] = [];
    for (const drawing of drawings) {
      const radians = drawing.angleDeg * Math.PI / 180, c = Math.cos(radians), s = Math.sin(radians);
      for (const [x, y] of drawing.outer) all.push([drawing.position[0] + x * c - y * s, -drawing.position[1] - (x * s + y * c)]);
    }
    if (world) all.push([0, 0], [result!.usedLengthMm, -doc.settings.materialWidthMm]);
    if (!all.length) return;
    const [x0, y0, x1, y1] = bounds(all), pad = Math.max(x1 - x0, y1 - y0) * .07 + 2;
    setCamera({ x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad });
  }
  // A project switch increments fitRequest even with the same part count.
  useEffect(fit, [doc.parts.length, fitRequest,cad]);
  // The CAD sheet follows new solutions until the user pans or zooms.
  // Keep the camera still throughout manual edits and pointer gestures.
  useEffect(()=>{
    if(cad&&world)follow.current=true;
  },[cad,world]);
  useEffect(()=>{
    if(cad&&world&&follow.current)setCamera(fitView);
  },[cad,world,sheetLength]);
  useEffect(()=>{
    if(cad&&follow.current)setCamera(fitView);
  },[cad,size]);
  // Align once at solve start / first layout, and after viewport resizing.
  // Normalize the horizontal viewBox to account for SVG aspect-ratio padding.
  useEffect(() => {
    if (cad || !optimizing || !size.width || !size.height) return;
    setCamera(previous => {
      const width = Math.max(previous.w / size.width, previous.h / size.height) * size.width;
      return { ...previous, x: -width * .1, w: width };
    });
  }, [cad,optimizing, world, size.width, size.height]);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (svg.current?.closest('[hidden]')) return;
      if (event.key === 'Escape') { setDrag(undefined); setMarquee(undefined); touches.current.clear(); pinch.current = undefined; touchDraw.current = undefined; }
      if (event.code === 'Space' && (event.target === document.body || event.target instanceof Node && !!svg.current?.contains(event.target))) { space.current = true; event.preventDefault(); }
    };
    const up = (event: KeyboardEvent) => { if (event.code === 'Space') space.current = false; };
    const blur = () => { space.current = false; setDrag(undefined); setMarquee(undefined); touches.current.clear(); pinch.current = undefined; touchDraw.current = undefined; };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, []);

  function point(x: number, y: number): Point {
    const transformed = new DOMPoint(x, y).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [transformed.x, transformed.y];
  }
  function zoom(factor: number, at: Point = [camera.x + camera.w / 2, camera.y + camera.h / 2]) {
    follow.current=false;
    const fx = (at[0] - camera.x) / camera.w, fy = (at[1] - camera.y) / camera.h;
    setCamera(previous => previous.w * factor < .01 || previous.w * factor > 1e7 ? previous :
      ({ x: previous.x + fx * previous.w * (1 - factor), y: previous.y + fy * previous.h * (1 - factor),
        w: previous.w * factor, h: previous.h * factor }));
  }
  useEffect(() => {
    const element = svg.current!;
    const wheel = (event: WheelEvent) => { event.preventDefault(); zoom(Math.exp(Math.max(-1, Math.min(1, event.deltaY / 500))), point(event.clientX, event.clientY)); };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [camera]);

  const selectedSet = useMemo(() => new Set(selectedCopies.map(placementKey)), [selectedCopies]);
  const shapes = useMemo(() => drawings.map(drawing => {
    const index = drawing.index, key = placementKey(drawing), active = selectedSet.size ? selectedSet.has(key) : selected.includes(drawing.partId);
    const position = moved.get(key) ?? drawing.position, [x0, y0, x1, y1] = drawing.box;
    const fill = outlines ? 'light-dark(black, white)' : cad ? 'var(--cad-piece)' : colors[index % colors.length], fillOpacity = outlines ? .1 : 1;
    const stroke = cad ? (active?'var(--cad-active)':outlines?'var(--cad-outline)':'var(--cad-cut)') :
      outlines ? (active ? 'var(--accent)' : 'var(--muted)') : active ? 'var(--ink)' :
      `light-dark(#64748b, color-mix(in srgb, ${colors[index % colors.length]} 60%, white))`;
    const strokeWidth = cad ? (active?2:outlines?1:.85) : outlines ? (active ? 1.5 : 1) : (active ? 3 : 2);
    const opacity = selected.length && !active ? .5 : 1;
    const transform = `translate(${position[0]} ${-position[1]}) rotate(${-drawing.angleDeg}) scale(1 -1)`;
    return <g key={key} data-preparation-copy={!world ? drawing.copyIndex : undefined} data-placement-key={key} opacity={opacity}
      transform={preview?.kind==='scale' && selected.includes(drawing.partId)
        ? screenTransform(active ? preview : {...preview,pivot:position}) : active ? screenTransform(preview) : undefined}>
      <g data-part={drawing.partId} data-copy-index={drawing.copyIndex} transform={transform}>
        <path d={drawing.path} fillRule="evenodd" fill={fill} fillOpacity={fillOpacity} pointerEvents="all" stroke={stroke}
          strokeWidth={strokeWidth} vectorEffect="non-scaling-stroke" />
        {cad&&!outlines&&marks[index]&&<path d={marks[index]} className="cad-bore-datum" pointerEvents="none"
          fill="none" vectorEffect="non-scaling-stroke"/>}
        {active && <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} fill="none" stroke="var(--accent)"
          strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        <title>{partLabel(doc.parts[index])} · 副本 {drawing.copyIndex + 1}{active ? ' · 已选中' : ''}</title>
      </g>
    </g>;
  }), [drawings, selected, selectedSet, preview, moved, outlines, world, doc.parts,cad,marks]);

  const snapMenu=useRef<HTMLDetailsElement>(null);useDismissibleMenu(snapMenu);
  useEffect(()=>{
    if(!cad)return;
    const command=(event:Event)=>{
      if(svg.current?.closest('[hidden]'))return;
      switch((event as CustomEvent<string>).detail){
        case 'fit':fit();break;
        case 'in':zoom(.8);break;
        case 'out':zoom(1.25);break;
        case 'grid':setCadGrid(v=>!v);break;
        case 'snap':setSnapping(v=>!v);break;
        case 'outline':setOutlines(v=>!v);break;
        case 'settings':{
          const menu=snapMenu.current;
          if(menu){
            menu.open=true;
            menu.querySelector('summary')?.focus({preventScroll:true});
          }
          break;
        }
      }
    };
    window.addEventListener('cad-canvas',command);
    return ()=>window.removeEventListener('cad-canvas',command);
  },[cad,fitView,camera,setOutlines]);
  useEffect(()=>{
    if(!cad)return;
    const frame=requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('cad-canvas-state',{
      detail:{zoom:zoomPercent,grid:cadGrid,snap:snapping,outline:outlines},
    })));
    return ()=>cancelAnimationFrame(frame);
  },[cad,zoomPercent,cadGrid,snapping,outlines]);

  return <div className={cad?'canvas-wrap cad-canvas':'canvas-wrap'}>
    <div className="canvas-tools"><details className="cad-snapping" ref={snapMenu}><summary>{cad&&<CadIcon name="snap" size={16}/>}{cad?'吸附设置':snapping?'吸附开启':'吸附关闭'}</summary><div>
      <label className="checkbox"><input type="checkbox" checked={snapping} onChange={event => setSnapping(event.target.checked)} />启用吸附</label>
      <label>网格间距（{displayUnit}）<select value={grid} onChange={event => setGrid(Number(event.target.value))}>{[.1, 1, 5, 10].map(value => <option key={value} value={value}>{displayLength(value, displayUnit)}</option>)}</select></label>
      <label>角度步长<select value={angleStep} onChange={event => setAngleStep(Number(event.target.value))}>{[1, 5, 15, 45, 90].map(value => <option key={value} value={value}>{value}°</option>)}</select></label>
      <small>按住 Alt 可暂时关闭吸附。手动输入的数值不受吸附影响。</small>
    </div></details>{!cad&&<><button aria-label="轮廓模式" aria-pressed={outlines} title="显示轮廓并淡化填充色" onClick={() => setOutlines(!outlines)}><span aria-hidden="true">👻</span></button>
      <button onClick={fit}>适应窗口</button><button aria-label="缩小" onClick={() => zoom(1.25)}>−</button><button aria-label="放大" onClick={() => zoom(.8)}>+</button></>}</div>
    <svg ref={svg} tabIndex={0} className="workspace-svg" aria-label={world ? (live ? '实时排样' : '有效排样结果') : '排样准备图'} role="img" data-live-sequence={live?.sequence}
      style={{ '--camera-unit': `${unit}px` } as CSSProperties} viewBox={`${camera.x} ${camera.y} ${camera.w} ${camera.h}`}
      onPointerDown={event => {
        event.currentTarget.focus({preventScroll:true});
        if (event.pointerType === 'touch') {
          if (touches.current.size >= 2) return;
          event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect();
          touches.current.set(event.pointerId, [event.clientX - rect.left, event.clientY - rect.top]); event.currentTarget.setPointerCapture(event.pointerId);
          if (touches.current.size === 2) { follow.current=false;pinch.current = { camera, size, start: [...touches.current.values()] as [Point, Point] }; touchDraw.current = undefined; setDrag(undefined); return; }
          if (pinch.current) return;
        }
        if ((event.button !== 0 && event.button !== 1) || drag || pending) return;
        const handle = (event.target as Element).closest('[data-handle]')?.getAttribute('data-handle');
        if (handle && selection && !disabled && event.button === 0 && !space.current && !event.metaKey && !event.ctrlKey) {
          event.preventDefault(); const [x0, y0, x1, y1] = selection;
          const pivot: Point = handle === 'rotate' ? [(x0 + x1) / 2, (y0 + y1) / 2] :
            [handle.includes('e') ? x0 : x1, handle.includes('n') ? y0 : y1];
          const current = point(event.clientX, event.clientY);
          const start: Point = handle === 'rotate' ? [current[0], -current[1]] :
            [handle.includes('e') ? x1 : x0, handle.includes('n') ? y1 : y0];
          setDrag({ pointer: event.pointerId, start, copies: [], delta: [0, 0], anchor: [0, 0],
            transform: { kind: handle === 'rotate' ? 'rotate' : 'scale', pivot } }); event.currentTarget.setPointerCapture(event.pointerId); return;
        }
        const cursor = point(event.clientX, event.clientY), target = (event.target as Element).closest('[data-part]');
        const partId = target?.getAttribute('data-part') ?? undefined, rawCopy = target?.getAttribute('data-copy-index');
        const copyIndex = rawCopy === null || rawCopy === undefined ? NaN : Number(rawCopy);
        const ref = partId && Number.isInteger(copyIndex) ? { partId, copyIndex } : undefined;
        if((event.metaKey||event.ctrlKey)&&!space.current&&!polygon&&!disabled&&event.button===0) {
          event.preventDefault();setMarquee({pointer:event.pointerId,start:cursor,end:cursor,screen:[event.clientX,event.clientY],ref});event.currentTarget.setPointerCapture(event.pointerId);return;
        }
        const pan = space.current || event.button === 1 || (!ref && !polygon);
        if (polygon && !pan) { const p = point(event.clientX, event.clientY); if (event.pointerType === 'touch') touchDraw.current = { pointer: event.pointerId, screen: [event.clientX, event.clientY], world: [p[0], -p[1]] }; else onDraw?.([p[0], -p[1]]); return; }
        if (!pan && event.shiftKey) { onSelect(ref, true); return; }
        if (!pan && (!ref || !selectedSet.has(placementKey(ref)))) onSelect(ref);
        if (pan || (!disabled && ref)) {
          event.preventDefault();
          const refs = pan ? [] : ref && selectedSet.has(placementKey(ref)) ? selectedCopies : ref ? [ref] : [];
          const copies = placements.filter(placement => refs.some(candidate => placementKey(candidate) === placementKey(placement)))
            .map(placement => ({ ref: { partId: placement.partId, copyIndex: placement.copyIndex }, position: [placement.xMm, placement.yMm] as Point }));
          const box = selectionBounds(doc, refs.map(candidate => candidate.partId), refs);
          setDrag({ backgroundStart: pan && !ref && event.button === 0 && !space.current ? [event.clientX, event.clientY] : undefined,
            pointer: event.pointerId, copies, start: point(event.clientX, event.clientY), delta: [0, 0], anchor: box ? [box[0], box[1]] : [0, 0] });
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      }}
      onPointerMove={event => {
        if(marquee?.pointer===event.pointerId){setMarquee({...marquee,end:point(event.clientX,event.clientY)});return;}
        if (touches.current.has(event.pointerId)) {
          const rect = event.currentTarget.getBoundingClientRect(); touches.current.set(event.pointerId, [event.clientX - rect.left, event.clientY - rect.top]);
          if (pinch.current) { if (touches.current.size === 2) setCamera(pinchCamera(pinch.current.camera, pinch.current.size, pinch.current.start, [...touches.current.values()] as [Point, Point])); return; }
          if (touchDraw.current && Math.hypot(event.clientX - touchDraw.current.screen[0], event.clientY - touchDraw.current.screen[1]) > 6) touchDraw.current = undefined;
        }
        if (!drag || event.pointerId !== drag.pointer) return;
        if (drag.transform) {
          const current = point(event.clientX, event.clientY), enabled = snapping && !event.altKey;
          const edit = drag.transform.kind === 'scale' ? resizeEdit(drag.start, [current[0], -current[1]], drag.transform.pivot, enabled ? grid : 0) : rotationEdit(drag.start, [current[0], -current[1]], drag.transform.pivot, enabled ? angleStep : 0);
          setDrag({ ...drag, transform: { ...drag.transform, edit } }); return;
        }
        const current = point(event.clientX, event.clientY), dx = current[0] - drag.start[0], dy = current[1] - drag.start[1];
        if (drag.copies.length) setDrag({ ...drag, delta: moveDelta([drag.start[0], -drag.start[1]], [current[0], -current[1]], drag.anchor, snapping && !event.altKey ? grid : 0) });
        else {
          follow.current=false;
          setCamera({ ...camera, x: camera.x - dx, y: camera.y - dy });
        }
      }}
      onPointerUp={event => {
        if(marquee?.pointer===event.pointerId) {
          const x0=Math.min(marquee.start[0],marquee.end[0]),x1=Math.max(marquee.start[0],marquee.end[0]);
          const y0=-Math.max(marquee.start[1],marquee.end[1]),y1=-Math.min(marquee.start[1],marquee.end[1]);
          if(Math.hypot(event.clientX-marquee.screen[0],event.clientY-marquee.screen[1])<3){if(marquee.ref)onSelect(marquee.ref,true);}
          else onSelectCopies([...selectedCopies,...drawings.filter(copy=>{const b=placementBounds(doc.parts[copy.index],copy);return !selectedSet.has(placementKey(copy))&&b[0]>=x0&&b[1]>=y0&&b[2]<=x1&&b[3]<=y1;}).map(({partId,copyIndex})=>({partId,copyIndex}))]);
          setMarquee(undefined);event.currentTarget.releasePointerCapture(event.pointerId);return;
        }
        touches.current.delete(event.pointerId);
        if (pinch.current) { if (!touches.current.size) pinch.current = undefined; setDrag(undefined); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); return; }
        if (touchDraw.current?.pointer === event.pointerId) { onDraw?.(touchDraw.current.world); touchDraw.current = undefined; }
        if (!drag || event.pointerId !== drag.pointer) return;
        const edit = drag.transform?.edit;
        if (drag.backgroundStart && Math.hypot(event.clientX - drag.backgroundStart[0], event.clientY - drag.backgroundStart[1]) < 3) onSelect();
        const transformed = edit && (edit.kind === 'scale' ? edit.factor !== 1 : edit.degrees !== 0), translated = drag.copies.length && drag.delta.some(value => value !== 0);
        if (transformed || translated) {
          setPending(drag);
          const positions = drag.copies.map(copy => ({ ...copy.ref, position: [copy.position[0] + drag.delta[0], copy.position[1] + drag.delta[1]] as Point }));
          void Promise.resolve(transformed ? onTransform(edit!, selectedCopies) : onMove(positions)).finally(() => setPending(undefined));
        }
        setDrag(undefined); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerCancel={event => { touches.current.delete(event.pointerId); if (!touches.current.size) pinch.current = undefined; touchDraw.current = undefined; setDrag(undefined); setMarquee(undefined); }}
      onLostPointerCapture={event => { touches.current.delete(event.pointerId); if (!touches.current.size) pinch.current = undefined; touchDraw.current = undefined; setDrag(undefined); setMarquee(undefined); }}>
      {cad&&sheetLength!==undefined&&<rect className="cad-sheet" x={0} y={-doc.settings.materialWidthMm} width={sheetLength} height={doc.settings.materialWidthMm}
        fill={outlines?'none':'var(--cad-stock)'} pointerEvents="none" vectorEffect="non-scaling-stroke" />}
      {!cad&&world && <><rect x="0" y={-doc.settings.materialWidthMm} width={result!.usedLengthMm} height={doc.settings.materialWidthMm} fill={outlines ? 'none' : 'var(--material-fill)'} stroke="var(--secondary)" vectorEffect="non-scaling-stroke" />
        <text x="0" y={-doc.settings.materialWidthMm - 2} fontSize={camera.w / 70} fill="var(--muted)">{(result!.usedLengthMm / unitScale(displayUnit)).toFixed(2)} {displayUnit} × {displayLength(doc.settings.materialWidthMm, displayUnit)} {displayUnit}</text></>}
      {showWidth && <g className="material-width-band" data-material-width-band={doc.settings.materialWidthMm} pointerEvents="none" aria-hidden="true"><rect x={coordinates.left} y={-doc.settings.materialWidthMm} width={size.width * unit} height={doc.settings.materialWidthMm} /><path d={`M${coordinates.left},0h${size.width * unit}M${coordinates.left},${-doc.settings.materialWidthMm}h${size.width * unit}`} vectorEffect="non-scaling-stroke" /></g>}
      {showGrid&&<g className="coordinate-grid" aria-hidden="true" pointerEvents="none" data-grid-step={coordinates.major}>{(['minor', 'major', 'origin'] as const).map(kind => <path key={kind} className={kind} fill="none" vectorEffect="non-scaling-stroke" d={[...coordinates.x.filter(t => (t.value === 0 ? 'origin' : t.major ? 'major' : 'minor') === kind).map(t => `M${t.mm},${coordinates.top}v${size.height * unit}`), ...coordinates.y.filter(t => (t.value === 0 ? 'origin' : t.major ? 'major' : 'minor') === kind).map(t => `M${coordinates.left},${-t.mm}h${size.width * unit}`)].join(' ')} />)}</g>}
      {shapes}
      {cad&&<CadDrawing length={sheetLength} width={doc.settings.materialWidthMm} unit={unit} displayUnit={displayUnit}
        indicator={(sheetLength===undefined&&manualBox)||doc.settings.materialWidthMm/unit<72?
          [coordinates.left/unit+32,coordinates.top/unit+size.height-23]:undefined}/>}
      {marquee&&<rect data-selection-marquee x={Math.min(marquee.start[0],marquee.end[0])} y={Math.min(marquee.start[1],marquee.end[1])} width={Math.abs(marquee.end[0]-marquee.start[0])} height={Math.abs(marquee.end[1]-marquee.start[1])} fill="var(--accent)" fillOpacity=".12" stroke="var(--accent)" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none"/>}
      {showWidth && <g className="material-width-outside" pointerEvents="none" aria-hidden="true"><rect x={coordinates.left} y={coordinates.top} width={size.width * unit} height={Math.max(0, -doc.settings.materialWidthMm - coordinates.top)} /><rect x={coordinates.left} y="0" width={size.width * unit} height={Math.max(0, coordinates.top + size.height * unit)} /></g>}
      {!disabled && !polygon && selection && <g transform={screenTransform(preview)} className="cad-handles">
        <rect x={selection[0] + (drag?.copies.length ? drag.delta[0] : 0)} y={-selection[3] - (drag?.copies.length ? drag.delta[1] : 0)} width={selection[2] - selection[0]} height={selection[3] - selection[1]} fill="none" stroke="var(--accent)" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />
        {!drag?.copies.length && <>{(['sw', 'se', 'nw', 'ne'] as const).map(corner => { const x = corner.includes('e') ? selection[2] : selection[0], y = -(corner.includes('n') ? selection[3] : selection[1]); return <g key={corner} data-handle={corner} style={{ cursor: corner === 'ne' || corner === 'sw' ? 'nesw-resize' : 'nwse-resize' }}><rect x={x - hit} y={y - hit} width={2 * hit} height={2 * hit} fill="transparent" /><rect x={x - 4 * unit} y={y - 4 * unit} width={8 * unit} height={8 * unit} fill="var(--panel)" stroke="var(--accent)" vectorEffect="non-scaling-stroke" /><title>拖动{cornerLabel[corner]}调整大小</title></g>; })}
          <g data-handle="rotate" style={{ cursor: 'grab' }}><line x1={(selection[0] + selection[2]) / 2} x2={(selection[0] + selection[2]) / 2} y1={-selection[3]} y2={-selection[3] - 28 * unit} stroke="var(--accent)" vectorEffect="non-scaling-stroke" /><circle cx={(selection[0] + selection[2]) / 2} cy={-selection[3] - 28 * unit} r={hit} fill="transparent" /><circle cx={(selection[0] + selection[2]) / 2} cy={-selection[3] - 28 * unit} r={5 * unit} fill="var(--panel)" stroke="var(--accent)" vectorEffect="non-scaling-stroke" /><title>旋转所选零件</title></g></>}
      </g>}
      {world && live && <g transform="scale(1 -1)" pointerEvents="none" aria-label="重叠区域">{live.overlaps.map((rings, index) => <path key={index} data-overlap="true" d={pathData(rings)} fillRule="evenodd" fill={outlines ? 'none' : '#e34e4e'} stroke="#c72b36" strokeWidth={outlines ? 2 : 1} vectorEffect="non-scaling-stroke" />)}</g>}
      {polygon && <g transform="scale(1 -1)"><polyline points={polygon.map(p => p.join(',')).join(' ')} fill="none" stroke="#176b58" strokeWidth="2" vectorEffect="non-scaling-stroke" />{polygon.map((p, index) => <circle key={index} cx={p[0]} cy={p[1]} r={camera.w / 250} fill="#176b58" />)}</g>}
    </svg>
    {showGrid&&<svg className="coordinate-rulers" viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" aria-label={`坐标标尺（${displayUnit}）`} role="img"><rect x="0" y="0" width={size.width} height="20" /><rect x="0" y="0" width="20" height={size.height} /><path fill="none" d={[...coordinates.x.map(t => { const x = (t.mm - coordinates.left) / unit; return x < 22 ? '' : `M${x},${t.major ? 14 : 17}V20`; }), ...coordinates.y.map(t => { const y = (-t.mm - coordinates.top) / unit; return y < 22 ? '' : `M${t.major ? 14 : 17},${y}H20`; })].join(' ')} />{coordinates.x.filter(t => t.major).map(t => { const x = (t.mm - coordinates.left) / unit; return x < 22 ? null : <text key={t.value} x={x + 3} y="10" data-axis="x" data-value={t.value}>{t.value}</text>; })}{coordinates.y.filter(t => t.major).map(t => { const y = (-t.mm - coordinates.top) / unit; return y < 22 ? null : <text key={t.value} transform={`translate(10 ${y - 3}) rotate(-90)`} data-axis="y" data-value={t.value}>{t.value}</text>; })}<rect width="20" height="20" /><text x="10" y="12" textAnchor="middle">{displayUnit}</text></svg>}
    {(!cad||polygon)&&<p className="canvas-hint">{disabled ? (live ? '正在排样，重叠区域以红色标出。' : result ? '几何校验通过。' : '正在准备排样…') : polygon ? '单击添加顶点 · 按 Enter 完成 · 按 Escape 取消' : result ? '几何校验通过。选择副本进行调整。' : '选中副本后可调整尺寸或拖动位置。'} {!disabled&&<span className="preparation-shortcuts"><kbd>R</kbd> 切换角度 · <kbd>+</kbd>/<kbd>−</kbd> 增减件数</span>} <span>{!disabled&&'按住 ⌘/Ctrl 单击或框选可多选 · '}拖动空白处平移 · 滚轮或双指缩放</span></p>}
  </div>;
}
