import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {listDeviceDrafts,storeDeviceDraft,draftStorageKey,purgeExpiredDrafts} from '../src/lib/encryptedDrafts.js';
function fixture(){const m=new Map();return {get length(){return m.size},key:i=>[...m.keys()][i],getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}}
const envelope=(ownerId)=>({ownerId,draftId:randomUUID(),version:1,expiresAt:Date.now()+60000,ciphertext:'fixture'});
test('separate drafts remain account scoped and same ID updates its slot',()=>{const s=fixture(),a=randomUUID(),b=randomUUID(),x=envelope(a);storeDeviceDraft(s,a,x);storeDeviceDraft(s,a,envelope(a));storeDeviceDraft(s,b,envelope(b));storeDeviceDraft(s,a,x);assert.equal(listDeviceDrafts(s,a).length,2);assert.equal(listDeviceDrafts(s,b).length,1)});
test('legacy draft remains visible and expired new slots are purged',()=>{const s=fixture(),a=randomUUID();s.setItem(draftStorageKey(a),JSON.stringify(envelope(a)));const x=envelope(a);storeDeviceDraft(s,a,x);assert.equal(listDeviceDrafts(s,a).length,2);purgeExpiredDrafts(s,x.expiresAt+1);assert.equal(s.length,0)});
test('limit rejects a sixth draft without replacing previous drafts',()=>{const s=fixture(),a=randomUUID();for(let i=0;i<5;i++)storeDeviceDraft(s,a,envelope(a));assert.throws(()=>storeDeviceDraft(s,a,envelope(a)));assert.equal(listDeviceDrafts(s,a).length,5)});

import {snapshotSubmittedDraft,clearConfirmedDraft} from '../src/lib/encryptedDrafts.js';
test('confirmed cleanup removes only the matching draft',()=>{
  const s=fixture(),a=randomUUID(),b=randomUUID(),x=envelope(a);
  const slot=storeDeviceDraft(s,a,x);storeDeviceDraft(s,a,envelope(a));storeDeviceDraft(s,b,envelope(b));
  clearConfirmedDraft(s,snapshotSubmittedDraft(s,a,x.draftId));
  assert.equal(s.getItem(slot),undefined);assert.equal(listDeviceDrafts(s,a).length,1);assert.equal(listDeviceDrafts(s,b).length,1);
});
test('cleanup preserves a draft changed after submission started',()=>{
  const s=fixture(),a=randomUUID(),x=envelope(a);const slot=storeDeviceDraft(s,a,x);
  const snapshot=snapshotSubmittedDraft(s,a,x.draftId);storeDeviceDraft(s,a,{...x,ciphertext:'updated'});
  clearConfirmedDraft(s,snapshot);assert.equal(JSON.parse(s.getItem(slot)).ciphertext,'updated');
});
