import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useLanguage } from "../../lib/i18n.jsx";
import { facilityDirectory } from "../../lib/facilityDirectory.js";
import { supabase } from "../../lib/supabase.js";
import { registerClinicalDraft } from "../../lib/clinicalDraftNavigation.js";
import { monitorQueuedReferral, checkQueuedAccount, transientProfileFailure } from "../../lib/reconnectQueue.js";
import EncryptedDraftPanel from "../EncryptedDraftPanel.jsx";
import { restoreDraftWithFiles, serializeDraftInvestigations, snapshotSubmittedDraft, clearConfirmedDraft } from "../../lib/encryptedDrafts.js";
import { createReferralOnce } from "../../lib/referralSubmission.js";
import { initialInvestigationRecords, uploadInitialInvestigationFiles } from "../../lib/investigationUpdates.js";
import { getLegacyDiagnosisStatus } from "../../lib/diagnosisRecords.js";
import { validateInvestigationFile } from "../../lib/investigationAttachments.js";
import { formatPatientAge, normalizePatientAgeToMonths } from "../../lib/referralLabels.js";
import { getInvestigationResultConfig, getInvestigationResultLabel, PrintReferralSheet, printReferralForm } from "./ReferralDetails.jsx";

const atomicInvestigationUpdatesEnabled = import.meta.env.VITE_ATOMIC_INVESTIGATIONS_ENABLED === "true" ||
  (import.meta.env.VITE_ATOMIC_INVESTIGATIONS_ENABLED == null && import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, "") === "https://rcskuzmvyugbanygizri.supabase.co");

/* =========================================================
   NEW REFERRAL FORM
   ========================================================= */
/* =========================================================
   REFLINK DIAGNOSIS CATALOGUE
   ========================================================= */

const DIAGNOSIS_CATEGORIES = {
  "Maternal & Obstetric": [
    "Complicated labour",
    "Prolonged labour",
    "Obstructed labour",
    "Breech presentation",
    "Malpresentation",
    "Transverse lie",
    "Eclampsia",
    "Pre-eclampsia",
    "Pregnancy-induced hypertension",
    "Antepartum haemorrhage",
    "Postpartum haemorrhage",
    "Retained placenta",
    "Placenta previa",
    "Placental abruption",
    "Ruptured uterus",
    "Maternal sepsis",
    "Severe anaemia in pregnancy",
    "Multiple pregnancy",
    "Preterm labour",
    "Premature rupture of membranes",
    "Miscarriage",
    "Ectopic pregnancy",
    "Other obstetric condition",
  ],

  "Neonatal": [
    "Birth asphyxia",
    "Neonatal sepsis",
    "Neonatal jaundice",
    "Prematurity",
    "Low birth weight",
    "Respiratory distress",
    "Neonatal convulsion",
    "Other neonatal condition",
  ],

  "Paediatric": [
    "Severe acute malnutrition",
    "Moderate acute malnutrition",
    "Pneumonia",
    "Severe pneumonia",
    "Malaria",
    "Severe malaria",
    "Diarrhoeal disease",
    "Dehydration",
    "Febrile illness",
    "Convulsion",
    "Meningitis",
    "Anaemia",
    "Other paediatric condition",
  ],

  "Infectious Diseases": [
    "Malaria",
    "Severe malaria",
    "Tuberculosis",
    "Pneumonia",
    "Sepsis",
    "Meningitis",
    "Typhoid fever",
    "Cholera",
    "Measles",
    "Other infectious disease",
  ],

  "Medical": [
    "Hypertension",
    "Hypertensive emergency",
    "Diabetes mellitus",
    "Severe anaemia",
    "Heart failure",
    "Stroke",
    "Asthma",
    "Chronic obstructive pulmonary disease",
    "Acute kidney injury",
    "Chronic kidney disease",
    "Sepsis",
    "Other medical condition",
  ],

  "Surgical": [
    "Acute abdomen",
    "Appendicitis",
    "Intestinal obstruction",
    "Perforation",
    "Complicated hernia",
    "Abscess",
    "Wound complication",
    "Other surgical condition",
  ],

  "Emergency & Trauma": [
    "Road traffic injury",
    "Head injury",
    "Fracture",
    "Burns",
    "Severe bleeding",
    "Poisoning",
    "Snake bite",
    "Other emergency condition",
  ],

  "Other": [
    "Diagnosis not established",
    "Other condition",
  ],
};
/* =========================================================
   REFLINK INVESTIGATION CATALOGUE
   ========================================================= */

