// Executed as a classic worker. The Emscripten launcher starts its own
// named pthreads with this same URL, so keep the launcher URL alive until
// the outer contest worker is terminated. 'runtime' comes from Vite assets.
importScripts(runtime.js);
if(self.name!=='em-pthread'){
  let session,timer,engine;
  function fail(e){
    if(timer)clearInterval(timer);
    postMessage({kind:'error',reason:String(e?.message??e)});
  }
  function poll(){
    try{
      const state=JSON.parse(session.poll());
      for(const item of [...state.solutions,...(state.done?[state.result]:[])]){
        if(item?.error)throw Error(item.error);
        if(item?.certificate)postMessage({kind:'candidate',csv:item.certificate});
      }
      if(state.done){
        clearInterval(timer);session.delete();session=undefined;
        postMessage({kind:'done'});
      }
    }catch(e){fail(e);}
  }
  self.onmessage=({data})=>{
    try{
      session=new engine.Session();
      const err=session.start(data.mode,JSON.stringify(data.instance),JSON.stringify({
        optimization_mode:'anytime',verbosity_level:0,time_limit:data.seconds,
      }));
      if(err)throw Error(err);
      timer=setInterval(poll,32);
    }catch(e){fail(e);}
  };
  PackingSolver({locateFile:file=>file.endsWith('.wasm')?runtime.wasm:runtime.js})
    .then(module=>{engine=module;postMessage({kind:'ready'});}).catch(fail);
}
