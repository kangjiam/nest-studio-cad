import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
const base=fileURLToPath(new URL('../',import.meta.url));
const {buildSync}=createRequire(resolve(base,'web/package.json'))('esbuild');
const packed=buildSync({
  write:false,
  absWorkingDir:base,entryPoints:['native/solver-source.mjs'],outfile:process.argv[2]||'native/shared.js',
  bundle:true,format:'iife',target:'es2020',platform:'browser',legalComments:'inline',
  minifyWhitespace:true,charset:'utf8',logLevel:'warning'
});
// esbuild records the CommonJS module label relative to the build root.
// Keep that label stable when the package manager hoists dependencies.
const code=packed.outputFiles[0].text.replace(/"(?:\.\.\/)+node_modules\/polygon-clipping\//g,'"web/node_modules/polygon-clipping/');
writeFileSync(process.argv[2]||resolve(base,'native/shared.js'),code,'utf8');
