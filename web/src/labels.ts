import type {Part} from './model';
import type {RunState} from './workers/useSolver';

export const STUDIO_NAME = 'Nest Studio';

// Legacy Sparrow imports generated these names from the numeric item ID.
// Localize only the label. The original value remains editable and exportable.
export function partLabel(part: Part): string {
  const {format,entityId} = part.source;
  return format==='sparrow' && entityId && /^\d+$/.test(entityId) && part.name==='Part '+entityId
    ? '零件 '+entityId : part.name;
}

const states: Record<RunState,string> = {
  Ready:'就绪', Initializing:'正在初始化', Running:'排样中',
  Complete:'已完成', Stopped:'已停止', Error:'排样出错',
};

export function runLabel(state: RunState,phase: string|undefined,skipping: boolean): string {
  if (state==='Running') {
    if (skipping) return '正在切换…';
    if (phase==='Exploration') return '探索阶段';
    if (phase==='Compression') return '压缩阶段';
  }
  return states[state];
}

export function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^(?:(?:Type|Range|Syntax)?Error:\s*)+/,'');
}
