// Started only when exporting to DWG. A worker owns exactly one drawing.
// The runtime uses onmessage during startup to distinguish threaded workers.
self.addEventListener('message',async({data:{input,code,sheet}})=>{
  try{
    const {dotnet}=await import('./_framework/dotnet.js');
    const runtime=await dotnet.withDiagnosticTracing(false).create();
    const lib=await runtime.getAssemblyExports(runtime.getConfig().mainAssemblyName);
    const bytes=lib.ReportDwg.Export(code,sheet,new Uint8Array(input));
    const copy=new Uint8Array(bytes).buffer;
    self.postMessage({output:copy},[copy]);
  }catch(e){
    self.postMessage({error:String(e?.message||e).slice(0,320)});
  }finally{self.close();}
},{once:true});
