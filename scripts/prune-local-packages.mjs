import {fileURLToPath} from 'node:url';
import {pruneLocalPackages} from './lib/local-packages.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
for(const item of await pruneLocalPackages(root)){
 console.log(`Removed old Mokune package: ${item}`);
}
