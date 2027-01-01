import test from "node:test";
import assert from "node:assert/strict";
import {monitorQueuedReferral, checkQueuedAccount} from "../src/lib/reconnectQueue.js";
import {createReferralOnce} from "../src/lib/referralSubmission.js";

function fixture() {
  const host = new EventTarget();
  host.navigator = {onLine:false};
  host.localStorage = {getItem:()=>"encrypted"};
  host.setTimeout = callback => (host.tick = callback);
  host.clearTimeout = () => {host.tick=null};
  const ticket = {slot:"draft",raw:"encrypted",expiresAt:Date.now()+60000,owner:"staff",facility:"phc"};
  return {host,ticket,online:()=>host.dispatchEvent(new Event("online"))};
}

test("offline, repeated reconnect and lost response never trigger a second write",async()=>{
  const {host,ticket,online}=fixture();
  let writes=0, pauses=0;
  monitorQueuedReferral(host,ticket,async()=>{writes++;throw Error("unknown outcome")},()=>pauses++);
  await host.tick();
  assert.equal(writes,0);
  host.navigator.onLine=true;
  online(); online();
  await new Promise(resolve=>setImmediate(resolve));
  online();
  assert.equal(writes,1);
  assert.equal(pauses,1);
  assert.equal(host.tick,null);
});

test("only explicit preflight retry reschedules and unmount cancels it",async()=>{
  const {host,ticket,online}=fixture();
  host.navigator.onLine=true;
  let calls=0;
  const stop=monitorQueuedReferral(host,ticket,()=>{calls++;return "retry"},assert.fail);
  await host.tick();
  await host.tick();
  stop(); online();
  assert.equal(calls,2);
  assert.equal(host.tick,null);
});

test("changed or expired draft pauses even offline",async()=>{
  for(const change of [{expiresAt:0},{raw:"different"}]){
    const {host,ticket}=fixture();
    let paused=false;
    monitorQueuedReferral(host,{...ticket,...change},assert.fail,()=>paused=true);
    await host.tick();
    assert.ok(paused);
    assert.equal(host.tick,null);
  }
});

test("same PHC and account required",()=>{
  const {ticket}=fixture();
  const user={id:"staff"};
  const profile={...user,facility_id:"phc",role:"phc_staff"};
  checkQueuedAccount(ticket,user,profile);
  for(const change of [{id:"other"},{facility_id:"other"},{role:"admin"}])
    assert.throws(()=>checkQueuedAccount(ticket,user,{...profile,...change}));
  assert.throws(()=>checkQueuedAccount(ticket,{id:"other"},profile));
});

test("recheck ticket after duplicate lookup before insert",async()=>{
  let active=true, writes=0;
  const client={from(){return this},select(){return this},eq(){return this},
    maybeSingle(){active=false;return {data:null}},insert(){writes++}};
  await assert.rejects(createReferralOnce(client,{},crypto.randomUUID(),true,()=>active),/changed or expired/);
  assert.equal(writes,0);
});
