import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {serializeDraftInvestigations,restoreDraftWithFiles,encryptDraft,decryptDraft} from '../src/lib/encryptedDrafts.js';
const file = new File(['synthetic result'], 'result.txt', {type:'text/plain'});
const owner=randomUUID(), id=randomUUID(), phrase=randomUUID();
test('attachment survives encrypted draft round trip',async()=>{
 const investigations=await serializeDraftInvestigations([{investigation:'test',result_file:file}]);
 const data={form:{},clientSubmissionId:id,diagnosisEntries:[],categories:[],investigations};
 const envelope=await encryptDraft(owner,id,data,phrase);
 assert.ok(!JSON.stringify(envelope).includes('result.txt'));
 const restored=await restoreDraftWithFiles(await decryptDraft(envelope,owner,phrase),{});
 assert.equal(await restored.investigations[0].result_file.text(),'synthetic result');
});
test('oversized attachment fails instead of silently dropping file',async()=>{
 await assert.rejects(serializeDraftInvestigations([{result_file:new File([new Uint8Array(65537)],'large.txt',{type:'text/plain'})}]));
});
test('legacy draft without attachments restores',async()=>{
 const restored=await restoreDraftWithFiles({form:{},clientSubmissionId:id,diagnosisEntries:[],categories:[],investigations:[{investigation:'test'}]},{});
 assert.equal(restored.investigations[0].result_file,undefined);
});
