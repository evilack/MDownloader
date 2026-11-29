import test from 'node:test';import assert from 'node:assert/strict';import{readFile}from'node:fs/promises';
import{BindDownloadLocation}from'../extension/options-download-location.js';import{InitializeLocale}from'../extension/lib/i18n.js';
import{ReadPickedFolder,RequirePickedFolder}from'../extension/lib/picked-download-folder.js';
import{setImmediate as Settle}from'node:timers/promises';
class Node{value='';hidden=false;disabled=false;textContent='';handlers=new Map();addEventListener(type,handler){this.handlers.set(type,handler);}setCustomValidity(v){this.validity=v;}reportValidity(){}async fire(type){return this.handlers.get(type)?.({preventDefault(){}});}}
async function setup(t,beforePick){
 const data={downloadFolder:'',pickedDownloadFolder:''},handles=new Map();let permission='granted',fail=false;
 const directory=(identity='first')=>({name:'Selected videos',identity,queryPermission:async()=>permission,isSameEntry:async other=>other.identity===identity});
 const handle=directory();
 globalThis.chrome={storage:{local:{set:async values=>{if(fail)throw Error('write failed');Object.assign(data,values);}}}};globalThis.window={showDirectoryPicker:async()=>handle};
 globalThis.indexedDB={open(){const request={};request.result={close(){},createObjectStore(){},transaction(){const write=(value,key)=>{handles.set(key,value);const op={result:key};queueMicrotask(()=>tx.oncomplete());return op;};const tx={objectStore:()=>({get(key){const op={result:handles.get(key)};queueMicrotask(()=>tx.oncomplete());return op;},add:write,put:write})};return tx;}};queueMicrotask(()=>request.onsuccess());return request;}};
 t.mock.method(globalThis,'fetch',async url=>new Response(await readFile(url)));await InitializeLocale('en');
 const nodes=new Map();globalThis.document={querySelector:selector=>{if(!nodes.has(selector))nodes.set(selector,new Node());return nodes.get(selector);}};
 t.after(()=>{for(const k of['chrome','window','document','indexedDB'])delete globalThis[k];});
 await BindDownloadLocation('', '',beforePick);const get=id=>nodes.get('#'+id);return{data,handles,handle,get,directory,setPermission:p=>permission=p,setFail:v=>fail=v,async reload(){nodes.clear();await BindDownloadLocation(data.downloadFolder,data.pickedDownloadFolder);}};
}
test('canceling helper setup never opens the picker or changes the saved folder',async t=>{
 const s=await setup(t,()=>false);window.showDirectoryPicker=()=>assert.fail('canceled setup must not open a directory picker');
 s.data.downloadFolder='existing';s.data.pickedDownloadFolder='existing-key';await s.get('pick-download-folder').fire('click');
 assert.equal(s.data.downloadFolder,'existing');assert.equal(s.data.pickedDownloadFolder,'existing-key');assert.equal(s.handles.size,0);assert.equal(s.get('pick-download-folder').disabled,false);
});
test('select then save and reload preserves the selected directory instead of defaulting',async t=>{
 const s=await setup(t);await s.get('pick-download-folder').fire('click');const key=s.data.pickedDownloadFolder;assert.ok(key);assert.equal(s.get('download-folder').value,'');
 await s.get('download-folder-form').fire('submit');assert.equal(s.data.pickedDownloadFolder,key);assert.equal(s.get('picked-download-folder').hidden,false);
 await s.reload();assert.equal(s.get('picked-download-folder').hidden,false);assert.match(s.get('picked-download-folder').textContent,/Selected videos/);await s.get('download-folder-form').fire('submit');assert.equal(s.data.pickedDownloadFolder,key);
});
test('reselecting the configured directory keeps its existing Explorer link key',async t=>{
 const s=await setup(t);await s.get('pick-download-folder').fire('click');const key=s.data.pickedDownloadFolder;assert.ok(key);
 await s.reload();const fresh=s.directory();window.showDirectoryPicker=async()=>fresh;
 await s.get('pick-download-folder').fire('click');
 assert.equal(s.data.pickedDownloadFolder,key);assert.equal(s.handles.size,1);assert.equal(s.handles.get(key),fresh);
});
test('another directory with the same display name gets its own link key',async t=>{
 const s=await setup(t);await s.get('pick-download-folder').fire('click');const key=s.data.pickedDownloadFolder;assert.ok(key);
 const other=s.directory('second');window.showDirectoryPicker=async()=>other;
 await s.get('pick-download-folder').fire('click');
 assert.notEqual(s.data.pickedDownloadFolder,key);assert.equal(s.handles.get(key),s.handle);assert.equal(s.handles.get(s.data.pickedDownloadFolder),other);
});
test('explicit default reset and nonempty relative path each switch location atomically',async t=>{
 const s=await setup(t);await s.get('pick-download-folder').fire('click');assert.equal(s.get('use-default-download-folder').hidden,false);
 await s.get('use-default-download-folder').fire('click');assert.deepEqual(s.data,{downloadFolder:'',pickedDownloadFolder:''});assert.equal(s.get('picked-download-folder').hidden,true);
 await s.get('pick-download-folder').fire('click');s.get('download-folder').value='Videos/New';await s.get('download-folder-form').fire('submit');assert.deepEqual(s.data,{downloadFolder:'Videos/New',pickedDownloadFolder:''});
});
test('revoked access or a failed settings write never silently clears the selected directory',async t=>{
 const s=await setup(t);await s.get('pick-download-folder').fire('click');const key=s.data.pickedDownloadFolder;s.setPermission('prompt');await s.get('download-folder-form').fire('submit');assert.equal(s.data.pickedDownloadFolder,key);assert.match(s.get('download-folder-status').textContent,/access/i);
 s.setPermission('granted');s.setFail(true);await s.get('use-default-download-folder').fire('click');assert.equal(s.data.pickedDownloadFolder,key);assert.equal(s.get('picked-download-folder').hidden,false);assert.equal(s.get('save-download-folder').disabled,false);
});
test('canceling a later picker preserves the existing selection and re-enables controls',async t=>{
 const s=await setup(t);await s.get('pick-download-folder').fire('click');const key=s.data.pickedDownloadFolder;globalThis.window.showDirectoryPicker=async()=>{throw new DOMException('Canceled','AbortError');};
 await s.get('pick-download-folder').fire('click');assert.equal(s.data.pickedDownloadFolder,key);assert.equal(s.get('picked-download-folder').hidden,false);assert.equal(s.get('save-download-folder').disabled,false);
});
test('a missing restored handle requires access and stays selected until explicitly reset',async t=>{
 const s=await setup(t);await s.get('pick-download-folder').fire('click');const key=s.data.pickedDownloadFolder;s.handles.delete(key);await s.reload();
 await s.get('download-folder-form').fire('submit');assert.equal(s.data.pickedDownloadFolder,key);assert.match(s.get('download-folder-status').textContent,/access/i);
 await s.get('use-default-download-folder').fire('click');assert.equal(s.data.pickedDownloadFolder,'');assert.equal(s.get('save-download-folder').disabled,false);
});

