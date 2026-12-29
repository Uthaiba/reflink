import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { commitClinicalUpdate } from "../../lib/clinicalSaveRecovery.js";
import { assessmentFormFor, inpatientFormFor, hasClinicalFormChanges } from "../../lib/clinicalFormState.js";
import { confirmClinicalNavigation, registerClinicalDraft } from "../../lib/clinicalDraftNavigation.js";
import { filterReceivingReferrals, isClosedReceivingReferral, receivingReviewGuidance, searchLoadedReferrals } from "../../lib/referralPresentation.js";
import { saveInvestigation } from "../../lib/investigationUpdates.js";
import { inspectInvestigationAttachment } from "../../lib/investigationAttachmentRecovery.js";
import { validateInvestigationFileContent, uploadResumableInvestigation } from "../../lib/investigationAttachments.js";
import { getStatusLabel } from "../../lib/referralLabels.js";
import HospitalFeedback from "../HospitalFeedback.jsx";
import { formatDiagnosisSummary, getInvestigationRecords, formatClinicalLabel, normalizeInvestigationRecord, PrintReferralSheet, printReferralForm, ReferralSourceDetails, ReferralTimeline } from "./ReferralDetails.jsx";

const atomicInvestigationUpdatesEnabled = import.meta.env.VITE_ATOMIC_INVESTIGATIONS_ENABLED === "true" ||
  (import.meta.env.VITE_ATOMIC_INVESTIGATIONS_ENABLED == null && import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, "") === "https://rcskuzmvyugbanygizri.supabase.co");

/* =========================================================
   RECEIVING FACILITY DASHBOARD
   ========================================================= */