const INVESTIGATION_CATEGORIES = {
  "Point-of-Care / Bedside": [
    "Temperature",
    "Blood pressure",
    "Pulse rate",
    "Respiratory rate",
    "Oxygen saturation (SpO₂)",
    "Blood glucose",
    "Malaria RDT",
    "Pregnancy test",
    "Urinalysis",
  ],

  "Haematology": [
    "Full blood count (FBC)",
    "Haemoglobin / PCV",
    "White blood cell count",
    "Platelet count",
    "Blood group",
    "Cross-match",
    "Sickle cell test",
  ],

  "Chemistry": [
    "Urea",
    "Electrolytes",
    "Creatinine",
    "Liver function test",
    "Serum glucose",
  ],

  "Microbiology / Infectious Disease": [
    "Malaria microscopy",
    "Blood culture",
    "Urine microscopy/culture",
    "Stool microscopy",
    "Sputum examination",
    "TB investigation",
    "HIV test",
    "Hepatitis B test",
    "Hepatitis C test",
  ],

  "Obstetric / Maternal": [
    "Obstetric ultrasound",
    "Pregnancy test",
    "Fetal heart rate assessment",
    "Urinalysis",
    "Haemoglobin / PCV",
    "Blood group",
    "Cross-match",
  ],

  "Imaging": [
    "Ultrasound",
    "X-ray",
    "CT scan",
    "MRI",
  ],

  "Other": [
    "Other investigation",
    "No investigation performed",
  ],
};
function InvestigationResultEditor({ item, onChange, onFileChange }) {
  const [fileError, setFileError] = useState("");
  const config = getInvestigationResultConfig(item?.investigation);
  return (
    <div className="referral-investigation-result-editor">
      <select value={item.result_status || "pending"} onChange={(e) => onChange({ result_status: e.target.value })}>
        {config.statuses.map((status) => <option key={status} value={status}>{getInvestigationResultLabel(status)}</option>)}
      </select>
      {config.type === "quantitative" ? <>
        <input value={item.result_value || ""} onChange={(e) => onChange({ result_value: e.target.value })} placeholder="Result value" />
        <input value={item.result_unit || ""} onChange={(e) => onChange({ result_unit: e.target.value })} placeholder="Unit" />
        <input value={item.reference_range || ""} onChange={(e) => onChange({ reference_range: e.target.value })} placeholder="Lab reference range" />
      </> : <textarea value={item.result_value || ""} onChange={(e) => onChange({ result_value: e.target.value })} placeholder={config.type === "panel" ? "Structured panel findings" : "Result/report detail"} rows={2} />}
      <div className="result-picker">
        {!item.result_file && <label>Attach result for {item.investigation}
          <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,text/plain,text/csv"
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              try { validateInvestigationFile(file); }
              catch (error) { setFileError(error.message); return; }
              setFileError("");
              onFileChange(file);
            }} />
        </label>}
        {fileError && <p role="alert">{fileError}</p>}
        {item.result_file && <div role="status">Ready to upload with referral · {item.result_file.name} ({Math.ceil(item.result_file.size / 1024)} KiB)
          <button type="button" className="secondary-button" onClick={() => {setFileError("");onChange({ result_file:null, result_file_name:"", result_file_type:"", result_file_size:null });}}>Remove file</button>
        </div>}
        {!atomicInvestigationUpdatesEnabled && <p role="alert">Online document uploads are disabled in this environment. Keep the originals.</p>}
      </div>
    </div>
  );
}

