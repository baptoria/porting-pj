import {test,expect} from '@playwright/test';

// Capability probe. Use two handles to one synthetic OPFS file in an isolated context.
// A safe in-place mirror would need to preserve the second writer's bytes.
test('observe a same-file edit between final hash check and overwrite or unlink',async({page},info)=>{
  test.skip(process.env.ED4_R1_SAFETY_GATE !== '1', 'Opt-in reproduction of the documented external-writer race.');
  await page.route('**/__r1_probe', route => route.fulfill({contentType:'text/html',body:'<!doctype html><title>R1 file test</title>'}));
  await page.goto('/__r1_probe');
  const observations=await page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory();
    const dir=await root.getDirectoryHandle(crypto.randomUUID(),{create:true});
    const file=await dir.getFileHandle('ED4_S99_.DAT',{create:true});
    const other=await dir.getFileHandle(file.name);
    async function write(handle:FileSystemFileHandle,value:string){
      const out=await handle.createWritable();
      await out.write(value);await out.close();
    }
    async function hash(){
      const data=await (await file.getFile()).arrayBuffer();
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),
        b=>b.toString(16).padStart(2,'0')).join('');
    }
    const demo=async(mode:'overwrite'|'delete')=>{
      await write(file,'previously managed synthetic save');
      const baseline=await hash(),rechecked=await hash(),sameEntry=await file.isSameEntry(other);
      // The independent writer commits after our last check and before the mutation.
      await write(other,'new synthetic save from file manager');
      const edited=await hash();
      if(mode==='delete') await dir.removeEntry(file.name);
      else{
        const out=await file.createWritable({mode:'exclusive'} as FileSystemCreateWritableOptions);
        await out.write('synthetic browser checkpoint');await out.close();
      }
      let after:string|null=null;
      try{after=await hash();}catch(e){if((e as DOMException).name!=='NotFoundError')throw e;}
      return {mode,baseline,rechecked,sameEntry,edited,after,externalEditPreserved:edited===after};
    };
    const overwrite=await demo('overwrite'),remove=await demo('delete');
    // Check whether the same browser allows deleting the entry while holding its exclusive writer.
    const again=await dir.getFileHandle(file.name,{create:true});
    const lock=await again.createWritable({mode:'exclusive'} as FileSystemCreateWritableOptions);
    let deleteWithOpenWriter='allowed';
    try{await dir.removeEntry(again.name);}catch(e){deleteWithOpenWriter=(e as DOMException).name;}
    finally{await lock.abort();}
    return {overwrite,remove,deleteWithOpenWriter};
  });
  await info.attach('comparison',{body:JSON.stringify(observations,null,2),contentType:'application/json'});
  for(const row of [observations.overwrite,observations.remove]){
    expect(row.sameEntry).toBe(true);expect(row.rechecked).toBe(row.baseline);
    expect(row.edited).not.toBe(row.baseline);
  }
  console.log('External update safety observations:',JSON.stringify(observations));
  // This probe deliberately uses the old check-before-lock sequence to document its limits.
  expect(observations.overwrite.externalEditPreserved).toBe(false);
  expect(observations.remove.externalEditPreserved).toBe(false);
});