export default function ReceivingDashboard() {
  async function confirmEscalationSeen(id) {
    setError("");
    try {
      const {data, error} = await supabase.rpc("confirm_escalation_seen", {p_referral:id});
      if (error || !data) throw new Error();
      setReferrals(rows => rows.map(row => row.id === id ? {...row, receiving_escalation_seen_at:data} : row));
    } catch {
      setError("Receipt could not be confirmed. You can retry.");
    }
  }

  const [referralView, setReferralView] = useState("active");
  const [referralSearch, setReferralSearch] = useState("");

  const [referrals, setReferrals] =
    useState([]);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const [message, setMessage] =
    useState("");

  const [facilityUserCount, setFacilityUserCount] =
    useState(null);

  const [selectedReferral, setSelectedReferral] =
    useState(null);

  const [
    selectedInpatientReferral,
    setSelectedInpatientReferral,
  ] = useState(null);

  const [actionLoading, setActionLoading] =
    useState(null);

  /* =======================================================
     STRUCTURED DIAGNOSIS CATEGORIES
     ======================================================= */

  const [diagnosisCategories, setDiagnosisCategories] =
    useState([]);

  const [diagnosisCategoriesLoading, setDiagnosisCategoriesLoading] =
    useState(false);

  /* =======================================================
     ASSESSMENT FORM
     ======================================================= */

  const [assessmentForm, setAssessmentForm] =
    useState({
      assessment_findings: "",
      final_diagnosis: "",
      diagnosis_category: "",
      diagnosis_status: "",
      treatment_provided: "",
      procedures_performed: "",
      clinical_feedback: "",
      disposition: "",
    });

  /* =======================================================
     ADMISSION FORM
     ======================================================= */

  const [admissionForm, setAdmissionForm] =
    useState({
      admission_at: "",
      ward_unit: "",
      admission_diagnosis: "",
      clinical_progress: "",
      inpatient_treatment: "",
      discharge_diagnosis: "",
      condition_at_discharge: "",
      discharge_medications: "",
      follow_up_plan: "",
    });

  const hasUnsavedReceivingForm = Boolean(
    (selectedReferral && hasClinicalFormChanges(assessmentForm, assessmentFormFor(selectedReferral))) ||
    (selectedInpatientReferral && hasClinicalFormChanges(admissionForm, inpatientFormFor(selectedInpatientReferral))) ||
    ((selectedReferral || selectedInpatientReferral) && actionLoading)
  );
  useEffect(() => registerClinicalDraft(window, () => hasUnsavedReceivingForm), [hasUnsavedReceivingForm]);

  const clinicalSaveInFlight = useRef(false);
  const [uncertainClinicalReferrals, setUncertainClinicalReferrals] = useState(() => new Set());
  const investigationMutationInFlight = useRef(false);
  const handleInvestigationFileUpload = async (index, file) => {
    if (!atomicInvestigationUpdatesEnabled || investigationMutationInFlight.current) return;
    if (!selectedReferral || !file) return;
    setError("");
    setMessage("");
    const current = getInvestigationRecords(selectedReferral).map(normalizeInvestigationRecord);
    if (!current[index]) {
      setError("Investigation record no longer exists. Refresh before uploading.");
      return;
    }
    investigationMutationInFlight.current = true;
    let path;
    setActionLoading(`${selectedReferral.id}-investigation-file-${index}`);
    let uploadAttempted = false;
    try {
      try {
        await validateInvestigationFileContent(file);
      } catch {
        setError("Investigation document was not uploaded. Check that it is non-empty, no larger than 10 MB, and has a supported format matching its contents.");
        return;
      }
      const { data: session, error: sessionError } = await supabase.auth.getUser();
      if (sessionError || !session.user) throw new Error("Sign in to upload this document.");
      uploadAttempted = true;
      path = await uploadResumableInvestigation(supabase.storage.from("referral-investigation-results"),
        selectedReferral.id, session.user.id, index, file);
      if (current[index].result_file_path === path) {
        setMessage("This document is already attached to the investigation.");
        return;
      }
      const data = await saveInvestigation(
        supabase, selectedReferral.id, selectedReferral.investigation_records, index,
        { result_file_path: path, result_file_name: file.name, result_file_type: file.type, result_file_size: file.size },
        crypto.randomUUID()
      );
      const updatedReferral = { ...selectedReferral, investigation_records: data.investigation_records };
      setSelectedReferral(updatedReferral);
      setReferrals((previous) => previous.map((item) =>
        item.id === selectedReferral.id ? updatedReferral : item
      ));
      setMessage("Investigation result document saved successfully.");
    } catch (err) {
      if (err?.message === "STALE_INVESTIGATION_ATTACHMENT") {
        console.warn("Investigation attachment update blocked due to stale record.");
      } else {
        console.error("INVESTIGATION FILE UPLOAD ERROR:", err?.message || "Upload failed");
      }
      if (uploadAttempted && !path) {
        setError("Upload could not be confirmed. Reopen this investigation and select the same file to retry.");
      } else if (uploadAttempted) {
        let latestRecords;
        const recovery = await inspectInvestigationAttachment(async () => {
          const response = await supabase.from("referrals").select("investigation_records")
            .eq("id", selectedReferral.id).single();
          latestRecords = response.data?.investigation_records;
          return response;
        }, path);
        if (recovery === "referenced") {
          const refreshRecords = row => row?.id === selectedReferral.id
            ? { ...row, investigation_records: latestRecords } : row;
          setSelectedReferral(refreshRecords);
          setReferrals(rows => rows.map(refreshRecords));
          setMessage("The referral contains the uploaded document. Its attachment list has been refreshed.");
        } else if (recovery === "unreferenced") {
          setError("The uploaded attachment is not currently referenced by the referral. No file was deleted. Ask an administrator to reconcile the upload before retrying.");
        } else {
          setError("Attachment outcome could not be verified. Do not retry until an administrator reconciles the referral and file.");
        }
      } else {
        setError("Investigation document upload failed. No successful upload was confirmed.");
      }
    } finally {
      investigationMutationInFlight.current = false;
      setActionLoading(null);
    }
  };

  const handleInvestigationResultChange = async (index, patch, expectedSnapshot) => {
    if (!selectedReferral || !atomicInvestigationUpdatesEnabled || investigationMutationInFlight.current) return false;
    investigationMutationInFlight.current = true;
    setError("");
    setMessage("");
    setActionLoading(`${selectedReferral.id}-investigation-${index}`);
    try {
      const data = await saveInvestigation(supabase, selectedReferral.id,
        expectedSnapshot, index, patch, crypto.randomUUID());
      const savedReferral = { ...selectedReferral, investigation_records: data.investigation_records };
      setSelectedReferral(savedReferral);
      setReferrals((previous) => previous.map((item) =>
        item.id === selectedReferral.id ? savedReferral : item));
      setMessage("Investigation result saved successfully.");
      return true;
    } catch (error) {
      setError(error.message === "STALE_INVESTIGATION_RECORD"
        ? "Another update changed this referral. Your draft is retained. Refresh and compare before saving again."
        : "The save outcome could not be confirmed. Your draft is retained. Refresh and verify the referral before retrying.");
      return false;
    } finally {
      investigationMutationInFlight.current = false;
      setActionLoading(null);
    }
  };

  /* =======================================================
     LOAD DIAGNOSIS CATEGORIES
     ======================================================= */

  const loadDiagnosisCategories =
    async () => {

      setDiagnosisCategoriesLoading(true);

      try {

        const {
          data,
          error,
        } = await supabase
          .from("diagnosis_categories")
          .select("id, name")
          .eq("is_active", true)
          .order("name", {
            ascending: true,
          });

        if (error) {
          console.error(
            "DIAGNOSIS CATEGORIES ERROR:",
            error
          );
          throw error;
        }

        setDiagnosisCategories(
          data || []
        );

      } catch (err) {

        console.error(
          "Unable to load diagnosis categories:",
          err
        );

        setDiagnosisCategories([]);

      } finally {

        setDiagnosisCategoriesLoading(false);

      }
    };

  /* =======================================================
     LOAD INCOMING REFERRALS
     ======================================================= */

  const loadIncomingReferrals =
    async () => {

      setLoading(true);
      setError("");

      try {

        const {
          data: {
            user,
          },
          error: userError,
        } = await supabase.auth.getUser();

        if (
          userError ||
          !user
        ) {
          throw new Error(
            "Your session has expired. Please sign in again."
          );
        }

        const {
          data: profile,
          error: profileError,
        } = await supabase
          .from("profiles")
          .select(
            "id, full_name, role, facility_id"
          )
          .eq(
            "id",
            user.id
          )
          .single();

        if (
          profileError ||
          !profile
        ) {
          throw new Error(
            "Your REFLINK profile could not be found."
          );
        }

        // UI guard complements (but does not replace) database RLS.
        if (profile.role !== "receiving_staff") {
          throw new Error("Receiving-clinician access is required.");
        }

        if (
          !profile.facility_id
        ) {
          throw new Error(
            "Your account is not assigned to a receiving facility."
          );
        }

        const {
          data: userCount,
          error: userCountError,
        } = await supabase.rpc(
          "get_facility_user_count",
          {
            p_facility_id: profile.facility_id,
          }
        );

        if (userCountError) {
          console.warn(
            "FACILITY USER COUNT ERROR:",
            userCountError
          );
          setFacilityUserCount(null);
        } else {
          setFacilityUserCount(
            Number(userCount ?? 0)
          );
        }

        const {
          data,
          error: referralError,
        } = await supabase
          .from("referrals")
          .select(`
            id,
            referral_number,
            patient_identifier,
            patient_age_months,
            patient_sex,
            patient_phone,
            patient_address,
            relative_name,
            relative_relationship,
            relative_phone,
            diagnosis_status,
            diagnosis_category,
            diagnosis_records,
            investigation_categories,
            investigation_records,
            chief_complaint,
            clinical_summary,
            physical_findings,
            provisional_diagnosis,
            investigations,
            treatment_given,
            referral_reason,
            urgency,
            status,
            created_at,
            ack_due_at,
            receiving_escalated_at,
            receiving_escalation_seen_at,
            acknowledged_at,
            patient_arrived_at,
            completed_at,

            assessment_findings,
            final_diagnosis,
            treatment_provided,
            procedures_performed,
            clinical_feedback,
            disposition,
            assessment_completed_at,

            admission_at,
            ward_unit,
            admission_diagnosis,
            clinical_progress,
            inpatient_treatment,

            discharge_diagnosis,
            condition_at_discharge,
            discharge_medications,
            follow_up_plan,
            discharged_at,

            referring_facility_id,
            receiving_facility_id,

            receiving_facility:facilities!referrals_receiving_facility_id_fkey (id, name, lga, state),
            referring_facility:facilities!referrals_referring_facility_id_fkey (
              id,
              name,
              facility_type,
              state,
              lga,
              is_active
            )
          `)
          .eq(
            "receiving_facility_id",
            profile.facility_id
          )
          .order(
            "created_at",
            {
              ascending: false,
            }
          );

        if (referralError) {
          throw referralError;
        }

        setReferrals(
          data || []
        );

      } catch (err) {

        console.error(
          "Receiving dashboard error:",
          err
        );

        setError(
          err.message ||
          "Unable to load incoming referrals."
        );

      } finally {

        setLoading(false);

      }
    };

  /* =======================================================
     ADMISSION FORM CHANGE
     ======================================================= */

  const handleAdmissionChange =
    (e) => {

      const {
        name,
        value,
      } = e.target;

      setAdmissionForm(
        (previous) => ({
          ...previous,
          [name]: value,
        })
      );
    };

  /* =======================================================
     ASSESSMENT FORM CHANGE
     ======================================================= */

  const handleAssessmentChange =
    (e) => {

      const {
        name,
        value,
      } = e.target;

      setAssessmentForm(
        (previous) => ({
          ...previous,
          [name]: value,
        })
      );
    };

  /* =======================================================
     VIEW REFERRAL DETAILS
     ======================================================= */

  const openReferralDetails = (referral) => {
    if (!confirmClinicalNavigation(window)) return;
    setSelectedInpatientReferral(null);
    setSelectedReferral(referral);
    setAssessmentForm(assessmentFormFor(referral));
  };

  /* =======================================================
     OPEN INPATIENT MANAGEMENT
     ======================================================= */

  const openInpatientManagement = (referral) => {
    if (!confirmClinicalNavigation(window)) return;
    setSelectedReferral(null);
    setSelectedInpatientReferral(referral);
    setAdmissionForm(inpatientFormFor(referral));
  };

  /* =======================================================
     SAVE ADMISSION
     ======================================================= */

  const handleSaveAdmission =
    async (e) => {

      e.preventDefault();

      if (
        !selectedInpatientReferral
      ) {
        return;
      }

      if (clinicalSaveInFlight.current || uncertainClinicalReferrals.has(selectedInpatientReferral.id)) return;
      clinicalSaveInFlight.current = true;
      setError("");
      setMessage("");

      setActionLoading(
        selectedInpatientReferral.id
      );

      try {
        // Compare the form's original clinical record with the latest database
        // state before saving. A database transaction is still needed for
        // fully atomic concurrent-edit protection.
        const { data: latestInpatient, error: inpatientReadError } = await supabase
          .from("referrals")
          .select("admission_at, ward_unit, admission_diagnosis, clinical_progress, inpatient_treatment, discharge_diagnosis, condition_at_discharge, discharge_medications, follow_up_plan, discharged_at, status")
          .eq("id", selectedInpatientReferral.id)
          .single();
        if (inpatientReadError) throw inpatientReadError;
        if (latestInpatient.status !== "admitted" ||
            ["admission_at", "ward_unit", "admission_diagnosis", "clinical_progress", "inpatient_treatment", "discharge_diagnosis", "condition_at_discharge", "discharge_medications", "follow_up_plan", "discharged_at"].some(
              (field) => (latestInpatient[field] ?? null) !== (selectedInpatientReferral[field] ?? null)
            )) {
          throw new Error("INPATIENT_RECORD_CHANGED");
        }

        if (
          !admissionForm.ward_unit.trim()
        ) {
          throw new Error(
            "Ward or clinical unit is required."
          );
        }

        if (
          !admissionForm.admission_diagnosis.trim()
        ) {
          throw new Error(
            "Admission diagnosis is required."
          );
        }

        const admissionAt =
          admissionForm.admission_at
            ? new Date(
                admissionForm.admission_at
              ).toISOString()
            : new Date().toISOString();

        const { data, recovered } = await commitClinicalUpdate(
          supabase, selectedInpatientReferral.id, "admitted", {

            admission_at:
              admissionAt,

            ward_unit:
              admissionForm.ward_unit,

            admission_diagnosis:
              admissionForm.admission_diagnosis,

            clinical_progress:
              admissionForm.clinical_progress ||
              null,

            inpatient_treatment:
              admissionForm.inpatient_treatment ||
              null,

            status:
              "admitted",
          }, { atomic: import.meta.env.VITE_ATOMIC_CLINICAL_SAVES_ENABLED === "true",
            kind: "admission", expectedSnapshot: selectedInpatientReferral, operationId: crypto.randomUUID() }
        );

        setMessage(
          `Admission information for ${data.referral_number} saved successfully.`
        );
        if (recovered) setMessage("Matching clinical documentation is present in the referral after confirmation was interrupted. Review the saved record before any further update.");


        setSelectedInpatientReferral(
          null
        );

        await loadIncomingReferrals();

      } catch (err) {
        if (err?.message === "CLINICAL_SAVE_UNCONFIRMED") {
          setUncertainClinicalReferrals((previous) => new Set(previous).add(selectedInpatientReferral.id));
          setError("The clinical save outcome could not be confirmed. Your form is retained. Saving is paused for this referral in this workspace. Review its current record and ask an administrator to reconcile the outcome before retrying.");
        } else {
          setError(["INPATIENT_RECORD_CHANGED", "CLINICAL_RECORD_CONFLICT"].includes(err?.message)
            ? "The clinical record has changed. Your form is retained. Refresh and compare the latest documentation before saving."
            : (err.message || "Clinical documentation could not be saved."));
        }

      } finally {
        clinicalSaveInFlight.current = false;

        setActionLoading(null);

      }
    };

  /* =======================================================
     DISCHARGE PATIENT
     ======================================================= */

  const handleDischargePatient =
    async (e) => {

      e.preventDefault();

      if (
        !selectedInpatientReferral
      ) {
        return;
      }

      if (clinicalSaveInFlight.current || uncertainClinicalReferrals.has(selectedInpatientReferral.id)) return;
      clinicalSaveInFlight.current = true;
      setError("");
      setMessage("");

      setActionLoading(
        selectedInpatientReferral.id
      );

      try {
        // Compare the form's original clinical record with the latest database
        // state before saving. A database transaction is still needed for
        // fully atomic concurrent-edit protection.
        const { data: latestInpatient, error: inpatientReadError } = await supabase
          .from("referrals")
          .select("admission_at, ward_unit, admission_diagnosis, clinical_progress, inpatient_treatment, discharge_diagnosis, condition_at_discharge, discharge_medications, follow_up_plan, discharged_at, status")
          .eq("id", selectedInpatientReferral.id)
          .single();
        if (inpatientReadError) throw inpatientReadError;
        if (latestInpatient.status !== "admitted" ||
            ["admission_at", "ward_unit", "admission_diagnosis", "clinical_progress", "inpatient_treatment", "discharge_diagnosis", "condition_at_discharge", "discharge_medications", "follow_up_plan", "discharged_at"].some(
              (field) => (latestInpatient[field] ?? null) !== (selectedInpatientReferral[field] ?? null)
            )) {
          throw new Error("INPATIENT_RECORD_CHANGED");
        }

        if (
          !admissionForm.discharge_diagnosis.trim()
        ) {
          throw new Error(
            "Discharge diagnosis is required."
          );
        }

        if (
          !admissionForm.condition_at_discharge.trim()
        ) {
          throw new Error(
            "Condition at discharge is required."
          );
        }

        if (
          !admissionForm.follow_up_plan.trim()
        ) {
          throw new Error(
            "Follow-up plan is required."
          );
        }

        const dischargedAt =
          new Date().toISOString();

        const { data, recovered } = await commitClinicalUpdate(
          supabase, selectedInpatientReferral.id, "admitted", {

            discharge_diagnosis:
              admissionForm.discharge_diagnosis,

            condition_at_discharge:
              admissionForm.condition_at_discharge,

            discharge_medications:
              admissionForm.discharge_medications ||
              null,

            follow_up_plan:
              admissionForm.follow_up_plan,

            discharged_at:
              dischargedAt,

            status:
              "discharged",
          }, { atomic: import.meta.env.VITE_ATOMIC_CLINICAL_SAVES_ENABLED === "true",
            kind: "discharge", expectedSnapshot: selectedInpatientReferral, operationId: crypto.randomUUID() }
        );

        setMessage(
          `Referral ${data.referral_number} discharged successfully.`
        );
        if (recovered) setMessage("Matching clinical documentation is present in the referral after confirmation was interrupted. Review the saved record before any further update.");


        setSelectedInpatientReferral(
          null
        );

        await loadIncomingReferrals();

      } catch (err) {
        if (err?.message === "CLINICAL_SAVE_UNCONFIRMED") {
          setUncertainClinicalReferrals((previous) => new Set(previous).add(selectedInpatientReferral.id));
          setError("The clinical save outcome could not be confirmed. Your form is retained. Saving is paused for this referral in this workspace. Review its current record and ask an administrator to reconcile the outcome before retrying.");
        } else {
          setError(["INPATIENT_RECORD_CHANGED", "CLINICAL_RECORD_CONFLICT"].includes(err?.message)
            ? "The clinical record has changed. Your form is retained. Refresh and compare the latest documentation before saving."
            : (err.message || "Clinical documentation could not be saved."));
        }

      } finally {
        clinicalSaveInFlight.current = false;

        setActionLoading(null);

      }
    };

  /* =======================================================
     ACKNOWLEDGE REFERRAL
     ======================================================= */

  const handleAcknowledgeReferral =
    async (referralId) => {

      setError("");
      setMessage("");
      setActionLoading(
        referralId
      );

      try {

        const {
          data,
          error,
        } = await supabase
          .from("referrals")
          .update({

            status:
              "acknowledged",

            acknowledged_at:
              new Date().toISOString(),

          })
          .eq(
            "id",
            referralId
          )
          .eq("status", "sent")
          .select()
          .single();

        if (error) {
          throw error;
        }

        setMessage(
          `Referral ${data.referral_number} acknowledged successfully.`
        );

        await loadIncomingReferrals();

      } catch (err) {

        console.error(
          err
        );

        setError(
          err.message ||
          "Unable to acknowledge referral."
        );

      } finally {

        setActionLoading(
          null
        );

      }
    };

  /* =======================================================
     PATIENT ARRIVAL
     ======================================================= */

  const handlePatientArrived =
    async (referralId) => {

      setError("");
      setMessage("");
      setActionLoading(
        referralId
      );

      try {

        const {
          data,
          error,
        } = await supabase
          .from("referrals")
          .update({

            status:
              "patient_arrived",

            patient_arrived_at:
              new Date().toISOString(),

          })
          .eq(
            "id",
            referralId
          )
          .eq("status", "acknowledged")
          .select()
          .single();

        if (error) {
          throw error;
        }

        setMessage(
          `Patient for ${data.referral_number} marked as arrived.`
        );

        await loadIncomingReferrals();

      } catch (err) {

        console.error(
          err
        );

        setError(
          err.message ||
          "Unable to record patient arrival."
        );

      } finally {

        setActionLoading(
          null
        );

      }
    };

 /* =======================================================
   START ASSESSMENT
   ======================================================= */

const handleStartAssessment = async (referralId) => {
  setError("");
  setMessage("");
  setActionLoading(referralId);

  try {
    const {
      data,
      error,
    } = await supabase
      .from("referrals")
      .update({
        status: "under_assessment",
      })
      .eq("id", referralId)
      .eq("status", "patient_arrived")
      .select()
      .single();

    if (error) {
      console.error("START ASSESSMENT ERROR:", error);
      throw error;
    }

    setMessage(
      `Clinical assessment started for ${data.referral_number}.`
    );

    await loadIncomingReferrals();

  } catch (err) {
    console.error("Start assessment error:", err);

    setError(
      err.message ||
        "Unable to start clinical assessment."
    );

  } finally {
    setActionLoading(null);
  }
};

  /* =======================================================
     SAVE CLINICAL ASSESSMENT
     ======================================================= */

  const handleSaveAssessment =
    async (e) => {

      e.preventDefault();

      if (!selectedReferral) {
        return;
      }

      if (clinicalSaveInFlight.current || uncertainClinicalReferrals.has(selectedReferral.id)) return;
      clinicalSaveInFlight.current = true;
      setError("");
      setMessage("");

      setActionLoading(
        selectedReferral.id
      );

      try {

        if (
          !assessmentForm.assessment_findings.trim()
        ) {
          throw new Error(
            "Assessment findings are required."
          );
        }

        if (
          !assessmentForm.final_diagnosis.trim()
        ) {
          throw new Error(
            "Clinical diagnosis is required."
          );
        }

        if (
          !assessmentForm.diagnosis_status
        ) {
          throw new Error(
            "Please select the diagnosis status."
          );
        }

        if (
          !assessmentForm.diagnosis_category
        ) {
          throw new Error(
            "Please select the diagnosis category."
          );
        }

        if (
          !assessmentForm.disposition
        ) {
          throw new Error(
            "Please select a clinical disposition."
          );
        }

        let newStatus =
          assessmentForm.disposition;

        if (
          assessmentForm.disposition ===
          "observation"
        ) {
          newStatus =
            "under_assessment";
        }

        const updateData = {

          assessment_findings:
            assessmentForm.assessment_findings,

          final_diagnosis:
            assessmentForm.final_diagnosis,

          diagnosis_category:
            assessmentForm.diagnosis_category ||
            null,

          diagnosis_status:
            assessmentForm.diagnosis_status ||
            null,

          treatment_provided:
            assessmentForm.treatment_provided ||
            null,

          procedures_performed:
            assessmentForm.procedures_performed ||
            null,

          clinical_feedback:
            assessmentForm.clinical_feedback ||
            null,

          disposition:
            assessmentForm.disposition,

          assessment_completed_at:
            new Date().toISOString(),

          status:
            newStatus,
        };

        if (
          assessmentForm.disposition ===
          "discharged"
        ) {

          updateData.discharged_at =
            new Date().toISOString();

        }

        if (
          assessmentForm.disposition ===
          "admitted"
        ) {

          updateData.admission_at =
            new Date().toISOString();

        }

        // Do not overwrite clinical documentation from a stale assessment form.
        // This is a preflight check, not an atomic concurrency guarantee.
        const { data: currentAssessment, error: assessmentReadError } = await supabase
          .from("referrals")
          .select("status, assessment_findings, final_diagnosis, diagnosis_category, diagnosis_status, treatment_provided, procedures_performed, clinical_feedback, disposition, assessment_completed_at")
          .eq("id", selectedReferral.id)
          .single();
        if (assessmentReadError) throw assessmentReadError;
        if (currentAssessment.status !== "under_assessment" ||
            ["assessment_findings", "final_diagnosis", "diagnosis_category", "diagnosis_status", "treatment_provided", "procedures_performed", "clinical_feedback", "disposition", "assessment_completed_at"].some(
              (field) => (currentAssessment[field] ?? null) !== (selectedReferral[field] ?? null)
            )) {
          throw new Error("ASSESSMENT_CHANGED");
        }

        const { data, recovered } = await commitClinicalUpdate(
          supabase, selectedReferral.id, "under_assessment", updateData,
          { atomic: import.meta.env.VITE_ATOMIC_CLINICAL_SAVES_ENABLED === "true",
            kind: "assessment", expectedSnapshot: selectedReferral, operationId: crypto.randomUUID() }
        );

        setMessage(
          `Clinical assessment for ${data.referral_number} saved successfully.`
        );
        if (recovered) setMessage("Matching clinical documentation is present in the referral after confirmation was interrupted. Review the saved record before any further update.");


        /*
         * If admitted, immediately open
         * inpatient management.
         */
        if (
          assessmentForm.disposition ===
          "admitted" && data.status === "admitted"
        ) {

          const updatedReferral = {
            ...selectedReferral,
            ...data,
          };

          setSelectedReferral(
            null
          );

          setAssessmentForm({
            assessment_findings: "",
            final_diagnosis: "",
            diagnosis_category: "",
            diagnosis_status: "",
            treatment_provided: "",
            procedures_performed: "",
            clinical_feedback: "",
            disposition: "",
          });

          setSelectedInpatientReferral(
            updatedReferral
          );

          setAdmissionForm({

            admission_at:
              updatedReferral.admission_at
                ? updatedReferral.admission_at.slice(
                    0,
                    16
                  )
                : "",

            ward_unit:
              updatedReferral.ward_unit ||
              "",

            admission_diagnosis:
              updatedReferral.admission_diagnosis ||
              updatedReferral.final_diagnosis ||
              "",

            clinical_progress:
              updatedReferral.clinical_progress ||
              "",

            inpatient_treatment:
              updatedReferral.inpatient_treatment ||
              "",

            discharge_diagnosis:
              updatedReferral.discharge_diagnosis ||
              "",

            condition_at_discharge:
              updatedReferral.condition_at_discharge ||
              "",

            discharge_medications:
              updatedReferral.discharge_medications ||
              "",

            follow_up_plan:
              updatedReferral.follow_up_plan ||
              "",
          });

        } else {

          setSelectedReferral(
            null
          );

          setAssessmentForm({
            assessment_findings: "",
            final_diagnosis: "",
            diagnosis_category: "",
            diagnosis_status: "",
            treatment_provided: "",
            procedures_performed: "",
            clinical_feedback: "",
            disposition: "",
          });
        }

        await loadIncomingReferrals();

      } catch (err) {
        if (err?.message === "CLINICAL_SAVE_UNCONFIRMED") {
          setUncertainClinicalReferrals((previous) => new Set(previous).add(selectedReferral.id));
          setError("The clinical save outcome could not be confirmed. Your form is retained. Saving is paused for this referral in this workspace. Review its current record and ask an administrator to reconcile the outcome before retrying.");
        } else {
          setError(["ASSESSMENT_CHANGED", "CLINICAL_RECORD_CONFLICT"].includes(err?.message)
            ? "The clinical record has changed. Your form is retained. Refresh and compare the latest documentation before saving."
            : (err.message || "Clinical documentation could not be saved."));
        }

      } finally {
        clinicalSaveInFlight.current = false;

        setActionLoading(
          null
        );

      }
    };

  /* =======================================================
     INITIAL LOAD
     ======================================================= */

  useEffect(() => {
    loadIncomingReferrals();
    loadDiagnosisCategories();
  }, []);

  /* =======================================================
     DASHBOARD STATISTICS
     ======================================================= */

  const newReferrals =
    referrals.filter(
      (referral) =>
        referral.status ===
        "sent"
    ).length;

  const awaitingAssessment =
    referrals.filter(
      (referral) =>
        referral.status ===
        "acknowledged"
    ).length;

  const patientsReceived =
    referrals.filter(
      (referral) =>
        referral.status ===
        "patient_arrived"
    ).length;

  const closedReferrals =
    referrals.filter(referral => isClosedReceivingReferral(referral.status)).length;
      /* =======================================================
     FILTERED REFERRALS
     ======================================================= */

  const filteredReferrals = searchLoadedReferrals(filterReceivingReferrals(referrals, referralView), referralSearch);

  /* =======================================================
     USER INTERFACE
     ======================================================= */

  return (
    <>
      {(uncertainClinicalReferrals.has(selectedReferral?.id) || uncertainClinicalReferrals.has(selectedInpatientReferral?.id)) && <p role="alert" className="login-error">
        Saving is paused for this referral because a previous save could not be confirmed. Your form remains available. Review the current referral and arrange reconciliation before retrying.
      </p>}

      <div className="dashboard-actions">
        <h2>Receiving facility</h2>

        <button
          type="button"
          className="secondary-button"
          onClick={
            loadIncomingReferrals
          }
          disabled={loading}
        >
          {loading
            ? "Refreshing..."
            : "Refresh Referrals"}
        </button>

      </div>

      {message && (
        <div className="success-message">
          {message}
        </div>
      )}

      {error && (
        <div className="login-error">
          {error}
        </div>
      )}

      {/* ===================================================
          STATISTICS
          =================================================== */}

      <div className="stats-grid">
        <div className="stat-card facility-user-stat">
          <span>Registered Users</span>
          <strong>
            {facilityUserCount ?? "—"}
          </strong>
          <small>{facilityUserCount === null ? "Count unavailable" : "Users assigned to your facility"}</small>
        </div>


        <div className="stat-card">
          <span>
            New Referrals
          </span>

          <strong>
            {newReferrals}
          </strong>
        </div>

        <div className="stat-card">
          <span>
            Awaiting Assessment
          </span>

          <strong>
            {awaitingAssessment}
          </strong>
        </div>

        <div className="stat-card">
          <span>
            Patients Received
          </span>

          <strong>
            {patientsReceived}
          </strong>
        </div>

        <div className="stat-card">
          <span>Under Assessment</span>
          <strong>{referrals.filter(row => row.status === "under_assessment").length}</strong>
        </div>
        <div className="stat-card">
          <span>
            Closed Referrals
          </span>

          <strong>
            {closedReferrals}
          </strong>
        </div>

      </div>

      {/* ===================================================
          INCOMING REFERRALS
          =================================================== */}

      <div className="dashboard-card">

        <div className="form-header">

          <div>

            <span className="eyebrow">
              REFERRAL MANAGEMENT
            </span>

            <h3>
              Referrals
            </h3>

            <p>
              Referrals assigned to your receiving facility.
            </p>

          </div>

        </div>

        <div className="referral-list-toolbar">
          <label className="referral-view-filter">Show referrals
            <select value={referralView} onChange={(event) => setReferralView(event.target.value)}>
              <option value="active">Active referrals</option>
              <option value="closed">Discharged / completed / cancelled</option>
              <option value="all">All referrals</option>
            </select>
          </label>
          <label className="referral-search-field">
            Find a referral
            <input type="search" autoComplete="off" value={referralSearch}
              placeholder="Referral number or patient identifier"
              onChange={event => setReferralSearch(event.target.value)} />
          </label>
          {referralSearch && <button type="button" className="secondary-button" onClick={() => setReferralSearch("")}>Clear search</button>}
          {!loading && !error && <span className="referral-match-count" role="status">{filteredReferrals.length} record(s)</span>}
        </div>

        {loading && (
          <p>
            Loading incoming referrals...
          </p>
        )}

        {!loading &&
          filteredReferrals.length === 0 &&
          !error && (
            <p>
              {referralSearch.trim() ? "No referrals match your search in this view." : "No referrals in this view."}
            </p>
          )}

        {!loading &&
          filteredReferrals.length > 0 && (

            <div className="referral-list">

              {filteredReferrals.map(
                (referral) => (

                  <div
                    key={referral.id}
                    className="referral-item"
                  >

                    <div>

                      <strong>
                        {
                          referral.referral_number
                        }
                      </strong>
                      {referral.receiving_escalated_at && <p><strong>Escalation recorded</strong> · {new Date(referral.receiving_escalated_at).toLocaleString()}</p>}
                      {referral.receiving_escalated_at && (referral.receiving_escalation_seen_at
                        ? <p>Seen by receiving staff · {new Date(referral.receiving_escalation_seen_at).toLocaleString()}</p>
                        : <button type="button" onClick={() => confirmEscalationSeen(referral.id)}>Mark escalation as seen</button>)}
                      {referral.status === "sent" && !referral.acknowledged_at &&
                        Date.parse(referral.ack_due_at) < Date.now() && (
                          <p><strong>Acknowledgement overdue</strong> · Due {new Date(referral.ack_due_at).toLocaleString()}</p>
                        )}


                      <p>
                        Patient:{" "}
                        {
                          referral.patient_identifier
                        }
                      </p>

                      <span
                        className={`referral-status status-${String(
                          referral.status || "unknown"
                        ).toLowerCase().replace(/\s+/g, "-")}`}
                      >
                        Status:{" "}
                        {getStatusLabel(referral.status)}
                      </span>

                      <span
                        className={`referral-urgency urgency-${String(
                          referral.urgency || "unknown"
                        ).toLowerCase()}`}
                      >
                        Urgency:{" "}
                        {String(referral.urgency || "Not specified")}
                      </span>

                      <small>
                        Received:{" "}
                        {new Date(
                          referral.created_at
                        ).toLocaleString()}
                      </small>

                    </div>

                    <div>

                      <strong>
                        {formatDiagnosisSummary(
                          referral.diagnosis_records,
                          referral.provisional_diagnosis
                        )}
                      </strong>

                      <p>
                        {
                          referral.chief_complaint ||
                          "No chief complaint provided"
                        }
                      </p>

                    </div>

                    {/* =================================================
                        ACTIONS
                        ================================================= */}

                    <div className="referral-actions">

                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() =>
                          openReferralDetails(referral)
                        }
                      >
                        View Full Referral
                      </button>

                      {/* SENT */}

                      {referral.status ===
                        "sent" && (

                        <button
                          type="button"
                          className="primary-button"
                          onClick={() =>
                            handleAcknowledgeReferral(
                              referral.id
                            )
                          }
                          disabled={
                            actionLoading ===
                            referral.id
                          }
                        >
                          {actionLoading ===
                          referral.id
                            ? "Acknowledging..."
                            : "Acknowledge Referral"}
                        </button>

                      )}

                      {/* ACKNOWLEDGED */}

                      {referral.status ===
                        "acknowledged" && (

                        <button
                          type="button"
                          className="primary-button"
                          onClick={() =>
                            handlePatientArrived(
                              referral.id
                            )
                          }
                          disabled={
                            actionLoading ===
                            referral.id
                          }
                        >
                          {actionLoading ===
                          referral.id
                            ? "Updating..."
                            : "Mark Patient Arrived"}
                        </button>

                      )}

                      {/* PATIENT ARRIVED */}

                      {referral.status ===
                        "patient_arrived" && (

                        <button
                          type="button"
                          className="primary-button"
                          onClick={() =>
                            handleStartAssessment(
                              referral.id
                            )
                          }
                          disabled={
                            actionLoading ===
                            referral.id
                          }
                        >
                          {actionLoading ===
                          referral.id
                            ? "Starting..."
                            : "Start Assessment"}
                        </button>

                      )}

                      {/* UNDER ASSESSMENT */}

                      {referral.status ===
                        "under_assessment" && (

                        <button
                          type="button"
                          className="primary-button"
                          onClick={() => openReferralDetails(referral)}
                        >
                          Continue Clinical Assessment
                        </button>

                      )}

                      {/* =================================================
                          ADMITTED
                          IMPORTANT: only ONE button here.
                          No nested button.
                          ================================================= */}

                      {referral.status ===
                        "admitted" && (

                        <button
                          type="button"
                          className="primary-button"
                          onClick={() =>
                            openInpatientManagement(
                              referral
                            )
                          }
                        >
                          Open Inpatient Management
                        </button>

                      )}

                    </div>

                  </div>

                )
              )}

            </div>

          )}

      </div>

      {/* =====================================================
          INPATIENT MANAGEMENT
          ===================================================== */}

      {selectedInpatientReferral && (

        <div className="login-page">

          <div
            className="login-card"
            style={{
              maxWidth: "760px",
            }}
          >

            <span className="eyebrow">
              INPATIENT CARE
            </span>

            <h2>
              Inpatient Management
            </h2>

            <p>
              Referral{" "}
              <strong>
                {
                  selectedInpatientReferral.referral_number
                }
              </strong>
            </p>

            <p>
              Patient:{" "}
              <strong>
                {
                  selectedInpatientReferral.patient_identifier
                }
              </strong>
            </p>

            {/* =================================================
                ADMISSION
                ================================================= */}

            <form className="clinical-entry"
              onSubmit={
                handleSaveAdmission
              }
            >

              <h3>
                Admission Documentation
              </h3>

              <label>
                Admission Date & Time
              </label>

              <input
                type="datetime-local"
                name="admission_at"
                value={
                  admissionForm.admission_at
                }
                onChange={
                  handleAdmissionChange
                }
              />

              <label>
                Ward / Clinical Unit *
              </label>

              <input
                type="text"
                name="ward_unit"
                value={
                  admissionForm.ward_unit
                }
                onChange={
                  handleAdmissionChange
                }
                placeholder="e.g. Paediatric Ward"
                required
              />

              <label>
                Admission Diagnosis *
              </label>

              <textarea
                name="admission_diagnosis"
                value={
                  admissionForm.admission_diagnosis
                }
                onChange={
                  handleAdmissionChange
                }
                rows="4"
                placeholder="Enter the admission diagnosis..."
                required
              />

              <label>
                Clinical Progress
              </label>

              <textarea
                name="clinical_progress"
                value={
                  admissionForm.clinical_progress
                }
                onChange={
                  handleAdmissionChange
                }
                rows="5"
                placeholder="Document clinical progress, response to treatment, vital clinical changes and relevant observations..."
              />

              <label>
                Inpatient Treatment
              </label>

              <textarea
                name="inpatient_treatment"
                value={
                  admissionForm.inpatient_treatment
                }
                onChange={
                  handleAdmissionChange
                }
                rows="5"
                placeholder="Document medications, IV fluids, procedures, monitoring and other inpatient interventions..."
              />

              <button
                type="submit"
                className="primary-button full-width"
                disabled={
                  actionLoading ===
                  selectedInpatientReferral.id || uncertainClinicalReferrals.has(selectedInpatientReferral.id)
                }
              >
                {actionLoading ===
                selectedInpatientReferral.id
                  ? "Saving..."
                  : "Save Admission Information"}
              </button>

            </form>

            <hr />

            {/* =================================================
                DISCHARGE
                ================================================= */}

            <form className="clinical-entry"
              onSubmit={
                handleDischargePatient
              }
            >

              <h3>
                Discharge Summary
              </h3>

              <label>
                Discharge Diagnosis *
              </label>

              <textarea
                name="discharge_diagnosis"
                value={
                  admissionForm.discharge_diagnosis
                }
                onChange={
                  handleAdmissionChange
                }
                rows="4"
                placeholder="Enter the final diagnosis at discharge..."
                required
              />

              <label>
                Condition at Discharge *
              </label>

              <textarea
                name="condition_at_discharge"
                value={
                  admissionForm.condition_at_discharge
                }
                onChange={
                  handleAdmissionChange
                }
                rows="4"
                placeholder="e.g. Clinically stable, afebrile, tolerating oral feeds..."
                required
              />

              <label>
                Discharge Medications
              </label>

              <textarea
                name="discharge_medications"
                value={
                  admissionForm.discharge_medications
                }
                onChange={
                  handleAdmissionChange
                }
                rows="5"
                placeholder="Medication name, dose, route, frequency and duration..."
              />

              <label>
                Follow-up Plan *
              </label>

              <textarea
                name="follow_up_plan"
                value={
                  admissionForm.follow_up_plan
                }
                onChange={
                  handleAdmissionChange
                }
                rows="5"
                placeholder="Follow-up appointment, laboratory monitoring, repeat investigations and referral instructions..."
                required
              />

              <button
                type="submit"
                className="primary-button full-width"
                disabled={
                  actionLoading ===
                  selectedInpatientReferral.id || uncertainClinicalReferrals.has(selectedInpatientReferral.id)
                }
              >
                {actionLoading ===
                selectedInpatientReferral.id
                  ? "Processing..."
                  : "Discharge Patient"}
              </button>

              <button
                type="button"
                className="back-button" data-leave-clinical-workspace
                onClick={() =>
                  setSelectedInpatientReferral(
                    null
                  )
                }
              >
                ← Back to Referrals
              </button>

            </form>

          </div>

        </div>

      )}

      {/* =====================================================
          CLINICAL ASSESSMENT
          ===================================================== */}

      {/* =====================================================
          CLINICAL ASSESSMENT
          ===================================================== */}

      {selectedReferral && (

        <div className="login-page">

          <div
            className="login-card referral-review-card"
            style={{
              maxWidth: "980px",
            }}
          >

            <div className="referral-modal-heading-row">
              <div>
                <span className="eyebrow">RECEIVING FACILITY • REFERRAL REVIEW</span>
                <h2>Referral Review</h2>
              </div>

              <button
                type="button"
                className="secondary-button print-referral-button"
                onClick={printReferralForm}
              >
                🖨 Print Patient Referral Form
              </button>
            </div>

            <div className="referral-review-header">
              <div>
                <strong>
                  {selectedReferral.referral_number}
                </strong>

                <span>
                  Patient:{" "}
                  {selectedReferral.patient_identifier ||
                    "Not recorded"}
                </span>
              </div>

              <div className="referral-review-statuses">
                <span
                  className={`status-badge status-${String(
                    selectedReferral.status || "unknown"
                  ).toLowerCase()}`}
                >
                  {getStatusLabel(selectedReferral.status)}
                </span>

                <span
                  className={`referral-urgency urgency-${String(
                    selectedReferral.urgency || "unknown"
                  ).toLowerCase()}`}
                >
                  {formatClinicalLabel(selectedReferral.urgency)}
                </span>
              </div>
            </div>

            {selectedReferral.referring_facility?.name && (
              <div className="referring-facility-banner">
                <span>Referring Facility</span>
                <strong>
                  {selectedReferral.referring_facility.name}
                </strong>
              </div>
            )}

            {!atomicInvestigationUpdatesEnabled && <p role="status">
              Investigation results are currently read-only. Preserve original documents and follow the facility procedure for updates.
            </p>}
            <ReferralSourceDetails
              referral={selectedReferral}
              editableInvestigationResults={atomicInvestigationUpdatesEnabled && !isClosedReceivingReferral(selectedReferral.status)}
              onInvestigationFileUpload={handleInvestigationFileUpload}
              onInvestigationResultChange={
                handleInvestigationResultChange
              }
            />

            <ReferralTimeline referral={selectedReferral} />

            <hr />

            {selectedReferral.status === "under_assessment" ? (
              <>
                <div className="clinical-assessment-intro">
                  <span className="eyebrow">
                    CLINICAL DOCUMENTATION
                  </span>

                  <h3>
                    Receiving Facility Clinical Assessment
                  </h3>

                  <p>
                    Review the complete PHC referral information above before
                    documenting your receiving-facility assessment and outcome.
                  </p>
                </div>

                <form className="clinical-entry"
                  onSubmit={
                    handleSaveAssessment
                  }
                >

                  <label>
                    Assessment Findings *
                  </label>

                  <textarea
                    name="assessment_findings"
                    value={
                      assessmentForm.assessment_findings
                    }
                    onChange={
                      handleAssessmentChange
                    }
                    rows="4"
                    placeholder="Document relevant clinical assessment findings..."
                    required
                  />

                  <label>
                    Final Diagnosis / Clinical Impression *
                  </label>

                  <textarea
                    name="final_diagnosis"
                    value={
                      assessmentForm.final_diagnosis
                    }
                    onChange={
                      handleAssessmentChange
                    }
                    rows="3"
                    placeholder="Enter final diagnosis or clinical impression..."
                    required
                  />

                  <label>
                    Diagnosis Status *
                  </label>

                  <select
                    name="diagnosis_status"
                    value={
                      assessmentForm.diagnosis_status
                    }
                    onChange={
                      handleAssessmentChange
                    }
                    required
                  >
                    <option value="">
                      Select diagnosis status
                    </option>

                    <option value="suspected">
                      Suspected
                    </option>

                    <option value="provisional">
                      Provisional
                    </option>

                    <option value="confirmed">
                      Confirmed
                    </option>
                  </select>

                  <label>
                    Diagnosis Category *
                  </label>

                  <select
                    name="diagnosis_category"
                    value={
                      assessmentForm.diagnosis_category
                    }
                    onChange={
                      handleAssessmentChange
                    }
                    required
                    disabled={
                      diagnosisCategoriesLoading
                    }
                  >
                    <option value="">
                      {diagnosisCategoriesLoading
                        ? "Loading diagnosis categories..."
                        : "Select diagnosis category"}
                    </option>

                    {diagnosisCategories.map(
                      (category) => (
                        <option
                          key={category.id}
                          value={category.name}
                        >
                          {category.name}
                        </option>
                      )
                    )}
                  </select>

                  <small className="form-help-text">
                    Select the clinical category that best describes
                    the receiving-facility diagnosis.
                  </small>

                  <label>
                    Treatment / Interventions Administered
                  </label>

                  <textarea
                    name="treatment_provided"
                    value={
                      assessmentForm.treatment_provided
                    }
                    onChange={
                      handleAssessmentChange
                    }
                    rows="4"
                    placeholder="Document medications, fluid therapy, procedures, or other interventions..."
                  />

                  <label>
                    Procedures Performed
                  </label>

                  <textarea
                    name="procedures_performed"
                    value={
                      assessmentForm.procedures_performed
                    }
                    onChange={
                      handleAssessmentChange
                    }
                    rows="3"
                    placeholder="Document procedures performed, if any..."
                  />

                  <label>
                    Clinical Feedback to Referring Facility
                  </label>

                  <textarea
                    name="clinical_feedback"
                    value={
                      assessmentForm.clinical_feedback
                    }
                    onChange={
                      handleAssessmentChange
                    }
                    rows="4"
                    placeholder="Provide relevant clinical feedback and follow-up recommendations..."
                  />

                  <label>
                    Clinical Disposition *
                  </label>

                  <select
                    name="disposition"
                    value={
                      assessmentForm.disposition
                    }
                    onChange={
                      handleAssessmentChange
                    }
                    required
                  >
                    <option value="">
                      Select disposition
                    </option>

                    <option value="admitted">
                      Admitted
                    </option>

                    <option value="discharged">
                      Discharged
                    </option>

                    <option value="referred_again">
                      Re-referred
                    </option>

                    <option value="observation">
                      Observation
                    </option>
                  </select>

                  <button
                    type="submit"
                    className="primary-button full-width"
                    disabled={
                      actionLoading ===
                      selectedReferral.id || uncertainClinicalReferrals.has(selectedReferral.id)
                    }
                  >
                    {actionLoading ===
                    selectedReferral.id
                      ? "Saving Assessment..."
                      : "Save Clinical Assessment"}
                  </button>

                </form>
              </>
            ) : (
              <div className="referral-review-next-step">
                <span className="eyebrow">
                  CURRENT STATUS
                </span>

                <h3>
                  {getStatusLabel(selectedReferral.status)}
                </h3>

                <p>
                  {receivingReviewGuidance(selectedReferral.status)}
                </p>
              </div>
            )}

            {(isClosedReceivingReferral(selectedReferral.status) || ["admitted", "referred_again"].includes(selectedReferral.status)) && (
              <section aria-label="Saved receiving facility record">
                <h3>Receiving Facility Record</h3>
                {[
                  ["Assessment Findings", "assessment_findings"], ["Final Diagnosis", "final_diagnosis"],
                  ["Diagnosis Category", "diagnosis_category"], ["Treatment / Interventions", "treatment_provided"],
                  ["Procedures Performed", "procedures_performed"],
                  ["Clinical Feedback", "clinical_feedback"], ["Disposition at Assessment", "disposition"],
                  ["Ward / Unit", "ward_unit"], ["Admission Diagnosis", "admission_diagnosis"],
                  ["Clinical Progress", "clinical_progress"], ["Inpatient Treatment", "inpatient_treatment"],
                  ["Discharge Diagnosis", "discharge_diagnosis"], ["Condition at Discharge", "condition_at_discharge"],
                  ["Discharge Medications", "discharge_medications"], ["Follow-up Plan", "follow_up_plan"],
                ].map(([label, field]) => <div className="detail-row" key={field}><strong>{label}</strong><p>{selectedReferral[field] || "Not recorded"}</p></div>)}
              </section>
            )}

            {["discharged", "completed"].includes(selectedReferral.status) && <HospitalFeedback key={selectedReferral.id} referral={selectedReferral} onComplete={completedAt => {
              const update = row => row?.id === selectedReferral.id ? {...row, status: "completed", completed_at: completedAt} : row;
              setSelectedReferral(update);
              setReferrals(rows => rows.map(update));
            }} />}

            <button
              type="button"
              className="back-button" data-leave-clinical-workspace
              onClick={() =>
                setSelectedReferral(
                  null
                )
              }
            >
              ← Back to Referrals
            </button>

            <PrintReferralSheet
              referral={selectedReferral}
              copyLabel="RECEIVING FACILITY COPY"
            />

          </div>

        </div>

      )}

    </>
  );
}