export default function NewReferralForm({ onBack, ownerId, referringFacilityId }) {
  const { t } = useLanguage();
  const clientSubmissionId = useRef(crypto.randomUUID());
  const entry = useRef(null);
  const [ticket, setTicket] = useState(null);
  const [sealing, setSealing] = useState(false);
  const submissionInFlight = useRef(false);
  const [fromDeviceDraft, setFromDeviceDraft] = useState(false);

  const [form, setForm] = useState({
  patient_identifier: "",
  patient_age_months: "",
  patient_age_unit: "years",
  patient_sex: "",

  // NEW PATIENT CONTACT INFORMATION
  patient_phone: "",
  patient_address: "",

  // NEW RELATIVE / CAREGIVER INFORMATION
  relative_name: "",
  relative_relationship: "",
  relative_phone: "",

  // CLINICAL INFORMATION
  chief_complaint: "",
  clinical_summary: "",
  physical_findings: "",

  // DIAGNOSIS
diagnosis_status: "",
diagnosis_category: "",
provisional_diagnosis: "",

  // INVESTIGATIONS
  investigation_category: "",
  investigations: "",

  // KEEPING TREATMENT AS CURRENT FREE-TEXT FIELD
  treatment_given: "",

  // REFERRAL
  referral_reason: "",
  urgency: "routine",
  receiving_facility_id: "",
});

  const [facilities, setFacilities] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Multiple diagnosis entries: each diagnosis carries its own status and category.
  const [diagnosisEntries, setDiagnosisEntries] = useState([]);
  const [diagnosisDraft, setDiagnosisDraft] = useState({
    status: "",
    category: "",
    diagnosis: "",
  });

  // Multiple investigation categories and investigations.
  const [selectedInvestigationCategories, setSelectedInvestigationCategories] =
    useState([]);
  const [selectedInvestigations, setSelectedInvestigations] = useState([]);
  const savedPrint = useRef(null);
  const [printDraft, setPrintDraft] = useState(null);
  const [savedReferralInfo, setSavedReferralInfo] = useState(null);
  const hasUnsavedReferral = Object.entries(form).some(([field, value]) =>
    !["patient_age_unit", "urgency"].includes(field) && String(value ?? "").trim() !== ""
  ) || form.urgency !== "routine" || Object.values(diagnosisDraft).some((value) => String(value).trim() !== "")
    || diagnosisEntries.length > 0 || selectedInvestigations.length > 0 || selectedInvestigationCategories.length > 0;
  useEffect(() => registerClinicalDraft(window, () => hasUnsavedReferral || loading), [hasUnsavedReferral, loading]);


  useEffect(() => {
    loadFacilities();
  }, []);

  const loadFacilities = async () => {

    const { data, error } = await supabase
      .from("facilities")
      .select(
        "id, name, facility_type, state, lga, ward, is_active"
      )
      .eq("is_active", true)
      .order("name");

    console.log(
      "FACILITIES FROM SUPABASE:",
      data
    );

    console.log(
      "FACILITIES ERROR:",
      error
    );

    if (error) {
      setError(
        "Unable to load receiving facilities."
      );

      console.error(error);
      return;
    }

    setFacilities(data || []);
  };

  const handleChange = (e) => {

    const {
      name,
      value,
    } = e.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  };


  const addDiagnosisEntry = () => {
    const { status, category, diagnosis } = diagnosisDraft;

    if (!status || !category || !diagnosis) {
      setError(
        "Select a diagnosis status, diagnosis category and diagnosis before adding it."
      );
      return;
    }

    const duplicate = diagnosisEntries.some(
      (item) =>
        item.status === status &&
        item.category === category &&
        item.diagnosis === diagnosis
    );

    if (duplicate) {
      setError("That diagnosis has already been added.");
      return;
    }

    setDiagnosisEntries((previous) => [
      ...previous,
      {
        status,
        category,
        diagnosis,
      },
    ]);

    setDiagnosisDraft({
      status: "",
      category: "",
      diagnosis: "",
    });

    setError("");
  };

  const removeDiagnosisEntry = (index) => {
    setDiagnosisEntries((previous) =>
      previous.filter((_, itemIndex) => itemIndex !== index)
    );
  };

  const toggleInvestigationCategory = (category) => {
    setSelectedInvestigationCategories((previous) => {
      const exists = previous.includes(category);

      if (exists) {
        setSelectedInvestigations((items) =>
          items.filter((item) => item.category !== category)
        );

        return previous.filter((item) => item !== category);
      }

      return [...previous, category];
    });
  };

  const toggleInvestigation = (category, investigation) => {
    setSelectedInvestigations((previous) => {
      const exists = previous.some(
        (item) =>
          item.category === category &&
          item.investigation === investigation
      );

      if (exists) {
        return previous.filter(
          (item) =>
            !(
              item.category === category &&
              item.investigation === investigation
            )
        );
      }

      return [
        ...previous,
        {
          category,
          investigation,
          result_status: "pending",
          result_value: "",
          result_unit: "",
          reference_range: "",
          interpretation: "",
          result_notes: "",
          result_file_path: "",
          result_file_name: "",
          result_file_type: "",
          result_file_size: null,
        },
      ];
    });
  };

  const updateInvestigationResult = (index, patch) => {
    setSelectedInvestigations((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  };

  const handleInvestigationFileSelection = (index, file) => {
    if (!file) return;
    try { validateInvestigationFile(file); }
    catch (error) { setError(error.message); return; }
    updateInvestigationResult(index, { result_file: file, result_file_name: file.name, result_file_type: file.type, result_file_size: file.size });
    setError("");
  };

  const printDraftReferral = () => {
    const draftReferral = {
      referral_number: "DRAFT REFERRAL",
      referring_facility: facilities.find((facility) => facility.id === referringFacilityId),
      receiving_facility: facilities.find((facility) => facility.id === form.receiving_facility_id),
      patient_identifier: form.patient_identifier,
      patient_age_months: normalizePatientAgeToMonths(
        form.patient_age_months,
        form.patient_age_unit
      ),
      patient_sex: form.patient_sex,
      patient_phone: form.patient_phone,
      patient_address: form.patient_address,
      relative_name: form.relative_name,
      relative_relationship: form.relative_relationship,
      relative_phone: form.relative_phone,
      chief_complaint: form.chief_complaint,
      clinical_summary: form.clinical_summary,
      physical_findings: form.physical_findings,
      diagnosis_records: diagnosisEntries,
      investigation_categories: selectedInvestigationCategories,
      investigation_records: selectedInvestigations,
      treatment_given: form.treatment_given,
      referral_reason: form.referral_reason,
      urgency: form.urgency,
      status: "draft",
      created_at: new Date().toISOString(),
    };

    flushSync(() => setPrintDraft(draftReferral));
    void printReferralForm();
  };

  const generateReferralNumber = () => {

    const year =
      new Date().getFullYear();

    const randomPart =
      Math.floor(
        100000 +
        Math.random() * 900000
      );

    return `RF-${year}-${randomPart}`;
  };

  const prepareQueue = () => {
    if (!ownerId || !referringFacilityId || submissionInFlight.current || ticket) return false;
    if (!entry.current.reportValidity()) return false;
    if (Object.values(diagnosisDraft).some(Boolean)) {
      setError("Add or clear the unfinished diagnosis before queuing.");
      return false;
    }
    if (!window.confirm("Send this referral automatically when online? If already connected, sending starts now.")) return false;
    submissionInFlight.current = true;
    setError("");
    setMessage("");
    setSavedReferralInfo(null);
    setSealing(true);
    return true;
  };

  const finishQueue = (saved) => {
    submissionInFlight.current = false;
    setSealing(false);
    if (saved) {
      setFromDeviceDraft(true);
      setTicket({...saved, owner:ownerId, facility:referringFacilityId, id:clientSubmissionId.current});
    }
  };

  const handleSubmit = async (e, current) => {

    e?.preventDefault();
    if (ticket && !current) return;
    if (submissionInFlight.current) return;
    submissionInFlight.current = true;

    setError("");
    setSavedReferralInfo(null);
    setPrintDraft(null);
    setMessage("");
    setLoading(true);

    let retry = false;
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        if (ticket) { retry = true; return "retry"; }
        throw new Error("Device is offline. Keep this form open or use Print Draft for the paper handoff. Submit when connected.");
      }


      const {
        data: {
          user,
        },
        error: userError,
      } = await supabase.auth.getUser();

      if (ticket && userError?.name === "AuthRetryableFetchError") {
        retry = true;
        return "retry";
      }
      if (userError && userError.status !== 401 && userError.status !== 403 && userError.name !== "AuthSessionMissingError") {
        throw new Error(
          "REFLINK could not verify your sign-in. Keep this form open, check your connection and try again. No referral was submitted."
        );
      }

      if (userError || !user) {
        throw new Error(
          "Your session has expired. Please sign in again."
        );
      }

      const {
        data: profile,
        error: profileError,
        status: profileStatus,
      } = await supabase
        .from("profiles")
        .select(
          "id, facility_id, role"
        )
        .eq("id", user.id)
        .single();

      if (ticket && profileError && transientProfileFailure(profileStatus)) {
        retry = true;
        return "retry";
      }
      if (
        profileError ||
        !profile
      ) {
        throw new Error(
          "Your REFLINK profile could not be found."
        );
      }

      if (!profile.facility_id) {
        throw new Error(
          "Your account has not been assigned to a healthcare facility yet."
        );
      }

      if (ticket) {
        checkQueuedAccount(ticket, user, profile);
        if (!current() || ticket.id !== clientSubmissionId.current) {
          throw new Error("Sending stopped. Review the saved draft before retrying.");
        }
      }
      const referralNumber =
        generateReferralNumber();

      const referralPayload = {
  referral_number:
    referralNumber,

  patient_identifier:
    form.patient_identifier,

  patient_age_months:
    normalizePatientAgeToMonths(
      form.patient_age_months,
      form.patient_age_unit
    ),

  patient_sex:
    form.patient_sex ||
    null,


  // NEW PATIENT CONTACT INFORMATION
  patient_phone:
    form.patient_phone?.trim() ||
    null,

  patient_address:
    form.patient_address?.trim() ||
    null,

  // NEW RELATIVE / CAREGIVER INFORMATION
  relative_name:
    form.relative_name?.trim() ||
    null,

  relative_relationship:
    form.relative_relationship ||
    null,

  relative_phone:
    form.relative_phone?.trim() ||
    null,

  chief_complaint:
    form.chief_complaint ||
    null,

  clinical_summary:
    form.clinical_summary ||
    null,

  physical_findings:
    form.physical_findings ||
    null,

  // MULTIPLE DIAGNOSES
  diagnosis_records:
    diagnosisEntries,

  // Keep legacy fields populated for compatibility with existing records/views.
  diagnosis_status:
    getLegacyDiagnosisStatus(diagnosisEntries),

  diagnosis_category:
    [...new Set(diagnosisEntries.map((item) => item.category))]
      .join(", ") || null,

  provisional_diagnosis:
    diagnosisEntries
      .map(
        (item) =>
          `${item.status}: ${item.diagnosis}`
      )
      .join(" • ") || null,

  // MULTIPLE INVESTIGATIONS
  investigation_categories:
    selectedInvestigationCategories,

  investigation_records:
    initialInvestigationRecords(selectedInvestigations),

  investigations:
    selectedInvestigations
      .map(
        (item) =>
          `${item.investigation} (${item.category})`
      )
      .join(" • ") || null,

  // KEEP THIS AS IT CURRENTLY WORKS
  treatment_given:
    form.treatment_given ||
    null,

        referral_reason:
          form.referral_reason ||
          null,

        urgency:
          form.urgency ||
          "routine",

        referring_facility_id:
          profile.facility_id,

        receiving_facility_id:
          form.receiving_facility_id,

        referring_user_id:
          user.id,

        status:
          "sent",
      };

      let draftSnapshot = [];
      try {
        if (ownerId === user.id) draftSnapshot = snapshotSubmittedDraft(localStorage, ownerId, clientSubmissionId.current);
      } catch { /* Storage failure must not prevent referral submission. */ }
      const insertedReferral = await createReferralOnce(
        supabase, referralPayload, clientSubmissionId.current, fromDeviceDraft, current
      );

      // Referral is already persisted at this point. A failed optional
      // attachment upload must not be reported as a failed referral.
      let attachmentWarning = "";
      let savedInvestigationRecords = initialInvestigationRecords(selectedInvestigations);
      try {
        savedInvestigationRecords = await uploadInitialInvestigationFiles(
          supabase, insertedReferral.id, selectedInvestigations,
          savedInvestigationRecords, atomicInvestigationUpdatesEnabled
        );
      } catch (attachmentError) {
        if (Array.isArray(attachmentError.confirmedRecords)) savedInvestigationRecords = attachmentError.confirmedRecords;
        attachmentWarning = attachmentError.message === "INVESTIGATION_SERVICE_UNAVAILABLE"
          ? " Investigation attachments were not uploaded because the verified attachment service is unavailable. Preserve the original documents and follow the facility referral procedure."
          : " Attachment registration could not be fully confirmed. The referral remains saved. Keep the originals. While the referral is still sent, reopen it and select the same file for the missing investigation document.";
      }

      const referringFacility = facilities.find(
        (facility) => facility.id === profile.facility_id
      );
      const receivingFacility = facilities.find(
        (facility) => facility.id === form.receiving_facility_id
      );

      const savedReferral = {
        ...referralPayload,
        investigation_records: savedInvestigationRecords,
        referral_number: referralNumber,
        created_at: new Date().toISOString(),
        referring_facility_name: referringFacility?.name || "Not recorded",
        receiving_facility_name: receivingFacility?.name || "Not recorded",
      };

      setSavedReferralInfo({
        referralNumber,
        patientIdentifier: form.patient_identifier,
      });
      savedPrint.current = savedReferral;
      setPrintDraft(savedReferral);

      if (!attachmentWarning) {
        try { clearConfirmedDraft(localStorage, draftSnapshot); }
        catch { attachmentWarning = " Referral saved; remove the remaining device draft manually."; }
      }
      setMessage(
        `Referral saved. REFLINK ID: ${referralNumber}.${attachmentWarning}`
      );

      setForm({
  patient_identifier: "",
  patient_age_months: "",
  patient_age_unit: "years",
  patient_sex: "",

  patient_phone: "",
  patient_address: "",

  relative_name: "",
  relative_relationship: "",
  relative_phone: "",

  chief_complaint: "",
  clinical_summary: "",
  physical_findings: "",

  diagnosis_status: "",
  diagnosis_category: "",
  provisional_diagnosis: "",

  investigation_category: "",
  investigations: "",
  treatment_given: "",

  referral_reason: "",
  urgency: "routine",
  receiving_facility_id: "",
});

      clientSubmissionId.current = crypto.randomUUID();
      setFromDeviceDraft(false);
      for (const group of entry.current?.querySelectorAll("details.referral-extra") ?? []) group.open = false;
      setDiagnosisEntries([]);
      setDiagnosisDraft({
        status: "",
        category: "",
        diagnosis: "",
      });
      setSelectedInvestigationCategories([]);
      setSelectedInvestigations([]);

    } catch (err) {



      setError(
        err.message ||
        "Unable to create referral."
      );

    } finally {

      submissionInFlight.current = false;
      setLoading(false);
      if (ticket && !retry) setTicket(null);

    }
  };

  useEffect(() => {
    if (!ticket) return;
    const pause = () => {
      setTicket(null);
      setError("Automatic sending stopped. The draft changed, expired or became unavailable. Check the referral list before retrying.");
    };
    if (ticket.owner !== ownerId || ticket.facility !== referringFacilityId) {
      pause();
      return;
    }
    // Capture the reviewed form once. Loading updates must never restart the sender.
    return monitorQueuedReferral(window, ticket, current => handleSubmit(null, current), pause);
  }, [ticket, ownerId, referringFacilityId]);

  return (
    <div className="dashboard-card referral-form-card">

      <div className="form-header">

        <div>

          <span className="eyebrow">
            DIGITAL REFERRAL
          </span>

          <h2>
          {t("newReferral")}
          </h2>

          <p>
            Fields marked * are required.
          </p>

        </div>

        <div className="form-header-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={printDraftReferral}
          >
            🖨 Print Draft
          </button>

          <button
            type="button"
            className="back-button" data-leave-clinical-workspace
            onClick={onBack}
          >
            ← {t("back")}
          </button>
        </div>

      </div>

      {message && (
        <div className="success-message referral-save-success" role="status">
          <div>
            <strong>{message}</strong>
            {savedReferralInfo && (
              <span className="saved-referral-id-line">
                Patient: {savedReferralInfo.patientIdentifier || "Not recorded"}
                <br />
                REFLINK ID: <strong>{savedReferralInfo.referralNumber}</strong>
              </span>
            )}
          </div>

          {savedReferralInfo && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                flushSync(() => setPrintDraft(savedPrint.current));
                void printReferralForm();
              }}
            >
              🖨 Print Saved Form
            </button>
          )}
        </div>
      )}

      {error && (
        <div className="login-error" role="alert">
          {error}
        </div>
      )}

      {import.meta.env.VITE_ENCRYPTED_DRAFTS_ENABLED !== "false" && <details className="referral-extra">
        <summary>Offline referral · Save, restore or queue</summary>
        <EncryptedDraftPanel
        ownerId={ownerId} draftId={clientSubmissionId.current} disabled={loading || sealing || !!ticket}
        prepareQueue={prepareQueue} finishQueue={finishQueue}
        getDraft={async () => ({
          form, clientSubmissionId: clientSubmissionId.current, diagnosisEntries,
          categories: selectedInvestigationCategories,
          investigations: await serializeDraftInvestigations(selectedInvestigations),
        })}
        restoreDraft={async (data) => {
          const restored = await restoreDraftWithFiles(data, form);
          setForm(restored.form);
          setDiagnosisDraft({status:"",category:"",diagnosis:""});
          setDiagnosisEntries(restored.diagnosisEntries);
          for (const group of entry.current?.querySelectorAll("details.referral-extra") ?? []) group.open = true;
          setSelectedInvestigationCategories(restored.categories);
          setSelectedInvestigations(restored.investigations);
          clientSubmissionId.current = restored.clientSubmissionId;
          setFromDeviceDraft(true);
          setError(""); setMessage(""); setSavedReferralInfo(null); setPrintDraft(null);
        }}
      />
      </details>}

      {ticket && <section className="dashboard-card">
        <p role="status">{loading ? "Sending referral. Awaiting confirmation…" : "Queued on this device. Delivery is unconfirmed. Connection checks retry automatically. Keep this form open. For urgent care, follow your facility’s offline procedure."}</p>
        <button type="button" className="secondary-button" disabled={loading} onClick={() => {
          setTicket(null);
          setMessage("Automatic sending paused. Your encrypted draft remains on this device.");
        }}>Pause automatic sending</button>
      </section>}
      <form ref={entry} inert={!!ticket || sealing || loading} className="clinical-entry" onSubmit={handleSubmit}>

        <h3>
          {t("patientInformation")}
        </h3>

        <label htmlFor="entry-patient_identifier">Patient Identifier *</label>

        <input
          id="entry-patient_identifier" name="patient_identifier"
          value={form.patient_identifier}
          onChange={handleChange}
          placeholder="e.g. PT-001"
          required
        />

        <div className="referral-pair">

          <div>

            <label htmlFor="new-referral-patient_age_months">Patient Age *</label>
            <div className="age-input-row">
              <input
                type="number"
                id="new-referral-patient_age_months"
                required
                name="patient_age_months"
                value={form.patient_age_months}
                onChange={handleChange}
                min="0"
                step="1"
                placeholder={form.patient_age_unit === "months" ? "e.g. 8" : "e.g. 22"}
                aria-label="Patient age value"
              />
              <select
                name="patient_age_unit"
                value={form.patient_age_unit}
                onChange={handleChange}
                aria-label="Patient age unit"
              >
                <option value="months">Months</option>
                <option value="years">Years</option>
              </select>
            </div>
            <div className="form-help-text">
              Use months for infants and young children.
            </div>
            <div className="form-help-text age-normalized-preview">
              {form.patient_age_months !== ""
                ? `Recorded as: ${formatPatientAge(normalizePatientAgeToMonths(form.patient_age_months, form.patient_age_unit))}`
                : "Recorded age will appear here."}
            </div>

          </div>

          <div>

            <label htmlFor="new-referral-patient_sex">Sex *</label>

            <select
              id="new-referral-patient_sex"
                required
                name="patient_sex"
              value={form.patient_sex}
              onChange={handleChange}
            >

              <option value="">
                Select sex
              </option>

              <option value="male">
                Male
              </option>

              <option value="female">
                Female
              </option>

              <option value="other">
                Other
              </option>

            </select>

          </div>

        </div>

        <details className="referral-extra">
          <summary>Patient and caregiver contacts{[form.patient_phone, form.patient_address, form.relative_name, form.relative_relationship, form.relative_phone].some(Boolean) && " · Added"}</summary>
            <div className="form-group">
  <label htmlFor="patient_phone">
    Patient Phone Number
  </label>

  <input
    id="patient_phone"
    type="tel"
    name="patient_phone"
    value={form.patient_phone}
    onChange={handleChange}
    placeholder="e.g. 08012345678"
  />
