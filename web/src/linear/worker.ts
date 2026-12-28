import {solveLinear,type LinearInput} from './solver';
self.onmessage = (event:MessageEvent<LinearInput>) => {
  try { self.postMessage({plan:solveLinear(event.data)}); }
  catch { self.postMessage({error:'计算未完成，请检查原料与零件参数或分批下料。'}); }
};
