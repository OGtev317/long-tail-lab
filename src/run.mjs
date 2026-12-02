import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {snapshot,provider} from './market.mjs';
import {sampleMint,sampleTime,sampleRead} from './sample.mjs';
import {render} from './report.mjs';

async function run() {
  const [action,mint,...rest]=process.argv.slice(2);
  if (!['demo','live'].includes(action) || rest.length || (action==='demo' && mint) || (action==='live' && !mint))
    throw Error('Use npm run demo or npm run live -- <Solana mint>.');
  const sample=action==='demo';
  const report=await snapshot({mint:sample?sampleMint:mint,now:sample?sampleTime:Date.now(),
    read:sample?sampleRead:provider(process.env.COINGECKO_API_KEY),mode:sample?'synthetic':'live'});
  const base=resolve('out');
  await mkdir(base,{recursive:true});
  const dir=await mkdtemp(join(base,action+'-'));
  await writeFile(join(dir,'evidence.json'),JSON.stringify(report,null,2)+'\n');
  await writeFile(join(dir,'index.html'),render(report));
  console.log((sample?'Synthetic example':'Live snapshot')+' saved to '+join(dir,'index.html'));
}

run().catch(error=>{console.error(error.message);process.exitCode=1;});
