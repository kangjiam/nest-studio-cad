import type {DxfWriter} from '@tarikjabiri/dxf';

// DXF and DWG share the same AutoCAD database version identifiers.
export const cadVersions=[
  {year:'2018',label:'AutoCAD 2018',code:'AC1032'},
  {year:'2013',label:'AutoCAD 2013',code:'AC1027'},
  {year:'2010',label:'AutoCAD 2010',code:'AC1024'},
  {year:'2007',label:'AutoCAD 2007',code:'AC1021'},
  {year:'2004',label:'AutoCAD 2004',code:'AC1018'},
] as const;

export type CadVersion=typeof cadVersions[number]['year'];

export function setDxfVersion(dxf:DxfWriter,year:CadVersion){
  const version=cadVersions.find(v=>v.year===year);
  if(!version)throw new Error('请选择支持的 DXF 版本。');
  dxf.setVariable('$ACADVER',{1:version.code});
  if(year==='2004')dxf.setVariable('$DWGCODEPAGE',{3:'ANSI_936'});
}

// Convert a validated in-memory DXF using a dedicated browser worker.
// Never submit CAD files to a web service or retain a previous drawing.
export async function convertDwg(source:'sheet'|'report',dxf:Blob,year:CadVersion,signal?:AbortSignal){
  signal?.throwIfAborted();
  const version=cadVersions.find(v=>v.year===year);
  if(!version)throw new Error('请选择支持的 DWG 版本。');
  if(dxf.size>64*1024*1024)throw new Error('图纸超过 64 MB，请减少零件数量或导出 DXF。');
  const input=await dxf.arrayBuffer();
  signal?.throwIfAborted();
  const output=await new Promise<ArrayBuffer>((resolve,reject)=>{
    const url=new URL('engines/dwg/export.mjs',document.baseURI);
    const worker=new Worker(url,{type:'module',name:'Nest Studio DWG'});
    const stop=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);worker.terminate();};
    const abort=()=>{stop();reject(new DOMException('已取消','AbortError'));};
    const timer=window.setTimeout(()=>{
      stop();reject(new Error('DWG 导出超时，请检查网络连接或直接导出 DXF。'));
    },180000);
    signal?.addEventListener('abort',abort,{once:true});
    worker.onerror=e=>{
      e.preventDefault();stop();
      reject(new Error('无法加载 DWG 模块，请使用新版浏览器重试或导出 DXF。'));
    };
    worker.onmessage=({data})=>{
      stop();
      if(data.output instanceof ArrayBuffer)resolve(data.output);
      else if(/fetch|import|network|load.*module|wasm/i.test(String(data.error)))
        reject(new Error('DWG 模块加载失败，请检查网络或使用新版浏览器重试。'));
      else reject(new Error('DWG 转换或图层校验失败，请检查图形后重试或导出 DXF。'));
    };
    try{worker.postMessage({input,code:version.code,sheet:source==='sheet'},[input]);}
    catch(e){stop();reject(e);}
  });
  signal?.throwIfAborted();
  const file=new Blob([output],{type:'image/vnd.dwg'});
  if(file.size<512||await file.slice(0,7).text()!==version.code+'\0')
    throw new Error('未能生成 '+version.label+' 格式的图纸，请重试或导出 DXF。');
  return file;
}
