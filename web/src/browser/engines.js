
import runtimeJS from '../../../engines/packingsolver/packingsolver.js?url';
import runtimeWasm from '../../../engines/packingsolver/packingsolver.wasm?url';
import sessionCode from '../loading/compare/ps-bridge.js?raw';
import {instance,convert} from './packing-job.js';
import {genetic} from './genetic.js';
import svg from './svg-core.js';
import deep from './deep-core.js';
import {bottomLeft} from './bottom-left.js';
import {loadLibnest} from './libnest.js';

function preparePacking(){
  if(!self.crossOriginIsolated || typeof SharedArrayBuffer==='undefined')
    throw Error('当前浏览器没有启用共享内存，请用新版浏览器直接打开本站并刷新。');
  const runtime={js:new URL(runtimeJS,location.href).href,wasm:new URL(runtimeWasm,location.href).href};
  const asset=URL.createObjectURL(new Blob(['const runtime=',JSON.stringify(runtime),';\n',sessionCode],{type:'text/javascript'}));
  return new Promise((ready,failed)=>{
    const worker=new Worker(asset,{name:'packing-irregular'});
    let resolve,reject=failed,send,parts;
    let previous='';
    const end=e=>{clearTimeout(timer);worker.terminate();URL.revokeObjectURL(asset);e?reject(e):resolve();};
    let timer=setTimeout(()=>end(Error('加载排样引擎超时，请检查网络后重试。')),89000);
    worker.onerror=e=>{e.preventDefault();end(Error('未能载入排样引擎，请刷新页面后重试。'));};
    worker.onmessage=({data})=>{
      try{
        if(data.kind==='error')throw Error(data.reason);
        if(data.kind==='ready'){
          clearTimeout(timer);
          ready((job,onResult)=>new Promise((ok,fail)=>{
            resolve=ok;reject=fail;send=onResult;parts=job.parts;
            timer=setTimeout(()=>end(previous?null:Error('未能及时生成完整方案，请尝试延长计算时限。')),job.settings.timeLimitSeconds*1000+10000);
            worker.postMessage({mode:'irregular',instance:instance(job),
              seconds:Math.max(1,job.settings.timeLimitSeconds-(job.comparison?0:.6))});
          }));
        }
        if(data.kind==='candidate'){
          const value=convert(parts,typeof data.csv==='string'?JSON.parse(data.csv):data.csv);
          if(value){
            const key=JSON.stringify(value);
            if(key!==previous){previous=key;send(value);}
          }
        }
        if(data.kind==='done')end();
      }catch(e){end(e);}
    };
  });
}

export async function prepareSheet(engine){
  switch(engine){
    case 'svgnest':return (job,send)=>genetic(job,send,svg);
    case 'deepnest-next':return (job,send)=>genetic(job,send,deep);
    case 'packingsolver':return preparePacking();
    case 'irregular':return (job,send)=>bottomLeft(job,send,svg.ClipperLib);
    case 'libnest2d':return loadLibnest();
    default:throw Error('未知排样算法。');
  }
}
