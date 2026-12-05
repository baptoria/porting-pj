import {writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
let commit='unknown',dirty=true;
try{commit=execFileSync('git',['rev-parse','--short=12','HEAD'],{encoding:'utf8'}).trim();dirty=!!execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim();}catch{}
const builtAt=new Date().toISOString();
const build={id:`${process.env.ED4_DEVELOPER_BUILD === '1' ? 'ed4-immediate-save-hotfix-dev' : 'ed4-immediate-save-hotfix-public'}-${builtAt.replace(/\D/g,'')}-${randomUUID().slice(0,8)}`,commit,dirty,builtAt,revision:'immediate-save-hotfix',audience:process.env.ED4_DEVELOPER_BUILD === '1'?'developer':'public'};
await writeFile('src/build-info.json',JSON.stringify(build,null,2)+'\n');
console.log('Launcher build:',build.id);
