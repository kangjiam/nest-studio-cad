import type { SolverMessage } from './workers/protocol';
import './styles.css';
import { SOLVER_REVISION } from './model';

const run = document.querySelector<HTMLButtonElement>('#run')!;
const stop = document.querySelector<HTMLButtonElement>('#stop')!;
const state = document.querySelector<HTMLElement>('#state')!;
const messages = document.querySelector<HTMLElement>('#messages')!;
const count = document.querySelector<HTMLOutputElement>('#count')!;
let worker: Worker | undefined;
let runId = 0;
let watchdog: ReturnType<typeof setTimeout>;
let heartbeat = 0;
const labels = {
  Ready:'就绪', Initializing:'正在初始化', Running:'正在排样', Stopped:'已停止', Complete:'已完成',
  'Stopped: solve watchdog':'运行超时，已停止',
  'Error: initialization exceeded 15 seconds':'初始化超过 15 秒，已停止',
};
let diagnosticState = 'Ready';
function setState(reason:string) {
  // Use the original state codes in exported bridge diagnostics.
  diagnosticState = reason;
  state.textContent = labels[reason as keyof typeof labels] ?? reason.replace(/^Error: /,'运行失败，');
}
let candidates: Extract<SolverMessage, { type: 'candidate' }>[] = [];
setInterval(() => { document.querySelector('#heartbeat')!.textContent = String(++heartbeat); }, 100);
document.querySelector<HTMLButtonElement>('#diagnostics')!.onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ solverRevision: SOLVER_REVISION,
    seed: '42', state: diagnosticState, candidates })], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'sparrow-bridge-diagnostics.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

function finish(reason: string) {
  worker?.postMessage({type:'stop'});
  worker = undefined;
  clearTimeout(watchdog);
  setState(reason);
  run.disabled = false;
  stop.disabled = true;
}

stop.onclick = () => finish('Stopped');
run.onclick = async () => {
  const id = ++runId;
  run.disabled = true;
  stop.disabled = false;
  setState('Initializing');
  messages.textContent = '';
  candidates = [];
  count.value = '0';
  watchdog = setTimeout(() => finish('Error: initialization exceeded 15 seconds'), 15_000);
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}examples/swim.json`);
    if (!response.ok) throw new Error(`示例加载失败（HTTP ${response.status}）`);
    const input = await response.text();
    if (id !== runId || !run.disabled) return;
    worker = new Worker(new URL('./workers/solver.worker.ts', import.meta.url), { type: 'module' });
    let searchStarted = false;
    worker.onmessage = ({ data }: MessageEvent<SolverMessage>) => {
      if (!worker || data.runId !== runId || data.documentRevision !== 1) return;
      if (data.type === 'live') return;
      if (data.type === 'phase') {
        setState('Running');
        if (!searchStarted) {
          searchStarted = true;
          clearTimeout(watchdog);
          // Native deadlines are cooperative; allow a final search iteration and export on slower CPUs.
          watchdog = setTimeout(() => finish('Stopped: solve watchdog'), 22_000);
        }
      }
      if (data.type === 'candidate') {
        candidates.push(data);
        count.value = String(candidates.length);
        messages.textContent += `候选方案 ${data.sequence}　${data.solution.layout.placed_items.length} 件，用料长度 ${data.solution.strip_width}，用时 ${data.elapsedMs.toFixed(0)} ms\n`;
      } else {
        const labels = {
          'ready':'求解器就绪', 'phase':data.type==='phase' && data.phase==='Compression'?'压缩阶段':'探索阶段',
          'solver-log':'原始日志', 'run-input':'求解器输入', 'configuration':'运行配置', 'finished':'排样完成', 'error':'排样错误',
        };
        messages.textContent += `${labels[data.type]}　${JSON.stringify(data)}\n`;
      }
      if (data.type === 'finished') finish('Complete');
      if (data.type === 'error') finish(`Error: ${data.message}`);
    };
    worker.onerror = (event) => finish(`Error: ${event.message}`);
    worker.postMessage({ type: 'bridge', runId: id, documentRevision: 1, input, seed: '42', seconds: 10 });
  } catch (error) {
    if (id === runId) finish(`Error: ${String(error)}`);
  }
};
