import {DEFAULT_SETTINGS,newPartId,type Part} from '../model';
import {geometryTask} from '../workers/geometryTask';

async function validate(parts:Part[]) {
  if(!parts.length)return parts;
  const reply=await geometryTask({type:'normalize',runId:0,documentRevision:0,document:{name:'我的零件',settings:DEFAULT_SETTINGS,parts}});
  if(reply.type!=='normalized')throw Error('无法校验已保存的零件。');
  return reply.document.parts;
}
function open():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    let blocked=false;
    const request=indexedDB.open('sparrow-shapes',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('shapes',{keyPath:'id'});
    request.onerror=()=>reject(Error('无法使用零件存储空间。请下载项目以保留副本。'));
    request.onblocked=()=>{blocked=true;reject(Error('请先关闭其他 sparrow 标签页，再打开零件库。'));};
    request.onsuccess=()=>{const db=request.result;if(blocked){db.close();return;}db.onversionchange=()=>db.close();resolve(db);};
  });
}
async function transaction<T>(mode:IDBTransactionMode,action:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  const db=await open();
  try{return await new Promise<T>((resolve,reject)=>{
    const tx=db.transaction('shapes',mode),request=action(tx.objectStore('shapes'));
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=()=>reject(Error(tx.error?.name==='QuotaExceededError'?'零件存储空间已满。请先下载项目，再删除不再使用的已存零件。':'无法访问已保存的零件。当前项目未更改。'));
    tx.onerror=()=>{};
  });}finally{db.close();}
}
export async function readShapes():Promise<Part[]> {
  return validate(await transaction('readonly',store=>store.getAll()));
}
export async function saveShapes(parts:Part[]):Promise<Part[]> {
  if(!navigator.locks)throw Error('保存零件需要支持 Web Locks 的浏览器。请先下载项目以保留副本。');
  return navigator.locks.request('sparrow-shapes-write',()=>appendShapes(parts));
}
async function appendShapes(parts:Part[]):Promise<Part[]> {
  if(!parts.length)return [];
  const fresh=parts.map(p=>({...p,id:newPartId(),quantity:1,preparationPosition:[0,0] as [number,number]}));
  await validate(fresh);
  // Keep the personal library within the same geometry limits as a project.
  await validate([...(await readShapes()),...fresh]);
  await transaction('readwrite',store=>{const requests=fresh.map(p=>store.add(p));return requests[requests.length-1];});
  return fresh;
}
export async function removeShape(id:string) {
  if(!navigator.locks)throw Error('删除已保存的零件需要支持 Web Locks 的浏览器。');
  await navigator.locks.request('sparrow-shapes-write',()=>transaction('readwrite',store=>store.delete(id)));
}
