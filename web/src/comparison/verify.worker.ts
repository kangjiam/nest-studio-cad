import {validate} from '../geometry/validate';
import type {Document,Result} from '../model';

let doc:Document;
self.onmessage=({data}:MessageEvent<{doc:Document}|{result:Result}>)=>{
  if('doc' in data){doc=data.doc;return;}
  // Use the original outlines, including the identical edge allowance for Sparrow.
  self.postMessage(validate(doc,data.result,undefined,doc.settings.clearanceMm));
};

