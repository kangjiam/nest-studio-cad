
import type {Placement} from '../model';
import type {localRequest} from '../algorithms';
type Search=(job:ReturnType<typeof localRequest>&{comparison:boolean},send:(update:{placements:Placement[];usedLengthMm:number})=>void)=>Promise<void>|void;
export function prepareSheet(engine:string):Promise<Search>;
