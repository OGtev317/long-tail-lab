import {readFile} from 'node:fs/promises';
import {isDeepStrictEqual} from 'node:util';
import {replay} from './claim-check.mjs';

try {
  const {inputs,result} = JSON.parse(await readFile(process.argv[2],'utf8'));
  const calculated = replay(inputs);
  if (!isDeepStrictEqual(calculated,result)) throw Error('Saved result differs from the recomputed result.');
  console.log('Result reproduced from saved inputs.');
  console.log(JSON.stringify(calculated,null,2));
} catch (error) {
  console.error(error.message);
  process.exitCode=1;
}
