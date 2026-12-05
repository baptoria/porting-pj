import {expect,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {resolve,join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,readdir} from 'node:fs/promises';

const invoke=promisify(execFile);
export async function allowTrialPermission(title:string){
  return (await invoke('powershell.exe',['-NoProfile','-File',resolve('tests/exit-mode/grant-trial-folder.ps1'),title],{windowsHide:true,timeout:8000})).stdout.trim();
}
export const trialTitle=()=> 'ED4-NATIVE-'+randomUUID();
export async function prepareNative(page:Page,dir:string){
  const title=trialTitle();
  await page.evaluate(title=>{
    document.title=title;
    const drag=(e:DragEvent)=>e.preventDefault();
    document.addEventListener('dragover',drag);
    document.addEventListener('drop',async e=>{
      e.preventDefault();
      (window as any).fixtureHandle=await (e.dataTransfer!.items[0] as any).getAsFileSystemHandle();
      document.removeEventListener('dragover',drag);
    },{once:true});
  },title);
  const cdp=await page.context().newCDPSession(page);
  for(const type of ['dragEnter','dragOver','drop'] as const)
    await cdp.send('Input.dispatchDragEvent',{type,x:15,y:15,data:{items:[],files:[dir],dragOperationsMask:1}});
  await page.waitForFunction(()=>(window as any).fixtureHandle,null,{timeout:6000});
  await page.evaluate(()=>{(window as any).showDirectoryPicker=async()=>(window as any).fixtureHandle;});
  await page.locator('#settings-toggle').click();
  await page.locator('#manager-folder summary').click();
  await page.locator('#link-game-folder').click();
  await new Promise(r=>setTimeout(r,900));
  await expect.poll(async()=>{
    if(await page.evaluate(async()=>(window as any).fixtureHandle.queryPermission({mode:'readwrite'}))==='granted')return true;
    await allowTrialPermission(title);return false;
  },{timeout:10000}).toBe(true);
  await expect(page.locator('#external-state')).toContainText('백업 완료');
  await page.locator('#manager-close').click();
}
export async function readWindowsMirror(root:string){
  const web=join(root,'WEB_SAVE');
  const profiles=(await readdir(web,{withFileTypes:true})).filter(d=>d.isDirectory());
  expect(profiles.length).toBe(1);
  const folder=join(web,profiles[0].name),files:Record<string,string>={};
  for(const d of await readdir(folder,{withFileTypes:true}))if(d.isFile()&&/\.(DAT|SAV|CFG)$/i.test(d.name))
    files[d.name.toUpperCase()]=await readFile(join(folder,d.name),'utf8');
  return files;
}