</div>

<div className="form-group">
  <label htmlFor="patient_address">
    Patient Address
  </label>

  <textarea
    id="patient_address"
    name="patient_address"
    value={form.patient_address}
    onChange={handleChange}
    rows={2}
    placeholder="Enter patient's address"
  />
</div>

<div className="form-section">
  <h4>Relative / Caregiver Information</h4>

  <div className="form-group">
    <label htmlFor="relative_name">
      Relative / Caregiver Name
    </label>

    <input
      id="relative_name"
      type="text"
      name="relative_name"
      value={form.relative_name}
      onChange={handleChange}
      placeholder="Enter name"
    />
  </div>

  <div className="form-group">
    <label htmlFor="relative_relationship">
      Relationship to Patient
    </label>

    <select
      id="relative_relationship"
      name="relative_relationship"
      value={form.relative_relationship}
      onChange={handleChange}
    >
      <option value="">Select relationship</option>
      <option value="parent">Parent</option>
      <option value="spouse">Spouse</option>
      <option value="child">Child</option>
      <option value="sibling">Sibling</option>
      <option value="guardian">Guardian</option>
      <option value="other">Other</option>
    </select>
  </div>

  <div className="form-group">
    <label htmlFor="relative_phone">
      Relative / Caregiver Phone Number
    </label>

    <input
      id="relative_phone"
      type="tel"
      name="relative_phone"
      value={form.relative_phone}
      onChange={handleChange}
      placeholder="e.g. 08012345678"
    />
  </div>
