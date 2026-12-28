import type {Document,Project,Result} from '../model';
import {normalizeDocument} from '../geometry/normalize';
import {validate} from '../geometry/validate';
import {documentPlacements,placementKey,samePlacement,withDocumentPlacements} from '../geometry/placements';
import type {ImportReview} from './sparrow';

export function importProject(text:string):ImportReview {
  const data=JSON.parse(text) as Project;
  if(!data||data.schemaVersion!==1)throw Error('当前仅支持版本 1 的项目文件。');
  if(!Number.isSafeInteger(data.revision)||data.revision<0)throw Error('项目修订号无效。');
  const document=normalizeDocument({name:data.name,parts:data.parts,settings:data.settings,placements:data.placements},true);
  const warnings:string[]=[];let result:Result|undefined;
  if(data.result!==undefined) {
    try {
      if(!document.parts.length)throw Error('空项目不能包含排样方案。');
      const saved=data.result;
      if(!saved||saved.documentRevision!==data.revision||typeof saved.solverRevision!=='string'||!/^[a-f0-9]{40}(?:\+[a-z0-9.-]{1,64})?$/i.test(saved.solverRevision)||typeof saved.seed!=='string'||!/^\d{1,20}$/.test(saved.seed)||BigInt(saved.seed)>2n**64n-1n||!Number.isFinite(saved.elapsedSeconds)||saved.elapsedSeconds<0)throw Error('排样结果的来源信息无效或与项目不符。');
      // A stored badge has no authority. Check the placements against this file's
      // normalized geometry and the current numeric policy in the worker.
      const candidate:Result={documentRevision:saved.documentRevision,solverRevision:saved.solverRevision,seed:saved.seed,elapsedSeconds:saved.elapsedSeconds,usedLengthMm:saved.usedLengthMm,placements:saved.placements,validation:saved.validation};
      const validation=validate(document,candidate);
      if(validation.status!=='passed')throw Error(validation.errors.join(' '));
      if(data.placements!==undefined) {
        const draft=documentPlacements(document),checked=new Map(candidate.placements.map(placement=>[placementKey(placement),placement]));
        if(draft.length!==checked.size||draft.some(placement=>!samePlacement(placement,checked.get(placementKey(placement))))) throw Error('保存的排样结果与项目中记录的副本位置不一致。');
      }
      result={...candidate,validation};warnings.push('已重新校验保存的排样结果，校验通过。');
    }catch(error){warnings.push(`已忽略保存的排样结果。${error instanceof Error?error.message:String(error)} 零件和设置仍可载入。`);}
  }
  return {document:withDocumentPlacements(document,result?.placements),result,warnings,replace:true};
}

export function exportProject(document:Document,revision:number,result?:Result):string {
  const doc=normalizeDocument({name:document.name,parts:document.parts,settings:document.settings,placements:document.placements},true);
  if(!Number.isSafeInteger(revision)||revision<0)throw Error('项目修订号无效。');
  if(result&&result.documentRevision!==revision)throw Error('排样结果属于旧版本的项目。');
  if(result) {
    if(!doc.parts.length)throw Error('空项目不能包含排样方案。');
    if(result.validation.source!=='solver')result={...result,validation:validate(doc,result)};
    if(result.validation.status!=='passed')throw Error(`保存的排样方案未通过校验。${result.validation.errors.join(' ')}`);
  }
  const text=JSON.stringify({...doc,schemaVersion:1,revision,...(result?{result}: {})} satisfies Project,null,2);
  if(new Blob([text]).size>10*1024*1024)throw Error('项目超过 10 MiB 的文件大小限制。请简化轮廓或精简附加信息后再保存。');
  if(result?.validation.source!=='solver'){
    const checked=importProject(text);
    if(result&&!checked.result)throw Error(checked.warnings.join(' '));
  }
  return text;
}
