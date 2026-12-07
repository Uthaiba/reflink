import test from 'node:test';
import assert from 'node:assert/strict';
import {purgeExpiredDrafts} from '../src/lib/encryptedDrafts.js';
import config from '../vercel.json' with {type:'json'};
test('expired drafts only are purged',()=>{
 const keys=['a','b'].map(x=>'reflink-encrypted-draft-v1:'+x);
 const removed=[];
 purgeExpiredDrafts({length:2,key:i=>keys[i],getItem:k=>JSON.stringify({ownerId:k.at(-1),version:1,expiresAt:k===keys[0]?10:20}),removeItem:k=>removed.push(k)},10);
 assert.deepEqual(removed,[keys[0]]);
});
test('deny framing and external script execution',()=>{
 const headers=Object.fromEntries(config.headers[0].headers.map(h=>[h.key,h.value]));
 assert.equal(headers['X-Frame-Options'],'DENY');
 assert.match(headers['Content-Security-Policy'],/script-src 'self';/);
 assert.match(headers['Content-Security-Policy'],/frame-ancestors 'none'/);
});
