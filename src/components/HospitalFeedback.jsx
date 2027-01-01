import { registerClinicalDraft } from "../lib/clinicalDraftNavigation.js";
import ClinicalAddenda from "./ClinicalAddenda.jsx";
import "./continuity-panel.css";
import {useEffect, useRef, useState} from "react";
import {supabase} from "../lib/supabase.js";

function readFeedback(id) {
  return supabase.from("counter_referrals")
          .select("final_diagnosis,outcome,treatment_provided,follow_up_instructions,referred_further_to,created_at")
          .eq("referral_id",id).maybeSingle();
}

export default function HospitalFeedback({referral, onComplete}) {
  const [record,setRecord]=useState(null);
  const [ready,setReady]=useState(false);
  const [message,setMessage]=useState("");
  const [outcome,setOutcome]=useState("");
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const dirty = useRef(false);
  const [reload, setReload] = useState(0);
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  useEffect(() => registerClinicalDraft(window, () => dirty.current || lock.current), []);
  useEffect(() => {
    let active = true;
    setReady(false);
    setFailed(false);
    async function read() {
      try {
        const {data,error} = await readFeedback(referral.id);
        if (!active) return;
        if (error) throw error;
        setRecord(data);
        setReady(true);
      } catch {
        if (active) setFailed(true);
      }
    }
    read();
    return () => { active=false; };
  }, [referral.id,referral.status,reload,sent]);
  async function reconcile() {
    if (lock.current) return;
    lock.current=true;
    setBusy(true);
    try {
      const {data,error} = await readFeedback(referral.id);
      if (error) throw error;
      if (data) {
        dirty.current=false;
        setRecord(data);
        setMessage("Saved hospital feedback found. Check the details below and reopen the referral for its latest status.");
      } else {
        setMessage("No saved feedback found. Review the entries before retrying.");
      }
      setUncertain(false);
    } catch {
      setMessage("Still unable to verify feedback. Keep this form open and check again when connected.");
    } finally {
      lock.current=false;
      setBusy(false);
    }
  }

  async function submit(event){
    event.preventDefault();
    if(lock.current || sent || uncertain) return;
    for (const input of event.currentTarget.querySelectorAll("[required]")) {
      if (!input.value.trim()) {
        setMessage("Complete the required fields before sending.");
        input.focus();
        return;
      }
    }
    lock.current=true;setBusy(true);
    const f=new FormData(event.currentTarget);
    try {
      const {data,error}=await supabase.rpc("submit_counter_referral",{
        p_referral_id:referral.id,p_final_diagnosis:f.get("diagnosis").trim(),p_outcome:outcome,
        p_treatment_provided:f.get("treatment"),p_follow_up_instructions:f.get("plan"),
        p_referred_further_to:f.get("destination"),p_additional_notes:null
      });
      if(error || data?.[0]?.referral_status!=="completed") throw Error();
      dirty.current=false;
      setReady(false);
      setSent(true);
      setMessage(data[0].already_recorded ? "Feedback was already recorded. Check the saved details." : "Final hospital feedback sent.");
      onComplete(data[0].completed_at);
    } catch {setUncertain(true);setMessage("Submission could not be confirmed. Check for saved feedback before retrying.");}
    finally {lock.current=false;setBusy(false);}
  }
  return <section className="continuity-panel" aria-label="Final hospital feedback"><h3>Final hospital feedback</h3>
    <p role="status">{message}</p>
    {uncertain && <button type="button" className="secondary-button" disabled={busy} onClick={reconcile}>Check for saved feedback</button>}
    {failed && <p role="alert">Final feedback could not be loaded.</p>}
    {!ready && !failed && <p>Checking hospital feedback…</p>}
    {record ? <dl>{Object.entries({
      Diagnosis: record.final_diagnosis,
      Outcome: record.outcome?.replaceAll("_"," "),
      Treatment: record.treatment_provided,
      "Follow-up instructions": record.follow_up_instructions,
      ...(record.referred_further_to || record.outcome === "referred_further" ? {Destination:record.referred_further_to} : {}),
      Sent: record.created_at && new Date(record.created_at).toLocaleString()
    }).map(([key,value]) => <div key={key}><dt>{key}</dt><dd>{value?.trim() || "Not recorded"}</dd></div>)}</dl> :
      ready && (!sent && onComplete && referral.status==="discharged" ? <form onChange={()=>{dirty.current=true;}} onSubmit={submit}><fieldset disabled={busy || uncertain}>
        <legend>Send the final outcome to the referring PHC</legend>
        <label>Final diagnosis<textarea name="diagnosis" defaultValue={referral.discharge_diagnosis || referral.final_diagnosis} required maxLength={4000}/></label>
        <label>Outcome<select required value={outcome} onChange={e=>setOutcome(e.target.value)}><option value="">Select outcome</option>
          {["recovered","improved","referred_further","died","other"].map(v=><option key={v} value={v}>{v.replaceAll("_"," ")}</option>)}</select></label>
        {outcome==="referred_further" && <label>Referred to<input required name="destination" maxLength={500}/></label>}
        <label>Treatment provided<textarea name="treatment" placeholder="Describe care provided or state if none was given" maxLength={6000}/></label>
        <label>Follow-up instructions<textarea name="plan" placeholder="What should the PHC do, and when?" defaultValue={referral.follow_up_plan} maxLength={4000}/></label>
        <button type="submit">Send final feedback and complete hospital handoff</button>
      </fieldset></form> : <p>{sent || referral.status==="completed" ? "Feedback details unavailable. Check again before relying on this record." : "Awaiting final hospital feedback."}</p>)}
    {(failed || (ready && !record && (!onComplete || sent || referral.status==="completed"))) &&
      <button type="button" className="secondary-button" onClick={()=>setReload(value=>value+1)}>Check feedback again</button>}
    {referral.status === "completed" && <ClinicalAddenda key={referral.id} referralId={referral.id} />}
  </section>;
}
