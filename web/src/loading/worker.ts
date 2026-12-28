import {solveLoad,type LoadInput,type LoadPlan} from './solver';
import {rearrange,rearrangeBox} from './repack';
import {diagnose,probe} from './diagnosis';

type Request={action:'run';input:LoadInput}|
  {action:'repack';input:LoadInput;plan?:LoadPlan}|
  {action:'local';input:LoadInput;plan:LoadPlan;box:number}|
  {action:'diagnose';input:LoadInput;plan:LoadPlan;id:number};

self.onmessage=({data}:MessageEvent<Request>)=>{
  try {
    if(data.action==='diagnose'){
      const {input,plan,id}=data;
      const {shapes,feasible}=diagnose(input,plan,id);
      self.postMessage({test:probe(input,plan,id,shapes,feasible,20000,performance.now()+1500)});
    }else if(data.action==='local'){
      self.postMessage(rearrangeBox(data.input,data.plan,data.box,progress=>self.postMessage({progress})));
    }else if(data.action==='repack'){
      self.postMessage(rearrange(data.input,data.plan,progress=>self.postMessage({progress})));
    }else self.postMessage({plan:solveLoad(data.input)});
  }catch{
    self.postMessage({error:data.action==='diagnose'?'无法完成位置检查，请核对货物参数。':
      '本次装载计算失败，请检查参数或分批装载。'});
  }
};
