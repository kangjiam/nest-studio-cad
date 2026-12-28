import type {Sketch} from './sketchModel';
export function mountSketch(root:ShadowRoot,cargo:boolean,submit:(sketch:Sketch)=>Promise<void>,close:()=>void):()=>void;