test('a blocked folder lookup fails promptly and closes a database that opens later', async t=>{
 let request, closed=0;
 globalThis.indexedDB={open(){return request={result:{close(){closed++;}}};}};
 t.after(()=>delete globalThis.indexedDB);
 const reading=ReadPickedFolder('saved-key').catch(error=>error.key);
 request.onblocked?.();
 const result=await Promise.race([reading,Settle('pending')]);
 request.onsuccess();
 assert.equal(result,'opt_folder_read_failed');
 assert.equal(closed,1);
});

test('a folder lookup that receives no browser response times out', async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 globalThis.indexedDB={open:()=>({})};
 t.after(()=>delete globalThis.indexedDB);
 const reading=ReadPickedFolder('saved-key').catch(error=>error.key);
 t.mock.timers.tick(10_000);
 assert.equal(await Promise.race([reading,Settle('pending')]),'opt_folder_read_failed');
});

test('an unresponsive stored directory releases registration and can be reselected without changing the existing record',async t=>{
 const s=await setup(t);
 await s.get('pick-download-folder').fire('click');
 const oldKey=s.data.pickedDownloadFolder;
 const offline=new Promise(()=>{});
 s.handle.queryPermission=()=>offline;
 t.mock.timers.enable({apis:['setTimeout']});
 const registration=RequirePickedFolder(oldKey).catch(error=>error.key), opening=s.reload();
 await Settle();
 t.mock.timers.tick(10_000);
 assert.equal(await Promise.race([registration,Settle('pending')]),'folder_handle_unavailable');
 await opening;
 assert.match(s.get('download-folder-status').textContent,/choose the folder again/i);
 assert.equal(s.get('restore-folder-access').hidden,true);
 assert.equal(s.data.pickedDownloadFolder,oldKey);
 const fresh=s.directory();
 window.showDirectoryPicker=async options=>{assert.equal(options.startIn,'downloads');return fresh;};
 await s.get('pick-download-folder').fire('click');
 assert.notEqual(s.data.pickedDownloadFolder,oldKey);
 assert.equal(s.handles.get(oldKey),s.handle);
 assert.equal(await RequirePickedFolder(s.data.pickedDownloadFolder),fresh);
});
