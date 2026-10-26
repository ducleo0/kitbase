import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('../../../../',import.meta.url);
const tokens=await readFile(new URL('packages/ui/tokens/tokens.css',root),'utf8');
const copy=await readFile(new URL('docs/design/copy/vi.md',root),'utf8');
const entries=[...copy.matchAll(/^\| `([^`]+)` \| (.*) \|$/gm)].map(m=>[m[1],m[2]]);
const template=await readFile(new URL('C03-demo.tpl.html',import.meta.url),'utf8');
await writeFile(new URL('../C03-demo.html',import.meta.url),template.replace('/*@@TOKENS@@*/',tokens).replace('/*@@COPY@@*/',JSON.stringify(Object.fromEntries(entries),null,2)));
