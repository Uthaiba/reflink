import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "../../lib/supabase.js";
import { registerClinicalDraft } from "../../lib/clinicalDraftNavigation.js";
import { referralJourney, referralTimelineSteps } from "../../lib/referralPresentation.js";
import { formatPatientAge, getStatusLabel } from "../../lib/referralLabels.js";

function formatReferralDateTime(value) {
  if (!value) return "Awaiting update";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Invalid date"
    : date.toLocaleString();
}


function parseJsonArray(value) {
  if (Array.isArray(value)) return value;

  if (typeof value !== "string" || !value.trim()) {
    return [];
  }

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function formatDiagnosisSummary(records, fallback = "", maxItems = 2) {
  const parsed = Array.isArray(records) ? records : parseJsonArray(records);

  if (parsed.length > 0) {
    const names = parsed
      .map((item) =>
        typeof item === "string" ? item : item?.diagnosis || item?.name || ""
      )
      .filter(Boolean);

    if (!names.length) return fallback || "Not recorded";

    const shown = names.slice(0, maxItems).join(", ");
    const remaining = names.length - maxItems;

    return remaining > 0 ? `${shown} +${remaining} more` : shown;
  }

  return fallback || "Not recorded";
}

function formatInvestigationRecords(records, fallback = "") {
  const parsed = Array.isArray(records) ? records : parseJsonArray(records);

  if (parsed.length > 0) {
    return parsed
      .map((item) => {
        if (typeof item === "string") return item;
        const investigation = item?.investigation || item?.name || "";
        const category = item?.category ? ` (${item.category})` : "";
        return `${investigation}${category}`;
      })
      .filter(Boolean)
      .join(" • ");
  }

  return fallback || "Not recorded";
}

function getDiagnosisRecords(referral) {
  const records = Array.isArray(referral?.diagnosis_records)
    ? referral.diagnosis_records
    : parseJsonArray(referral?.diagnosis_records);

  if (records.length) return records;

  const diagnoses = String(referral?.provisional_diagnosis || "")
    .split(" • ")
    .map((item) => item.trim())
    .filter(Boolean);

  return diagnoses.map((diagnosis) => ({
    status: referral?.diagnosis_status || "",
    category: referral?.diagnosis_category || "",
    diagnosis,
  }));
}

export function getInvestigationRecords(referral) {
  const records = Array.isArray(referral?.investigation_records)
    ? referral.investigation_records
    : parseJsonArray(referral?.investigation_records);

  if (records.length) return records;

  return String(referral?.investigations || "")
    .split(" • ")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((investigation) => ({ category: "", investigation }));
}


export function formatClinicalLabel(value) {
  if (!value) return "Not recorded";

  return String(value)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}


export function getInvestigationResultConfig(investigation = "") {
  const name = String(investigation).toLowerCase();

  if (name.includes("haemoglobin") || name.includes("hemoglobin") || name.includes("pcv")) {
    return {
      type: "quantitative",
      label: "Measurement",
      statuses: ["pending", "within_range", "low", "high", "critical", "invalid"],
      units: name.includes("pcv") ? ["%"] : ["g/dL", "g/L"],
    };
  }

  const quantitativeTerms = [
    "white blood cell", "wbc", "platelet", "urea", "creatinine",
    "glucose", "temperature", "blood pressure", "pulse rate",
    "respiratory rate", "oxygen saturation", "spo2", "sodium", "potassium",
    "chloride", "bicarbonate", "albumin", "bilirubin", "ast", "alt",
    "alkaline phosphatase", "electrolytes", "specific gravity", "ph", "titer"
  ];
  if (quantitativeTerms.some((term) => name.includes(term))) {
    return {
      type: "quantitative",
      label: "Measured value",
      statuses: ["pending", "within_range", "low", "high", "critical", "invalid"],
      units: ["", "%", "g/dL", "mmol/L", "mg/dL", "µmol/L", "10^9/L", "bpm", "°C", "mmHg", "%"]
    };
  }

  if (name.includes("urinalysis") || name.includes("urine analysis")) {
    return {
      type: "panel",
      label: "Panel result",
      statuses: ["pending", "normal", "abnormal", "inconclusive", "not_performed"],
      units: []
    };
  }

  if (name.includes("culture") || name.includes("microbiology") || name.includes("sputum") || name.includes("stool microscopy")) {
    return {
      type: "microbiology",
      label: "Microbiology result",
      statuses: ["pending", "growth_detected", "no_growth", "detected", "not_detected", "contaminated", "inconclusive"],
      units: []
    };
  }

  if (name.includes("ultrasound") || name.includes("x-ray") || name.includes("xray") || name.includes("ct scan") || name.includes("mri") || name.includes("imaging")) {
    return {
      type: "imaging",
      label: "Imaging report",
      statuses: ["pending", "no_significant_abnormality", "abnormal_finding", "inconclusive"],
      units: []
    };
  }

  return {
    type: "qualitative",
    label: "Result",
    statuses: ["pending", "positive", "negative", "reactive", "non_reactive", "indeterminate", "invalid", "not_performed"],
    units: []
  };
}

const INVESTIGATION_STATUS_LABELS = {
  pending: "Pending / Not Yet Available",
  within_range: "Within Reference Range",
  low: "Below Reference Range",
  high: "Above Reference Range",
  critical: "Critical",
  invalid: "Invalid",
  normal: "Normal",
  abnormal: "Abnormal",
  inconclusive: "Inconclusive",
  not_performed: "Not Performed",
  positive: "Positive",
  negative: "Negative",
  reactive: "Reactive",
  non_reactive: "Non-reactive",
  indeterminate: "Indeterminate",
  growth_detected: "Growth Detected",
  no_growth: "No Growth",
  detected: "Detected",
  not_detected: "Not Detected",
  contaminated: "Contaminated / Repeat Required",
  no_significant_abnormality: "No Significant Abnormality",
  abnormal_finding: "Abnormal Finding",
};

export function getInvestigationResultLabel(status) {
  return INVESTIGATION_STATUS_LABELS[status] || formatClinicalLabel(status || "pending");
}

function getInvestigationResultClass(status) {
  if (["positive", "reactive", "growth_detected", "abnormal", "abnormal_finding", "high", "low", "critical"].includes(status)) return "investigation-result-positive";
  if (["negative", "non_reactive", "no_growth", "not_detected", "normal", "within_range", "no_significant_abnormality"].includes(status)) return "investigation-result-negative";
  return "investigation-result-pending";
}

export function normalizeInvestigationRecord(item) {
  if (typeof item === "string") {
    return { category: "", investigation: item, result_status: "pending", result_value: "", result_unit: "", reference_range: "", interpretation: "", result_notes: "", result_file_path: "", result_file_name: "", result_file_type: "", result_file_size: null };
  }
  return {
    ...item,
    category: item?.category || "",
    investigation: item?.investigation || item?.name || "Investigation",
    result_status: item?.result_status || "pending",
    result_value: item?.result_value || "",
    result_unit: item?.result_unit || "",
    reference_range: item?.reference_range || "",
    interpretation: item?.interpretation || "",
    result_notes: item?.result_notes || "",
    result_file_path: item?.result_file_path || "",
    result_file_name: item?.result_file_name || "",
    result_file_type: item?.result_file_type || "",
    result_file_size: item?.result_file_size || null,
  };
}

function InvestigationResultCards({ investigations, editable = false, onResultChange, onFileUpload, expectedSnapshot }) {
  const [drafts, setDrafts] = useState({});
  const [saving, setSaving] = useState(null);
  const [downloadMessage, setDownloadMessage] = useState("");
  async function downloadResult(item) {
    setDownloadMessage("");
    try {
      const {data, error} = await supabase.storage.from("referral-investigation-results").download(item.result_file_path);
      if (error || !data) throw new Error("Download unavailable");
      const url = URL.createObjectURL(data);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = item.result_file_name || "investigation-result";
        link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setDownloadMessage("Download started.");
    } catch { setDownloadMessage("Download unavailable. Check your connection and referral access."); }
  }
  const hasUnsavedChanges = Object.keys(drafts).length > 0;
  useEffect(() => registerClinicalDraft(window, () => hasUnsavedChanges || saving !== null), [hasUnsavedChanges, saving]);
  const changeDraft = (index, patch) => setDrafts((previous) => ({
    ...previous,
    [index]: { patch: { ...previous[index]?.patch, ...patch },
      expected: previous[index]?.expected ?? expectedSnapshot,
      blocked: previous[index]?.blocked ?? false },
  }));
  const saveDraft = async (index) => {
    if (!drafts[index] || saving !== null) return;
    setSaving(index);
    try {
      const saved = await onResultChange?.(index, drafts[index].patch, drafts[index].expected);
      if (!saved) setDrafts((previous) => ({ ...previous, [index]: { ...previous[index], blocked: true } }));
      if (saved) setDrafts((previous) => {
        const next = { ...previous }; delete next[index]; return next;
      });
    } finally { setSaving(null); }
  };
  if (!investigations.length) return <div className="empty-selection-state">No investigation was recorded.</div>;
  const normalized = investigations.map((item, index) => ({ ...normalizeInvestigationRecord(item), ...drafts[index]?.patch }));
  return (
    <div className="investigation-result-list">
      <p role="status">{downloadMessage}</p>
      {normalized.map((item, index) => {
        const config = getInvestigationResultConfig(item.investigation);
        return (
          <div className="investigation-result-card" key={`${item.category}-${item.investigation}-${index}`}>
            <div className="investigation-result-main">
              <span className="investigation-checkmark">✓</span>
              <div className="investigation-result-name"><strong>{item.investigation}</strong>{item.category && <small>{item.category}</small>}</div>
            </div>
            <div className="investigation-result-control">
              <span>{config.label}</span>
              {editable ? (
                <select disabled={saving !== null} value={item.result_status} onChange={(e) => changeDraft(index, { result_status: e.target.value })} aria-label={`Result for ${item.investigation}`}>
                  {config.statuses.map((status) => <option value={status} key={status}>{getInvestigationResultLabel(status)}</option>)}
                </select>
              ) : <span className={`investigation-result-badge ${getInvestigationResultClass(item.result_status)}`}>{getInvestigationResultLabel(item.result_status)}</span>}
            </div>
            {editable && (
              <div className="investigation-result-detail-grid">
                {config.type === "quantitative" && <>
                  <label><span>Value</span><input disabled={saving !== null} value={item.result_value} onChange={(e) => changeDraft(index, { result_value: e.target.value })} placeholder="e.g. 32" /></label>
                  <label><span>Unit</span><input disabled={saving !== null} value={item.result_unit} onChange={(e) => changeDraft(index, { result_unit: e.target.value })} placeholder="% / g/dL" /></label>
                  <label><span>Reference range</span><input disabled={saving !== null} value={item.reference_range} onChange={(e) => changeDraft(index, { reference_range: e.target.value })} placeholder="Use performing laboratory range" /></label>
                </>}
                {config.type === "panel" && <label className="investigation-result-notes"><span>Panel findings</span><textarea disabled={saving !== null} value={item.result_value} onChange={(e) => changeDraft(index, { result_value: e.target.value })} placeholder="Record pH, protein, glucose, blood, nitrite, leukocytes, specific gravity and other findings." rows={3} /></label>}
                {(config.type === "qualitative" || config.type === "microbiology" || config.type === "imaging") && <label className="investigation-result-notes"><span>Result / report detail</span><textarea disabled={saving !== null} value={item.result_value} onChange={(e) => changeDraft(index, { result_value: e.target.value })} placeholder={config.type === "imaging" ? "Enter report findings and impression." : "Enter organism, finding or additional result detail."} rows={3} /></label>}
                <label className="investigation-result-notes"><span>Clinical/laboratory note</span><textarea disabled={saving !== null} value={item.result_notes} onChange={(e) => changeDraft(index, { result_notes: e.target.value })} placeholder="Optional note" rows={2} /></label>
              </div>
            )}
            {!editable && item.result_value && <div className="investigation-result-value"><span>Result detail</span><strong>{item.result_value}</strong>{item.result_unit && <small>{item.result_unit}</small>}{item.reference_range && <small>Reference: {item.reference_range}</small>}</div>}
            {editable && drafts[index] && <div role="status">
              Unsaved changes. <button type="button" className="secondary-button"
                disabled={saving !== null || drafts[index].blocked} onClick={() => saveDraft(index)}>Save result</button>
              <button type="button" className="secondary-button" disabled={saving !== null}
                onClick={() => setDrafts((previous) => { const next = { ...previous }; delete next[index]; return next; })}>
                Discard draft
              </button>
            </div>}
            <div className="investigation-file-row">
              <div><span>Original result</span><strong>{item.result_file_name || "No result document attached"}</strong>{item.result_file_size ? <small>{item.result_file_size < 1024 ? `${item.result_file_size} B` : `${Math.round(item.result_file_size / 1024)} KB`}</small> : null}{item.result_file_path && <button type="button" onClick={() => downloadResult(item)}>Download document</button>}</div>
              {editable && <label className="result-picker"> {item.result_file_name ? "Replace result" : "Upload result"}<input type="file" disabled={saving !== null || Object.keys(drafts).length > 0} accept="application/pdf,image/jpeg,image/png,image/webp,text/plain,text/csv" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) onFileUpload?.(index, file); }} />
                <small>{Object.keys(drafts).length ? "Save or discard edited results before attaching a document." : "PDF, JPG, PNG, WebP, TXT or CSV · 10 MB maximum"}</small></label>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function PrintReferralSheet({
  referral,
  copyLabel = "REFERRAL COPY",
}) {
  const diagnoses = getDiagnosisRecords(referral);
  const investigations = getInvestigationRecords(referral).map(
    normalizeInvestigationRecord
  );

  const hasReceivingUpdate = Boolean(
    referral?.assessment_findings ||
      referral?.final_diagnosis ||
      referral?.diagnosis_category ||
      referral?.diagnosis_status ||
      referral?.treatment_provided ||
      referral?.procedures_performed ||
      referral?.clinical_feedback ||
      referral?.disposition
  );

  const referralId =
    referral?.referral_number || "DRAFT REFERRAL";

  const patientIdentifier =
    referral?.patient_identifier || "Not recorded";

  const referringFacility =
    referral?.referring_facility?.name ||
    referral?.referring_facility_name ||
    "Not recorded";

  const receivingFacility =
    referral?.receiving_facility?.name ||
    referral?.receiving_facility_name ||
    "Not recorded";

  return createPortal(
    <div className="printable-referral-sheet">

      {/* =====================================================
          DOCUMENT HEADER
      ===================================================== */}
      <header className="print-document-header">

        <div className="print-brand-block">
          <div>
            <img className="official-document-logo" src="/reflink-logo.png" alt="REFLINK" width="192" height="64" />
            <h1>Patient Referral Form</h1>

            <p>
              Secure inter-facility referral • {copyLabel}
            </p>
          </div>
        </div>

        <div className="print-referral-meta">
          <span>REFLINK ID</span>

          <strong>{referralId}</strong>

          <small>
            Created:{" "}
            {formatReferralDateTime(referral?.created_at)}
          </small>
        </div>

      </header>


      {/* =====================================================
          STATUS BAR
      ===================================================== */}
      <section className="print-status-bar">

        <div>
          <span>REFERRAL STATUS</span>
          <strong>
            {getStatusLabel(referral?.status)}
          </strong>
        </div>

        <div>
          <span>URGENCY</span>
          <strong>
            {formatClinicalLabel(referral?.urgency)}
          </strong>
        </div>

        <div>
          <span>DOCUMENT TYPE</span>
          <strong>{copyLabel}</strong>
        </div>

      </section>


      {/* =====================================================
          PATIENT INFORMATION
      ===================================================== */}
      <section className="print-section">

        <div className="print-section-title">
          <h2>Patient Information</h2>
        </div>

        <div className="print-grid print-patient-grid">

          <div>
            <span>Patient Identifier</span>
            <strong>{patientIdentifier}</strong>
          </div>

          <div>
            <span>Age</span>
            <strong>
              {formatPatientAge(
                referral?.patient_age_months
              )}
            </strong>
          </div>

          <div>
            <span>Sex</span>
            <strong>
              {formatClinicalLabel(
                referral?.patient_sex
              )}
            </strong>
          </div>

          <div>
            <span>Patient Phone</span>
            <strong>
              {referral?.patient_phone ||
                "Not recorded"}
            </strong>
          </div>

          <div className="print-grid-span-2">
            <span>Patient Address</span>
            <strong>
              {referral?.patient_address ||
                "Not recorded"}
            </strong>
          </div>

        </div>

      </section>


      {/* =====================================================
          NEXT OF KIN
      ===================================================== */}
      {(referral?.relative_name ||
        referral?.relative_phone ||
        referral?.relative_relationship) && (

        <section className="print-section">

          <div className="print-section-title">
            <h2>Next of Kin / Emergency Contact</h2>
          </div>

          <div className="print-grid">

            <div>
              <span>Name</span>
              <strong>
                {referral?.relative_name ||
                  "Not recorded"}
              </strong>
            </div>

            <div>
              <span>Relationship</span>
              <strong>
                {referral?.relative_relationship ||
                  "Not recorded"}
              </strong>
            </div>

            <div>
              <span>Phone</span>
              <strong>
                {referral?.relative_phone ||
                  "Not recorded"}
              </strong>
            </div>

          </div>

        </section>
      )}


      {/* =====================================================
          REFERRAL PATHWAY
      ===================================================== */}
      <section className="print-section">

        <div className="print-section-title">
          <h2>Referral Pathway</h2>
        </div>

        <div className="referral-pathway">

          <div className="facility-card">
            <span>FROM — REFERRING FACILITY</span>

            <strong>{referringFacility}</strong>

            {referral?.referring_facility?.lga && (
              <small>
                {referral.referring_facility.lga}
                {referral.referring_facility.state
                  ? `, ${referral.referring_facility.state}`
                  : ""}
              </small>
            )}
          </div>

          <div className="pathway-arrow">
            →
          </div>

          <div className="facility-card">
            <span>TO — RECEIVING FACILITY</span>

            <strong>{receivingFacility}</strong>

            {referral?.receiving_facility?.lga && (
              <small>
                {referral.receiving_facility.lga}
                {referral.receiving_facility.state
                  ? `, ${referral.receiving_facility.state}`
                  : ""}
              </small>
            )}
          </div>

        </div>

        <div className="print-grid referral-date-grid">

          <div>
            <span>Referral Date</span>
            <strong>
              {formatReferralDateTime(
                referral?.created_at
              )}
            </strong>
          </div>

          <div>
            <span>Referral Number</span>
            <strong>{referralId}</strong>
          </div>

        </div>

      </section>


      {/* =====================================================
          CLINICAL PRESENTATION
      ===================================================== */}
      <section className="print-section">

        <div className="print-section-title">
          <h2>Clinical Presentation</h2>
        </div>

        <div className="print-narrative-grid">

          <div className="print-narrative-card">
            <span>Chief Complaint</span>
            <p>
              {referral?.chief_complaint ||
                "Not recorded"}
            </p>
          </div>

          <div className="print-narrative-card">
            <span>Clinical Summary</span>
            <p>
              {referral?.clinical_summary ||
                "Not recorded"}
            </p>
          </div>

          <div className="print-narrative-card">
            <span>Physical Findings</span>
            <p>
              {referral?.physical_findings ||
                "Not recorded"}
            </p>
          </div>

          <div className="print-narrative-card">
            <span>Reason for Referral</span>
            <p>
              {referral?.referral_reason ||
                "Not recorded"}
            </p>
          </div>

        </div>

      </section>


      {/* =====================================================
          TREATMENT GIVEN
      ===================================================== */}
      <section className="print-section">

        <div className="print-section-title">
          <h2>Treatment Given Before Referral</h2>
        </div>

        <div className="print-narrative-card">
          <span>Treatment / Interventions</span>

          <p>
            {referral?.treatment_given ||
              "No treatment documented."}
          </p>
        </div>

      </section>


      {/* =====================================================
          DIAGNOSIS
      ===================================================== */}
      <section className="print-section">

        <div className="print-section-title">
          <h2>Diagnosis</h2>
        </div>

        {diagnoses.length ? (

          <table className="print-table">

            <thead>
              <tr>
                <th>#</th>
                <th>Status</th>
                <th>Category</th>
                <th>Diagnosis / Clinical Impression</th>
              </tr>
            </thead>

            <tbody>

              {diagnoses.map((item, index) => (

                <tr
                  key={`${item?.diagnosis || index}-${index}`}
                >

                  <td>{index + 1}</td>

                  <td>
                    {formatClinicalLabel(
                      item?.status
                    )}
                  </td>

                  <td>
                    {item?.category ||
                      "Not recorded"}
                  </td>

                  <td>
                    {item?.diagnosis ||
                      item?.name ||
                      "Not recorded"}
                  </td>

                </tr>

              ))}

            </tbody>

          </table>

        ) : (

          <div className="print-empty-state">
            No diagnosis recorded.
          </div>

        )}

      </section>


      {/* =====================================================
          INVESTIGATIONS
      ===================================================== */}
      <section className="print-section">

        <div className="print-section-title">
          <h2>Investigations & Results</h2>
        </div>

        {investigations.length ? (

          <table className="print-table">

            <thead>
              <tr>
                <th>#</th>
                <th>Category</th>
                <th>Investigation</th>
                <th>Result / Status</th>
              </tr>
            </thead>

            <tbody>

              {investigations.map((item, index) => (

                <tr
                  key={`${item.category}-${item.investigation}-${index}`}
                >

                  <td>{index + 1}</td>

                  <td>
                    {item.category ||
                      "Other"}
                  </td>

                  <td>
                    {item.investigation}
                  </td>

                  <td>
                    {getInvestigationResultLabel(
                      item.result_status
                    )}
                  </td>

                </tr>

              ))}

            </tbody>

          </table>

        ) : (

          <div className="print-empty-state">
            No investigations recorded.
          </div>

        )}

      </section>


      {/* =====================================================
          RECEIVING FACILITY UPDATE
      ===================================================== */}
      {hasReceivingUpdate && (

        <section className="print-section receiving-update-section">

          <div className="print-section-title">
            <h2>Receiving Facility Update</h2>
          </div>

          <div className="print-narrative-grid">

            {referral?.assessment_findings && (
              <div className="print-narrative-card">
                <span>Assessment Findings</span>
                <p>
                  {referral.assessment_findings}
                </p>
              </div>
            )}

            {referral?.final_diagnosis && (
              <div className="print-narrative-card">
                <span>Final Diagnosis / Clinical Impression</span>
                <p>
                  {referral.final_diagnosis}
                </p>
              </div>
            )}

            {referral?.diagnosis_status && (
              <div>
                <span>Diagnosis Status</span>
                <strong>
                  {formatClinicalLabel(
                    referral.diagnosis_status
                  )}
                </strong>
              </div>
            )}

            {referral?.diagnosis_category && (
              <div>
                <span>Diagnosis Category</span>
                <strong>
                  {referral.diagnosis_category}
                </strong>
              </div>
            )}

            {referral?.treatment_provided && (
              <div className="print-narrative-card">
                <span>Treatment Provided</span>
                <p>
                  {referral.treatment_provided}
                </p>
              </div>
            )}

            {referral?.procedures_performed && (
              <div className="print-narrative-card">
                <span>Procedures Performed</span>
                <p>
                  {referral.procedures_performed}
                </p>
              </div>
            )}

            {referral?.clinical_feedback && (
              <div className="print-narrative-card">
                <span>Clinical Feedback</span>
                <p>
                  {referral.clinical_feedback}
                </p>
              </div>
            )}

            {referral?.disposition && (
              <div>
                <span>Disposition at Assessment</span>
                <strong>
                  {formatClinicalLabel(
                    referral.disposition
                  )}
                </strong>
              </div>
            )}

          </div>

        </section>

      )}


      {[
        { title: "Inpatient Information", fields: [["Admission Date", "admission_at", true], ["Ward / Unit", "ward_unit"], ["Admission Diagnosis", "admission_diagnosis"], ["Clinical Progress", "clinical_progress"], ["Inpatient Treatment", "inpatient_treatment"]] },
        { title: "Discharge Information", fields: [["Discharge Diagnosis", "discharge_diagnosis"], ["Condition at Discharge", "condition_at_discharge"], ["Discharge Medications", "discharge_medications"], ["Follow-up Plan", "follow_up_plan"], ["Discharged At", "discharged_at", true]] },
      ].filter((section) => section.fields.some(([, field]) => referral?.[field])).map((section) => (
        <section className="print-section" key={section.title}>
          <div className="print-section-title"><h2>{section.title}</h2></div>
          <div className="print-narrative-grid">{section.fields.map(([label, field, date]) => (
            <div className="print-narrative-card" key={field}><span>{label}</span>
              <p>{referral?.[field] ? (date ? formatReferralDateTime(referral[field]) : referral[field]) : "Not recorded"}</p>
            </div>
          ))}</div>
        </section>
      ))}

      {/* =====================================================
          REFERRAL CONTINUITY
      ===================================================== */}
      <section className="print-section">

        <div className="print-section-title">
          <h2>Referral Continuity</h2>
        </div>

        <table className="print-table">
          <thead><tr><th>Event</th><th>Date and time (local)</th></tr></thead>
          <tbody>{referralJourney(referral).map((step) => (
            <tr key={step.key}><td>{step.label}</td><td>{step.timestamp ? formatReferralDateTime(step.timestamp) : "Not recorded"}</td></tr>
          ))}</tbody>
        </table>

      </section>


      {/* =====================================================
          SIGNATURES
      ===================================================== */}
      <section className="print-signature-section">

        <div className="signature-block">
          <span>Referring Health Worker</span>
          <div className="signature-line" />
          <small>Signature / Date</small>
        </div>

        <div className="signature-block">
          <span>Receiving Health Worker</span>
          <div className="signature-line" />
          <small>Signature / Date</small>
        </div>

        <div className="signature-block stamp-signature">
          <span>Facility Stamp</span>
          <div className="stamp-box" />
          <small>Official facility stamp</small>
        </div>

      </section>


      {/* =====================================================
          DOCUMENT FOOTER
      ===================================================== */}
      <footer className="print-document-footer">

        <div>
          <strong>REFLINK</strong>
          <span>
            Digital referral for continuity of care
          </span>
        </div>

        <div>
          <span>REFLINK ID:</span>
          <strong>{referralId}</strong>
        </div>

        <p>
          Keep this paper copy with the patient
          referral record. Confidential clinical
          information — handle appropriately.
        </p>

      </footer>

    </div>, document.body
  );
}

export async function printReferralForm() {
  const sheet = document.querySelector("body > .printable-referral-sheet");
  const logo = sheet?.querySelector(".official-document-logo");
  if (!logo) return;
  try {
    await logo.decode();
  } catch {
    // Allow the existing text-labelled paper handoff if the offline asset is unavailable.
  }
  if (sheet.isConnected) window.print();
}

export function ReferralSourceDetails({ referral, editableInvestigationResults = false, onInvestigationResultChange, onInvestigationFileUpload }) {
  const diagnoses = getDiagnosisRecords(referral);
  const investigations = getInvestigationRecords(referral);

  const rawCategories = parseJsonArray(
    referral?.investigation_categories
  );

  const investigationCategories = rawCategories.length
    ? rawCategories
        .map((item) =>
          typeof item === "string"
            ? item
            : item?.category || item?.name || ""
        )
        .filter(Boolean)
    : [...new Set(
        investigations
          .map((item) => item?.category || "")
          .filter(Boolean)
      )];

  const groupedInvestigations = investigations.reduce(
    (groups, item) => {
      const category = item?.category || "Other Investigations";

      if (!groups[category]) {
        groups[category] = [];
      }

      const investigation =
        item?.investigation ||
        item?.name ||
        (typeof item === "string" ? item : "");

      if (investigation) {
        groups[category].push(item);
      }

      return groups;
    },
    {}
  );

  return (
    <section className="referral-source-details">
      <div className="source-details-heading">
        <div>
          <span className="eyebrow">REFERRAL INFORMATION</span>
          <h3>Information Provided by Referring PHC</h3>
          <p>
            All patient, clinical, diagnosis, investigation and treatment
            information recorded by the referring healthcare worker is
            available to the receiving facility.
          </p>
        </div>
      </div>

      <div className="clinical-detail-section">
        <h4>Patient Information</h4>

        <div className="clinical-detail-grid">
          <div className="clinical-detail-card">
            <span>Patient Identifier</span>
            <strong>{referral?.patient_identifier || "Not recorded"}</strong>
          </div>

          <div className="clinical-detail-card">
            <span>Age</span>
            <strong>{formatPatientAge(referral?.patient_age_months)}</strong>
          </div>

          <div className="clinical-detail-card">
            <span>Sex</span>
            <strong>{formatClinicalLabel(referral?.patient_sex)}</strong>
          </div>

          <div className="clinical-detail-card">
            <span>Patient Phone</span>
            <strong>{referral?.patient_phone || "Not recorded"}</strong>
          </div>

          <div className="clinical-detail-card clinical-detail-card-wide">
            <span>Patient Address</span>
            <strong>{referral?.patient_address || "Not recorded"}</strong>
          </div>

          <div className="clinical-detail-card">
            <span>Relative / Caregiver</span>
            <strong>{referral?.relative_name || "Not recorded"}</strong>
          </div>

          <div className="clinical-detail-card">
            <span>Relationship</span>
            <strong>
              {formatClinicalLabel(referral?.relative_relationship)}
            </strong>
          </div>

          <div className="clinical-detail-card">
            <span>Relative Phone</span>
            <strong>{referral?.relative_phone || "Not recorded"}</strong>
          </div>
        </div>
      </div>

      <div className="clinical-detail-section">
        <h4>Clinical Information from PHC</h4>

        <div className="clinical-narrative-grid">
          <div className="clinical-narrative-card">
            <span>Chief Complaint</span>
            <p>{referral?.chief_complaint || "Not recorded"}</p>
          </div>

          <div className="clinical-narrative-card">
            <span>Clinical Summary</span>
            <p>{referral?.clinical_summary || "Not recorded"}</p>
          </div>

          <div className="clinical-narrative-card">
            <span>Physical Findings</span>
            <p>{referral?.physical_findings || "Not recorded"}</p>
          </div>

          <div className="clinical-narrative-card">
            <span>Treatment Given at PHC</span>
            <p>{referral?.treatment_given || "Not recorded"}</p>
          </div>

          <div className="clinical-narrative-card">
            <span>Reason for Referral</span>
            <p>{referral?.referral_reason || "Not recorded"}</p>
          </div>

          <div className="clinical-narrative-card">
            <span>Urgency</span>
            <p>{formatClinicalLabel(referral?.urgency)}</p>
          </div>
        </div>
      </div>

      <div className="clinical-detail-section">
        <div className="selection-display-header">
          <div>
            <h4>Selected Diagnoses</h4>
            <p>
              Each diagnosis is displayed with its status and clinical
              category.
            </p>
          </div>

          <span className="selection-count-badge">
            {diagnoses.length} selected
          </span>
        </div>

        {diagnoses.length > 0 ? (
          <div className="clinical-detail-card-grid diagnosis-detail-grid">
            {diagnoses.map((item, index) => (
              <div
                className="clinical-detail-card diagnosis-detail-card"
                key={`${item?.status || "diagnosis"}-${item?.diagnosis || index}-${index}`}
              >
                <div className="detail-card-topline">
                  <span
                    className={`clinical-status-pill status-${String(
                      item?.status || "unknown"
                    ).toLowerCase()}`}
                  >
                    {formatClinicalLabel(item?.status || "Unknown")}
                  </span>

                  {item?.category && (
                    <span className="detail-category-label">
                      {item.category}
                    </span>
                  )}
                </div>

                <strong>
                  {item?.diagnosis ||
                    item?.name ||
                    "Diagnosis not recorded"}
                </strong>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-selection-state">
            No diagnosis was recorded.
          </div>
        )}
      </div>

      <div className="clinical-detail-section">
        <div className="selection-display-header">
          <div>
            <h4>Selected Investigation Categories</h4>
            <p>
              All investigation categories selected by the referring PHC.
            </p>
          </div>

          <span className="selection-count-badge">
            {investigationCategories.length} selected
          </span>
        </div>

        {investigationCategories.length > 0 ? (
          <div className="selected-category-boxes">
            {investigationCategories.map((category) => (
              <div
                className="selected-category-box"
                key={category}
              >
                <span className="category-checkmark">✓</span>
                <strong>{category}</strong>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-selection-state">
            No investigation category was recorded.
          </div>
        )}
      </div>

      <div className="clinical-detail-section">
        <div className="selection-display-header">
          <div>
            <h4>Selected Investigations</h4>
            <p>
              Individual investigations selected by the referring PHC,
              grouped by category.
            </p>
          </div>

          <span className="selection-count-badge">
            {investigations.length} selected
          </span>
        </div>

        {investigations.length > 0 ? (
          <div className="selected-investigation-groups">
            {Object.entries(groupedInvestigations).map(
              ([category, items]) => (
                <div
                  className="selected-investigation-group"
                  key={category}
                >
                  <div className="selected-investigation-group-header">
                    <strong>{category}</strong>
                    <span>{items.length}</span>
                  </div>

                  <InvestigationResultCards
                    key={`${referral.id}:${category}`}
                    investigations={items}
                    editable={editableInvestigationResults}
                    expectedSnapshot={referral.investigation_records}
                    onFileUpload={(localIndex, file) => {
                      const selectedItem = items[localIndex];
                      const globalIndex = investigations.findIndex((entry) => entry === selectedItem);
                      if (globalIndex >= 0) return onInvestigationFileUpload?.(globalIndex, file);
                    }}
                    onResultChange={(localIndex, value, expected) => {
                      const categoryItems = investigations.filter(
                        (entry) =>
                          (entry?.category || "Other Investigations") === category
                      );
                      const selectedItem = categoryItems[localIndex];
                      const globalIndex = investigations.findIndex(
                        (entry) => entry === selectedItem
                      );

                      if (globalIndex >= 0) {
                        return onInvestigationResultChange?.(globalIndex, value, expected);
                      }
                    }}
                  />
                </div>
              )
            )}
          </div>
        ) : (
          <div className="empty-selection-state">
            No investigation was recorded.
          </div>
        )}
      </div>
    </section>
  );
}

export function ReferralTimeline({ referral }) {
  const steps = referralTimelineSteps(referral);

  return (
    <section className="referral-timeline" aria-label="Referral journey">
      <div className="referral-timeline-header">
        <div>
          <span className="eyebrow">REFERRAL JOURNEY</span>
          <h3>Referral Timeline</h3>
        </div>
        <span className={`timeline-current status-${String(referral.status || "unknown").toLowerCase().replace(/\s+/g, "-")}`}>
          {getStatusLabel(referral.status)}
        </span>
      </div>

      <div className="timeline-track" role="list">
        {steps.map((step) => {
          const completed = step.state === "recorded";
          const current = step.state === "current";
          const detail = completed ? formatReferralDateTime(step.timestamp)
            : step.state === "invalid" ? "Invalid date"
            : step.state === "unrecorded" ? "Not recorded"
            : "Awaiting update";

          return (
            <div
              className={`timeline-step ${completed ? "is-complete" : current ? "is-current" : "is-pending"}`}
              role="listitem"
              aria-current={current ? "step" : undefined}
              key={step.key}
            >
              <span className="timeline-dot" aria-hidden="true">
                {completed ? "✓" : ""}
              </span>
              <div className="timeline-content">
                <strong>{step.label}</strong>
                <span>{detail}</span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
