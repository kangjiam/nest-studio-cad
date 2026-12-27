// A clean browser loads the directory that will be published, with no API server.
// Use the repository prefix and no custom isolation headers, as on Pages.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream,statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {once} from 'node:events';

const dist=fileURLToPath(new URL('../dist/',import.meta.url));
const prefix='/nest-studio-cad/';
const types={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm',
  '.html':'text/html;charset=utf-8','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'};
const server=createServer((req,res)=>{
  let file;
  try{
    const route=new URL(req.url,'http://localhost').pathname;
    assert.equal(req.method,'GET');
    assert(route.startsWith(prefix));
    file=path.resolve(dist,route.slice(prefix.length)||'index.html');
    assert(file.startsWith(dist)&&statSync(file).isFile());
  }catch{
    res.writeHead(404);res.end();return;
  }
  res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});
  createReadStream(file).pipe(res);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port+prefix;
const browser=await chromium.launch({headless:true,channel:'chrome'});
const page=await browser.newPage({locale:'zh-CN',viewport:{width:1550,height:950}});
const errors=[];
page.setDefaultTimeout(45000);
page.on('pageerror',e=>errors.push(e.message));
page.on('response',r=>{if(r.status()>=400)errors.push('HTTP '+r.status()+' '+new URL(r.url()).pathname);});
page.on('request',r=>{
  if(r.method()!=='GET'||r.url().includes('/api/')||(/^https?:/.test(r.url())&&!r.url().startsWith(base))){
    errors.push('Unexpected network request '+r.method()+' '+new URL(r.url()).pathname);
  }
});
const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
const part=(letter,name,outer,quantity,degrees)=>({
  id:letter.repeat(32),name,outer,quantity,source:{format:'drawn'},holes:[],approximationToleranceMm:0,
  rotations:{kind:'discrete',degrees},preparationPosition:[0,0],
});
const sample={name:'验证样件',schemaVersion:1,revision:1,
  parts:[part('a','弯板',[[0,0],[60,0],[60,25],[25,25],[25,70],[0,70]],2,[0,180]),
         part('b','三角板',[[0,0],[50,0],[25,40]],3,[90])],
  settings:{materialWidthMm:120,clearanceMm:3,timeLimitSeconds:10}};
try{
  await page.goto(base);
  await page.waitForFunction(()=>document.querySelectorAll('.part-row').length===50);
  assert(await page.evaluate(()=>crossOriginIsolated&&typeof SharedArrayBuffer==='function'));
  await page.locator('#mode-1d').click();
  await btn('开始下料',page.locator('main.linear')).click();
  await page.locator('main.linear .linear-bar').first().waitFor();
  assert.equal(await page.locator('main.linear .linear-bar').count(),5);
  console.log('1D cutting example passed');
  await page.locator('#mode-3d').click();
  const load=page.locator('main.loading');
  await load.locator('[data-load=placed]').filter({hasText:'55 / 55'}).first().waitFor();
  await btn('一键对比',load).click();
  const three=page.locator('dialog.lc3');
  await btn('重新对比',three).waitFor();
  assert.equal(await three.locator('.cmp-row .lc3-metrics strong').first().isVisible(),true);
  assert.equal(await three.locator('.cmp-row').count(),6);
  assert.equal(await three.getByRole('button',{name:/^采用 /,disabled:false}).count(),6);
  await btn('关闭',three).click();
  console.log('3D loading and all six engines passed');
  await page.locator('#mode-2d').click();
  await page.locator('input[type=file][accept*=".sparrow-project.json"]').setInputFiles({
    name:'test.sparrow-project.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(sample))
  });
  await btn('预览导入').click();
  await btn('打开项目').click();
  const guard=page.getByRole('dialog',{name:'切换项目前要保存副本吗？',exact:true});
  await page.waitForFunction(()=>document.querySelectorAll('.part-row').length===2||
    Array.from(document.querySelectorAll('dialog[open]')).some(n=>n.innerText.includes('放弃更改并切换')));
  if(await guard.isVisible())await btn('放弃更改并切换',guard).click();
  await page.waitForFunction(()=>document.querySelectorAll('.part-row').length===2);
  await btn('一键对比').click();
  const two=page.locator('dialog.comparison:not(.lc3)');
  await btn('关闭',two).waitFor();
  const rows=await two.locator('.cmp-row').evaluateAll(all=>all.map(row=>({
    name:row.dataset.engine,state:row.dataset.state,parts:row.querySelectorAll('.cmp-image svg path').length,
  })));
  assert.equal(rows.length,6);
  assert(rows.every(r=>r.parts===5),JSON.stringify(rows));
  assert.equal(await two.getByRole('button',{name:/^应用 /,disabled:false}).count(),6);
  console.log('2D comparison and geometry checks passed',rows);
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();
  server.closeAllConnections();server.close();
}
