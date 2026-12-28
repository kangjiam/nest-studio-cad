import {afterEach,expect,it,vi} from 'vitest';
import {liveVerifier} from '../src/comparison/live';
import {eligible,visibleLayout,type Row} from '../src/comparison/model';
import {example,type Result,type Validation} from '../src/model';

const check=(status:Validation['status']):Validation=>({status,errors:status==='failed'?['overlap']:[],
  overlapAreaMm2:0,minClearanceMm:0,maxBoundaryViolationMm:0});
const candidate=(usedLengthMm:number):Result=>({usedLengthMm,elapsedSeconds:1,documentRevision:1,
  solverRevision:'test',seed:'42',placements:[],validation:check('pending')});

function stream() {
  vi.useFakeTimers();
  const sent:number[]=[],displayed:number[]=[];
  const worker={terminate:vi.fn(),postMessage:({result}:{result?:Result})=>{if(result)sent.push(result.usedLengthMm);},
    onmessage:({data}:{data:Validation})=>{void data;}};
  const verifier=liveVerifier(example(),result=>displayed.push(result.usedLengthMm),()=>worker as unknown as Worker);
  return {...verifier,sent,displayed,worker,respond:(status:Validation['status'])=>worker.onmessage({data:check(status)})};
}
afterEach(()=>vi.useRealTimers());

it('checks one result at a time, coalesces improvements and filters worse lengths',async()=>{
  const s=stream();
  s.offer(candidate(60));s.offer(candidate(56));s.offer(candidate(45));s.offer(candidate(49));
  expect(s.sent).toEqual([60]);
  expect(s.displayed).toEqual([]);
  s.respond('passed');
  expect(s.displayed).toEqual([60]);
  vi.advanceTimersByTime(155);
  expect(s.sent).toEqual([60,45]);
  s.respond('passed');
  s.offer(candidate(51));
  await s.finish();
  expect(s.sent).toEqual([60,45]);
  expect(s.displayed).toEqual([60,45]);
  expect(s.worker.terminate).toHaveBeenCalledOnce();
});

it('checks the final shorter candidates even after the search clock stops and falls back on rejection',async()=>{
  const s=stream();
  s.offer(candidate(55));s.offer(candidate(46));s.offer(candidate(41));
  s.respond('passed');
  const done=s.finish();
  expect(s.sent).toEqual([55,41]);
  s.respond('failed');
  expect(s.displayed).toEqual([55]);
  expect(s.sent).toEqual([55,41,46]);
  s.respond('passed');
  await done;
  expect(s.displayed).toEqual([55,46]);
});

it('stops independent verifiers without accepting late responses or losing checked results',async()=>{
  const s=stream(),other=stream();
  s.offer(candidate(47));s.respond('passed');s.offer(candidate(35));
  other.offer(candidate(65));
  const end=s.finish();
  s.cancel();s.respond('passed');s.offer(candidate(32));
  other.respond('passed');await other.finish();await end;
  expect(s.displayed).toEqual([47]);
  expect(other.displayed).toEqual([65]);
  expect(s.worker.terminate).toHaveBeenCalledOnce();
});

it('shows checked previews immediately but only ranks them after finishing or stopping',()=>{
  const row:Row={engine:'sparrow',status:'running',elapsed:2,result:candidate(47)};
  expect(visibleLayout(row)).toBe(false);
  row.result!.validation=check('passed');
  expect(visibleLayout(row)).toBe(true);
  expect(eligible(row)).toBe(false);
  expect(eligible({...row,status:'stopped'})).toBe(true);
  expect(eligible({...row,status:'cancelled'})).toBe(false);
});