</div>

        </details>

        <h3>{t("referralInformation")}</h3>
        <div className="referral-pair">
          <div>
            <label htmlFor="entry-urgency">Urgency *</label>

            <select
              id="entry-urgency" name="urgency"
              value={form.urgency}
              onChange={handleChange}
              required
            >

              <option value="routine">
                Routine
              </option>

              <option value="urgent">
                Urgent
              </option>

              <option value="emergency">
                Emergency
              </option>

            </select>
          </div>
          <div>
            <label htmlFor="entry-receiving_facility_id">Receiving Facility *</label>

            <select
              id="entry-receiving_facility_id" name="receiving_facility_id"
              value={form.receiving_facility_id}
              onChange={handleChange}
              required
            >

              <option value="">
                Select receiving facility
              </option>

              {facilityDirectory(facilities).map(facility => (
                <option key={facility.id || [facility.state,facility.lga,facility.ward,facility.name].join("|")}
                  value={facility.id || ""} disabled={!facility.id}>
                  {[facility.state, facility.lga, facility.ward, facility.name, facility.facility_type].filter(Boolean).join(" · ")}
                  {!facility.id && " — unavailable for referral"}
                </option>
              ))}

            </select>
          </div>
        </div>

        <h3>
          {t("clinicalInformation")}
        </h3>

        <div className="referral-pair">
          <div>
            <label htmlFor="new-referral-chief_complaint">Chief Complaint *</label>

            <textarea
              id="new-referral-chief_complaint"
                    required
                    name="chief_complaint"
              value={form.chief_complaint}
              onChange={handleChange}
              placeholder="Main presenting complaint"
            />
          </div>
          <div>
            <label htmlFor="entry-referral_reason">Reason for Referral</label>

            <textarea
              id="entry-referral_reason" name="referral_reason"
              value={form.referral_reason}
              onChange={handleChange}
              placeholder="Why is the patient being referred?"
            />
          </div>
        </div>
        <div className="referral-pair">
          <div>
            <label htmlFor="new-referral-physical_findings">Physical Findings {form.urgency === "emergency" && "*"}</label>

            <textarea
              id="new-referral-physical_findings"
                    required={form.urgency === "emergency"}
                    name="physical_findings"
              value={form.physical_findings}
              onChange={handleChange}
              placeholder="Relevant examination findings"
            />
          </div>
          <div>
            <label htmlFor="entry-treatment_given">Treatment Given</label>

            <textarea
              id="entry-treatment_given" name="treatment_given"
              value={form.treatment_given}
              onChange={handleChange}
              placeholder="Treatment already provided"
            />
          </div>
        </div>
        <label htmlFor="entry-clinical_summary">Clinical Summary</label>

        <textarea
          id="entry-clinical_summary" name="clinical_summary"
          value={form.clinical_summary}
          onChange={handleChange}
          placeholder="Brief clinical history and relevant information"
        />


        <details className="referral-extra">
          <summary>Diagnoses{diagnosisEntries.length > 0 && " · " + diagnosisEntries.length + " added"}{Object.values(diagnosisDraft).some(Boolean) && " · Unfinished entry"}</summary>
      <div className="form-section clinical-selection-section">
        <div className="section-heading-inline">
          <div>

            <p>
              Add as many suspected, provisional or confirmed diagnoses as clinically appropriate.
              Each diagnosis keeps its own status and category.
            </p>
          </div>
        </div>

        <div className="clinical-entry-grid">
          <div className="form-group">
            <label htmlFor="diagnosis_status">
              Diagnosis Status
            </label>

            <select
              id="diagnosis_status"
              value={diagnosisDraft.status}
              onChange={(e) =>
                setDiagnosisDraft((previous) => ({
                  ...previous,
                  status: e.target.value,
                }))
              }
            >
              <option value="">Select status</option>
              <option value="suspected">Suspected</option>
              <option value="provisional">Provisional</option>
              <option value="confirmed">Confirmed</option>
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="diagnosis_category">
              Diagnosis Category
            </label>

            <select
              id="diagnosis_category"
              value={diagnosisDraft.category}
              onChange={(e) =>
                setDiagnosisDraft((previous) => ({
                  ...previous,
                  category: e.target.value,
                  diagnosis: "",
                }))
              }
            >
              <option value="">Select category</option>

              {Object.keys(DIAGNOSIS_CATEGORIES).map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="provisional_diagnosis">
              Diagnosis
            </label>

            <select
              id="provisional_diagnosis"
              value={diagnosisDraft.diagnosis}
              onChange={(e) =>
                setDiagnosisDraft((previous) => ({
                  ...previous,
                  diagnosis: e.target.value,
                }))
              }
              disabled={!diagnosisDraft.category}
            >
              <option value="">
                {diagnosisDraft.category
                  ? "Select diagnosis"
                  : "Select category first"}
              </option>

              {diagnosisDraft.category &&
                DIAGNOSIS_CATEGORIES[diagnosisDraft.category]?.map(
                  (diagnosis) => (
                    <option key={diagnosis} value={diagnosis}>
                      {diagnosis}
                    </option>
                  )
                )}
            </select>
          </div>

          <div className="form-group clinical-entry-action">
            <label>&nbsp;</label>

            <button
              type="button"
              className="primary-button"
              onClick={addDiagnosisEntry}
            >
              + Add Diagnosis
            </button>
          </div>
        </div>

        <div className="selection-help">
          You can add multiple diagnoses with different statuses. For example:
          <strong> Confirmed malaria</strong>,
          <strong> Provisional pneumonia</strong>, and
          <strong> Suspected sepsis</strong>.
        </div>

        {diagnosisEntries.length > 0 ? (
          <div className="clinical-selection-list">
            {diagnosisEntries.map((item, index) => (
              <div className="clinical-selection-item" key={`${item.status}-${item.category}-${item.diagnosis}-${index}`}>
                <div>
                  <span className={`clinical-status-pill status-${item.status}`}>
                    {item.status}
                  </span>
                  <strong>{item.diagnosis}</strong>
                  <small>{item.category}</small>
                </div>

                <button
                  type="button"
                  className="remove-selection-button"
                  onClick={() => removeDiagnosisEntry(index)}
                  aria-label={`Remove ${item.diagnosis}`}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-selection-state">
            No diagnoses added yet.
          </div>
        )}
      </div>


        </details>
        <details className="referral-extra">
          <summary>Investigations and result attachments{selectedInvestigations.length > 0 && " · " + selectedInvestigations.length + " selected"}{selectedInvestigations.some(item => item.result_file) && " · Files added"}</summary>
      <div className="form-section clinical-selection-section">
        <div className="section-heading-inline">
          <div>

            <p>
              Select a category, then a test. Attach its result below the test list. Online submission accepts PDF, JPG, PNG, WebP, TXT or CSV up to 10 MB per test. Encrypted drafts allow 64 KiB total.
            </p>
          </div>
        </div>

        <div className="multi-selection-group">
          <label>Investigation Categories</label>

          <div className="checkbox-grid">
            {Object.keys(INVESTIGATION_CATEGORIES).map((category) => (
              <label
                key={category}
                className={`selection-checkbox ${
                  selectedInvestigationCategories.includes(category)
                    ? "is-selected"
                    : ""
                }`}
              >
                <input
                  type="checkbox"
                  checked={selectedInvestigationCategories.includes(category)}
                  onChange={() => toggleInvestigationCategory(category)}
                />
                <span>{category}</span>
              </label>
            ))}
          </div>
        </div>

        {selectedInvestigationCategories.length > 0 ? (
          <div className="investigation-options-grid">
            {selectedInvestigationCategories.map((category) => (
              <div className="investigation-category-panel" key={category}>
                <div className="investigation-category-header">
                  <strong>{category}</strong>
                  <span>
                    {
                      selectedInvestigations.filter(
                        (item) => item.category === category
                      ).length
                    } selected
                  </span>
                </div>

                <div className="checkbox-list">
                  {INVESTIGATION_CATEGORIES[category]?.map(
                    (investigation) => {
                      const checked = selectedInvestigations.some(
                        (item) =>
                          item.category === category &&
                          item.investigation === investigation
                      );

                      return (
                        <label
                          key={investigation}
                          className={`selection-checkbox ${
                            checked ? "is-selected" : ""
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              toggleInvestigation(
                                category,
                                investigation
                              )
                            }
                          />
                          <span>{investigation}</span>
                        </label>
                      );
                    }
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-selection-state">
            Select one or more investigation categories to display their investigations.
          </div>
        )}

        {selectedInvestigations.length > 0 && (
          <div className="selected-summary">
            <strong>
              {selectedInvestigations.length} investigation(s) selected
            </strong>

            <div className="referral-investigation-edit-list">
              {selectedInvestigations.map((item, index) => (
                <div
                  className="referral-investigation-edit-row"
                  key={`${item.category}-${item.investigation}-${index}`}
                >
                  <div>
                    <strong>{item.investigation}</strong>
                    <small>{item.category}</small>
                  </div>
                  <InvestigationResultEditor
                    item={item}
                    onChange={(patch) => updateInvestigationResult(index, patch)}
                    onFileChange={(file) => handleInvestigationFileSelection(index, file)}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>


        </details>
        <button
          type="submit"
          className="primary-button full-width"
          disabled={loading}
        >
          {loading
            ? "Creating Referral..."
            : t("createReferral")}
        </button>

      </form>

      {printDraft && (
        <PrintReferralSheet
          referral={printDraft}
          copyLabel={printDraft.status === "draft" ? "DRAFT REFERRAL" : "REFERRING FACILITY COPY"}
        />
      )}

    </div>
  );
}
