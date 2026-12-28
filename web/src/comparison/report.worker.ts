import type {Batch,Row} from './model';
import {comparisonArchive} from './report';

self.onmessage=({data}:MessageEvent<{batch:Batch;rows:Row[]}>)=>{
  try {
    const archive=comparisonArchive(data.batch,data.rows);
    self.postMessage({archive},{transfer:[archive.buffer]});
  } catch(error) {
    self.postMessage({error:error instanceof Error?error.message:String(error)});
  } finally { self.close(); }
};
