// A discharge is a clinical outcome; formal referral closure has its own timestamp.
export function referralJourney(referral = {}) {
  return [
    { key: "created", label: "Referral Created", timestamp: referral.created_at },
    { key: "acknowledged", label: "Referral Acknowledged", timestamp: referral.acknowledged_at },
    { key: "arrived", label: "Patient Arrived", timestamp: referral.patient_arrived_at },
    { key: "assessment", label: "Assessment Completed", timestamp: referral.assessment_completed_at },
    ...(referral.admission_at || referral.status === "admitted" ? [{ key: "admitted", label: "Patient Admitted", timestamp: referral.admission_at }] : []),
    ...(referral.discharged_at || ["admitted", "discharged"].includes(referral.status) ? [{ key: "discharged", label: "Patient Discharged", timestamp: referral.discharged_at }] : []),
    { key: "completed", label: "Referral Completed", timestamp: referral.completed_at },
  ];
}

// A discharged episode remains available for formal closure, but it is not an
// active incoming referral. Keep cancellation separate from clinical completion.
export function isClosedReceivingReferral(status) {
  return ["discharged", "completed", "cancelled"].includes(status);
}

// Workflow position comes from status, while event completion comes only from a
// valid recorded timestamp. A missing earlier timestamp must not become the
// next action simply because it was omitted in an older record.
export function referralTimelineSteps(referral = {}) {
  const steps = referralJourney(referral);
  const nextByStatus = {
    sent: "acknowledged",
    acknowledged: "arrived",
    patient_arrived: "assessment",
    under_assessment: "assessment",
    admitted: "discharged",
    discharged: "completed",
    referred_again: "completed",
  };
  const next = nextByStatus[referral.status];
  const nextIndex = steps.findIndex(step => step.key === next);
  const recorded = steps.map(step => typeof step.timestamp === "string" &&
    step.timestamp.trim() !== "" && Number.isFinite(Date.parse(step.timestamp)));
  const lastRecordedIndex = recorded.lastIndexOf(true);
  return steps.map((step, index) => {
    let state;
    if (recorded[index]) state = "recorded";
    else if (step.timestamp != null && step.timestamp !== "") state = "invalid";
    else if (nextIndex < 0 || index < nextIndex || index <= lastRecordedIndex) state = "unrecorded";
    else if (index === nextIndex) state = "current";
    else state = "pending";
    return { ...step, state };
  });
}

export function receivingReviewGuidance(status) {
  switch (status) {
    case "sent": return "Acknowledge the referral from the referral list.";
    case "acknowledged": return "Record the patient's arrival when they reach the facility.";
    case "patient_arrived": return "Start the clinical assessment from the referral list.";
    case "admitted": return "Open Inpatient Management from the referral list to record inpatient care.";
    case "discharged": return "Review the saved clinical record and complete the formal referral closure when appropriate.";
    case "completed": return "This record is available for review and printing.";
    case "cancelled": return "This referral was cancelled. The existing record remains available for review and printing.";
    case "referred_again": return "Re-referral is recorded. Confirm onward care with the referring facility; this status alone does not confirm receipt by another facility.";
    default: return "Review the recorded status before taking further action.";
  }
}

export function filterReceivingReferrals(referrals, view = "active") {
  return referrals.filter((referral) => {
    const closed = isClosedReceivingReferral(referral.status);
    return view === "all" || (view === "closed" ? closed : !closed);
  });
}

// Filter only the rows already loaded for this facility. Never fetch, persist,
// or log the query, and do not search hidden clinical or contact information.
export function searchLoadedReferrals(rows, query = "") {
  const term = String(query ?? "").trim().toLowerCase();
  if (!term) return rows;
  return rows.filter(row => [row.referral_number, row.patient_identifier].some(
    value => typeof value === "string" && value.toLowerCase().includes(term)
  ));
}
