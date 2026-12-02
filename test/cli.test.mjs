import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

test('clean checkout entry point writes independent snapshots and never fakes a live result',t=>{
  const dir=mkdtempSync(join(tmpdir(),'longtail-entry-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const script=fileURLToPath(new URL('../src/run.mjs',import.meta.url));
  const run=(...args)=>spawnSync(process.execPath,[script,...args],{cwd:dir,encoding:'utf8',env:{}});
  for(let i=0;i<2;i++) assert.equal(run('demo').status,0);
  const snapshots=readdirSync(join(dir,'out'));
  assert.equal(snapshots.length,2);
  for(const name of snapshots){
    const location=join(dir,'out',name);
    assert.match(readFileSync(join(location,'index.html'),'utf8'),/27.00 percentage points apart/);
    assert.equal(JSON.parse(readFileSync(join(location,'evidence.json'))).mode,'synthetic');
  }
  const denied=run('live','So11111111111111111111111111111111111111112');
  assert.equal(denied.status,1);
  assert.match(denied.stderr,/needs COINGECKO_API_KEY/);
  assert.equal(readdirSync(join(dir,'out')).length,2);
});
