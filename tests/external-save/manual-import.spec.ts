import {test,expect} from '@playwright/test';
import {setup,register} from './fixture';
test('manual DAT import preserves its spelling and approved recovery updates the mirror',async({page})=>{
  await setup(page);await register(page);
  const read=()=>page.evaluate(async()=>{
    const web=await (await (window as any).showDirectoryPicker()).getDirectoryHandle('WEB_SAVE');
    for await(const dir of web.values())if(dir.kind==='directory'){
      try{return (await (await dir.getFileHandle('Ed4_S001.dat')).getFile()).text();}
      catch(e){if((e as DOMException).name!=='NotFoundError')throw e;return null;}
    }
  });
  async function merge(text:string){
    await page.locator('#settings-toggle').click();await page.locator('#pc-save-import').click();
    await page.locator('#pc-save-files').setInputFiles({name:'Ed4_S001.dat',mimeType:'application/octet-stream',buffer:Buffer.from(text)});
    await page.locator('#pc-save-apply').click();await expect(page.locator('#pc-save-dialog')).not.toBeVisible();
    await expect.poll(read).toBe(text);
  }
  await merge('first');await merge('second');
  await page.locator('#settings-toggle').click();await page.locator('#recovery-open').click();
  await page.locator('#recovery-apply').click();await expect.poll(read).toBe('first');
});
