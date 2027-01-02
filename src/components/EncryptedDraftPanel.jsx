import { useState } from "react";
import { decryptDraft, encryptDraft, listDeviceDrafts, storeDeviceDraft } from "../lib/encryptedDrafts.js";

export default function EncryptedDraftPanel({ ownerId, draftId, getDraft, restoreDraft, disabled, prepareQueue, finishQueue }) {
  const [passphrase,setPassphrase]=useState("");
  const [selected,setSelected]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  let drafts=[];
  try { drafts=listDeviceDrafts(localStorage,ownerId); } catch { /* Storage unavailable. */ }
  const slot=drafts.some(row=>row.slot===selected)?selected:(drafts[0]?.slot||"");
  const perform=async(action)=>{
    if(busy||disabled||!ownerId)return;
    setBusy(true);setError("");setMessage("");
    try{
      if(action==="queue"){
        if (!prepareQueue()) return;
        try {
          const encrypted = await encryptDraft(ownerId,draftId,await getDraft(),passphrase);
          const savedSlot = storeDeviceDraft(localStorage,ownerId,encrypted);
          setSelected(savedSlot);
          finishQueue({slot:savedSlot, raw:JSON.stringify(encrypted), expiresAt:encrypted.expiresAt});
        } catch (failure) {
          finishQueue(null);
          throw failure;
        }
      }else if(action==="save"){
        const encrypted=await encryptDraft(ownerId,draftId,await getDraft(),passphrase);
        setSelected(storeDeviceDraft(localStorage,ownerId,encrypted));
        setMessage("Encrypted draft saved on this device for up to 24 hours. It has not been submitted. Keep original documents.");
      }else if(action==="restore"){
        if(!slot)throw new Error("No saved draft.");
        const encrypted=JSON.parse(localStorage.getItem(slot));
        const data=await decryptDraft(encrypted,ownerId,passphrase);
        if(window.confirm("Replace the current unsaved form with this saved draft?")){
          await restoreDraft(data);
          setMessage("Draft restored. Review all clinical details and submit manually when connected.");
        }
      }else{
        if(!slot || !window.confirm("Delete the selected encrypted draft?"))return;
        localStorage.removeItem(slot);
        setSelected("");
        setMessage("Encrypted draft removed from this browser.");
      }
    }catch{
      setError("Draft action could not be completed. Check the passphrase, account, expiry, file type, 64 KiB attachment limit and available browser storage. Your current form has not been cleared.");
    }finally{setBusy(false);setPassphrase("");}
  };
  return <section className="dashboard-card" aria-labelledby="encrypted-draft-heading">
    <h3 id="encrypted-draft-heading">Encrypted device draft</h3>
    <p>Optional, for a private device. Up to five drafts per account; saving the same referral updates its draft. A separate passphrase is required to restore it. Attachments are limited to 64 KiB total and the entire draft must fit the storage limit. Keep original documents. Drafts expire after 24 hours. Remove it after a confirmed submission.</p>
    <p>A device draft is not a referral submission. Use your facility's approved offline procedure when connectivity is unavailable.</p>
    <label htmlFor="device-draft-selection">Saved device drafts ({drafts.length})</label>
    <select id="device-draft-selection" value={slot} disabled={busy||disabled||!drafts.length} onChange={event=>setSelected(event.target.value)}>
      {!drafts.length && <option value="">No saved drafts</option>}
      {drafts.map((row,index)=><option key={row.slot} value={row.slot}>Draft {index+1} — expires {new Date(row.expiresAt).toLocaleString()}</option>)}
    </select>
    <label htmlFor="draft-passphrase">Separate draft passphrase (at least 12 characters)</label>
    <input id="draft-passphrase" type="password" autoComplete="off" value={passphrase}
      disabled={busy||disabled} onChange={(event)=>setPassphrase(event.target.value)} />
    <div className="dashboard-actions">
      <button type="button" className="secondary-button" disabled={busy||disabled||passphrase.length<12} onClick={()=>perform("save")}>Save encrypted draft</button>
      {prepareQueue && <button type="button" className="primary-button" disabled={busy||disabled||passphrase.length<12} onClick={()=>perform("queue")}>Queue for automatic sending</button>}
      <button type="button" className="secondary-button" disabled={busy||disabled||passphrase.length<12||!slot} onClick={()=>perform("restore")}>Restore draft</button>
      <button type="button" className="secondary-button" disabled={busy||disabled||!slot} onClick={()=>perform("delete")}>Delete device draft</button>
    </div>
    {prepareQueue && <p>Queue only after reviewing the completed form. It sends when online while this form stays open. After leaving or restarting, unlock and review the draft, then queue again or submit manually.</p>}
    {message&&<p role="status">{message}</p>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
