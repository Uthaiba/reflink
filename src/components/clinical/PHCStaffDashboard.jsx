import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { uploadInitialInvestigationFiles } from "../../lib/investigationUpdates.js";
import { searchLoadedReferrals } from "../../lib/referralPresentation.js";
import { getStatusLabel } from "../../lib/referralLabels.js";
import HospitalFeedback from "../HospitalFeedback.jsx";
import PhcFollowUp from "../PhcFollowUp.jsx";
import { formatDiagnosisSummary, formatClinicalLabel, PrintReferralSheet, printReferralForm, ReferralSourceDetails, ReferralTimeline } from "./ReferralDetails.jsx";

const atomicInvestigationUpdatesEnabled = import.meta.env.VITE_ATOMIC_INVESTIGATIONS_ENABLED === "true" ||
  (import.meta.env.VITE_ATOMIC_INVESTIGATIONS_ENABLED == null && import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, "") === "https://rcskuzmvyugbanygizri.supabase.co");

/* =========================================================
   PHC STAFF DASHBOARD
   LIVE REFERRALS + REALTIME UPDATES
   ========================================================= */

export default function PHCStaffDashboard({ onNewReferral }) {
  const [actorId, setActorId] = useState(null);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const retryLock = useRef(false);
  const [attachmentStatus, setAttachmentStatus] = useState("");
  const [referrals, setReferrals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [facilityUserCount, setFacilityUserCount] = useState(null);

  const [selectedReferral, setSelectedReferral] =
    useState(null);

  const [activeFilter, setActiveFilter] =
    useState("all");
  const [referralSearch, setReferralSearch] = useState("");

  /* =========================================================
     LOAD MY REFERRALS
     ========================================================= */

  async function attachMissingFile(referral, index, file) {
    if (!file || retryLock.current) return;
    retryLock.current = true;
    setAttachmentBusy(true);
    setAttachmentStatus("");
    try {
      const selected = referral.investigation_records.map((record, position) =>
        position === index ? {...record, result_file:file} : record);
      const records = await uploadInitialInvestigationFiles(supabase, referral.id, selected,
        referral.investigation_records, atomicInvestigationUpdatesEnabled);
      const update = row => row?.id === referral.id ? {...row, investigation_records:records} : row;
      setSelectedReferral(update);
      setReferrals(rows => rows.map(update));
      setAttachmentStatus("Document attached.");
    } catch {
      setAttachmentStatus("Attachment could not be confirmed. Reopen the referral to check the latest record before retrying.");
    } finally {
      retryLock.current = false;
      setAttachmentBusy(false);
    }
  }

  const loadMyReferrals = async () => {
    setLoading(true);
    setError("");

    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw new Error(
          "Your session has expired. Please sign in again."
        );
      }

      setActorId(user.id);
      const {
        data: profile,
        error: profileError,
      } = await supabase
        .from("profiles")
        .select(
          "id, full_name, role, facility_id"
        )
        .eq("id", user.id)
        .single();

      if (profileError || !profile) {
        throw new Error(
          "Your REFLINK profile could not be found."
        );
      }

      if (!profile.facility_id) {
        throw new Error(
          "Your account is not assigned to a healthcare facility."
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
          referring_user_id,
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

          acknowledged_at,
          patient_arrived_at,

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

          completed_at,
          referring_facility_id,
          receiving_facility_id,
          referring_facility:facilities!referrals_referring_facility_id_fkey (id, name, lga, state),
          receiving_facility:facilities!referrals_receiving_facility_id_fkey (id, name, lga, state)
        `)
        .eq(
          "referring_facility_id",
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

      setReferrals(data || []);
      // Refresh the open handoff from the facility-scoped read, never the event payload.
      setSelectedReferral(previous => {
        if (!previous || previous.status !== "discharged") return previous;
        const match = data?.find(row => row.id === previous.id && row.status === "completed");
        return match ?? previous;
      });
    } catch (err) {
      console.error(
        "PHC DASHBOARD ERROR:",
        err
      );

      setError(
        err?.message ||
          "Unable to load your referrals."
      );
    } finally {
      setLoading(false);
    }
  };

  /* =========================================================
     INITIAL LOAD
     ========================================================= */

  useEffect(() => {
    loadMyReferrals();
  }, []);

  /* =========================================================
     REALTIME REFERRAL UPDATES
     ========================================================= */

  useEffect(() => {
    let channel = null;

    const setupRealtime = async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          return;
        }

        const {
          data: profile,
          error: profileError,
        } = await supabase
          .from("profiles")
          .select("facility_id")
          .eq("id", user.id)
          .single();

        if (
          profileError ||
          !profile?.facility_id
        ) {
          console.error(
            "PHC REALTIME PROFILE ERROR:",
            profileError
          );

          return;
        }

        const channelName =
          `phc-referrals-${profile.facility_id}-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2)}`;

        channel = supabase.channel(channelName)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "referrals",
              filter:
                `referring_facility_id=eq.${profile.facility_id}`,
            },
            (payload) => {
              // Re-fetch through the authorized query; never log realtime payloads.
              void payload;
              loadMyReferrals();
            }
          )
          .subscribe((status) => {
            console.log(
              "PHC REALTIME STATUS:",
              status
            );
          });
      } catch (err) {
        console.error(
          "PHC REALTIME ERROR:",
          err
        );
      }
    };

    setupRealtime();

    return () => {
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, []);

  /* =========================================================
     STATISTICS
     ========================================================= */

  const newReferrals =
    referrals.filter(
      (referral) =>
        referral.status === "sent"
    ).length;

  const acknowledgedReferrals =
    referrals.filter(
      (referral) =>
        referral.status === "acknowledged"
    ).length;

  const patientsReceived =
    referrals.filter(
      (referral) =>
        referral.status === "patient_arrived"
    ).length;

  const underAssessment =
    referrals.filter(
      (referral) =>
        referral.status === "under_assessment"
    ).length;

  const admitted =
    referrals.filter(
      (referral) =>
        referral.status === "admitted"
    ).length;

  const discharged =
    referrals.filter(
      (referral) =>
        referral.status === "discharged"
    ).length;

  /* =========================================================
     FILTERED REFERRALS
     ========================================================= */

  const statusFilteredReferrals = activeFilter === "all"
    ? referrals : referrals.filter(referral => referral.status === activeFilter);
  const filteredReferrals = searchLoadedReferrals(statusFilteredReferrals, referralSearch);

  /* =========================================================
     FILTER LABEL
     ========================================================= */

  const filterLabels = {
    completed: "Completed Referrals",
    all: "All Referrals",
    sent: "New Referrals",
    acknowledged:
      "Awaiting Patient Arrival",
    patient_arrived:
      "Patients Received",
    under_assessment:
      "Under Assessment",
    admitted:
      "Admitted Patients",
    discharged:
      "Discharged Patients",
  };

  const activeFilterLabel =
    filterLabels[activeFilter] ||
    "Referrals";

  /* =========================================================
     STATUS LABEL
     ========================================================= */

  /* =========================================================
     OPEN REFERRAL
     ========================================================= */

  useEffect(() => {
    if (selectedReferral?.status !== "discharged") return;
    const resume = () => {
      if (!document.hidden && navigator.onLine) void loadMyReferrals();
    };
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [selectedReferral?.id, selectedReferral?.status]);

  const openReferral = (referral) => {
    setSelectedReferral(referral);
  };

  /* =========================================================
     FILTER
     ========================================================= */

  const handleFilterClick = (
    filter
  ) => {
    setActiveFilter(filter);
  };

  /* =========================================================
     RETURN
     ========================================================= */

  return (
    <>
      {/* =====================================================
          ACTIONS
          ===================================================== */}

      <div className="dashboard-actions">
        <h2>Outgoing referrals</h2>

        <button
          type="button"
          className="primary-button"
          onClick={onNewReferral}
        >
          + New Referral
        </button>

        <button
          type="button"
          className="secondary-button"
          onClick={
            loadMyReferrals
          }
          disabled={loading}
        >
          {loading
            ? "Refreshing..."
            : "Refresh Referrals"}
        </button>

      </div>

      {/* =====================================================
          MESSAGES
          ===================================================== */}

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

      {/* =====================================================
          STATISTICS
          ===================================================== */}

      <div className="stats-grid">

        {/* ALL */}

        <button
          type="button"
          className="stat-card" aria-pressed={activeFilter === "all"}
          onClick={() =>
            handleFilterClick(
              "all"
            )
          }
        >
          <span>
            All Referrals
          </span>

          <strong>
            {referrals.length}
          </strong>
        </button>

        {/* NEW */}

        <button
          type="button"
          className="stat-card" aria-pressed={activeFilter === "sent"}
          onClick={() =>
            handleFilterClick(
              "sent"
            )
          }
        >
          <span>
            New Referrals
          </span>

          <strong>
            {newReferrals}
          </strong>
        </button>

        {/* ACKNOWLEDGED */}

        <button
          type="button"
          className="stat-card" aria-pressed={activeFilter === "acknowledged"}
          onClick={() =>
            handleFilterClick(
              "acknowledged"
            )
          }
        >
          <span>
            Awaiting Patient Arrival
          </span>

          <strong>
            {acknowledgedReferrals}
          </strong>
        </button>

        {/* PATIENT ARRIVED */}

        <button
          type="button"
          className="stat-card" aria-pressed={activeFilter === "patient_arrived"}
          onClick={() =>
            handleFilterClick(
              "patient_arrived"
            )
          }
        >
          <span>
            Patients Received
          </span>

          <strong>
            {patientsReceived}
          </strong>
        </button>

        {/* UNDER ASSESSMENT */}

        <button
          type="button"
          className="stat-card" aria-pressed={activeFilter === "under_assessment"}
          onClick={() =>
            handleFilterClick(
              "under_assessment"
            )
          }
        >
          <span>
            Under Assessment
          </span>

          <strong>
            {underAssessment}
          </strong>
        </button>

        {/* ADMITTED */}

        <button
          type="button"
          className="stat-card" aria-pressed={activeFilter === "admitted"}
          onClick={() =>
            handleFilterClick(
              "admitted"
            )
          }
        >
          <span>
            Admitted
          </span>

          <strong>
            {admitted}
          </strong>
        </button>

        {/* DISCHARGED */}

        <button
          type="button"
          className="stat-card" aria-pressed={activeFilter === "discharged"}
          onClick={() =>
            handleFilterClick(
              "discharged"
            )
          }
        >
          <span>
            Discharged
          </span>

          <strong>
            {discharged}
          </strong>
        </button>
        <button type="button" className="stat-card" aria-pressed={activeFilter === "completed"}
          onClick={() => handleFilterClick("completed")}>
          <span>Completed</span>
          <strong>{referrals.filter(row => row.status === "completed").length}</strong>
        </button>

      </div>

      {/* =====================================================
          REFERRAL LIST
          ===================================================== */}

      <div className="dashboard-card">

        <div className="form-header">

          <div>

            <span className="eyebrow">
              OUTGOING REFERRALS
            </span>

            <h3>
              {activeFilterLabel}
            </h3>

            <p>
              Referrals created by your
              healthcare facility.
            </p>

          </div>

          <div className="dashboard-card-header-actions">

            {!loading && !error && <span className="referral-match-count" role="status">{filteredReferrals.length} record(s)</span>}

            {activeFilter !==
              "all" && (
              <button
                type="button"
                className="back-button" data-leave-clinical-workspace
                onClick={() =>
                  setActiveFilter(
                    "all"
                  )
                }
              >
                Clear Filter
              </button>
            )}

          </div>

        </div>

        <div className="referral-list-toolbar">
          <label className="referral-search-field">
            Find a referral
            <input type="search" autoComplete="off" value={referralSearch}
              placeholder="Referral number or patient identifier"
              onChange={event => setReferralSearch(event.target.value)} />
          </label>
          {referralSearch && <button type="button" className="secondary-button" onClick={() => setReferralSearch("")}>Clear search</button>}
        </div>

        {loading && <p role="status">Loading referrals...</p>}

        {/* NO RESULTS */}

        {!loading &&
          filteredReferrals.length ===
            0 && (
            <p>
              {referralSearch.trim() ? "No referrals match your search in this view."
                : activeFilter === "all" ? "No referrals found." : "No referrals found for this filter."}
            </p>
          )}

        {/* REFERRALS */}

        {!loading &&
          filteredReferrals.length >
            0 && (

            <div className="referral-list">

              {filteredReferrals.map(
                (referral) => (

                  <button
                    key={
                      referral.id
                    }
                    type="button"
                    className="referral-item"
                    onClick={() =>
                      openReferral(
                        referral
                      )
                    }
                    style={{
                      width:
                        "100%",
                      textAlign:
                        "left",
                      cursor:
                        "pointer",
                      border:
                        "none",
                    }}
                  >

                    {/* BASIC INFORMATION */}

                    <div>

                      <strong>
                        {
                          referral.referral_number
                        }
                      </strong>

                      <p>
                        Patient:{" "}
                        {
                          referral.patient_identifier ||
                          "Not recorded"
                        }
                      </p>

                      <p
                        className={`referral-urgency urgency-${String(
                          referral.urgency || "unknown"
                        ).toLowerCase()}`}
                      >
                        Urgency:{" "}
                        {String(
                          referral.urgency || "Not specified"
                        )}
                      </p>

                      <small>
                        Created:{" "}
                        {referral.created_at
                          ? new Date(
                              referral.created_at
                            ).toLocaleString()
                          : "Not recorded"}
                      </small>

                    </div>

                    {/* CLINICAL INFORMATION */}

                    <div>

                      <strong>
                        {referral.final_diagnosis || formatDiagnosisSummary(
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

                    {/* STATUS */}

                    <div>

                      <span
                        className={`status-badge status-${referral.status}`}
                      >
                        {
                          getStatusLabel(
                            referral.status
                          )
                        }
                      </span>

                      <p>
                        Click to view
                        details →
                      </p>

                    </div>

                  </button>

                )
              )}

            </div>

          )}

      </div>

      {/* =====================================================
          REFERRAL DETAILS
          ===================================================== */}

      {selectedReferral && (

        <div className="login-page">

          <div
            className="login-card"
            style={{
              maxWidth:
                "800px",
            }}
          >

            <div className="referral-modal-heading-row">
              <div>
                <span className="eyebrow">REFERRAL DETAILS</span>
                <h2>
                  {selectedReferral.referral_number}
                </h2>
              </div>

              <button
                type="button"
                className="secondary-button print-referral-button"
                onClick={printReferralForm}
              >
                🖨 Print Patient Referral Form
              </button>
            </div>

            <p>
              <strong>
                Patient:
              </strong>{" "}
              {
                selectedReferral.patient_identifier ||
                "Not recorded"
              }
            </p>

            <p>
              <strong>
                Status:
              </strong>{" "}
              {
                getStatusLabel(
                  selectedReferral.status
                )
              }
            </p>

            <p>
              <strong>
                Urgency:
              </strong>{" "}
              {
                selectedReferral.urgency ||
                "Not specified"
              }
            </p>

            <div className="patient-contact-grid">
              <div>
                <span>Patient Phone</span>
                <strong>{selectedReferral.patient_phone || "Not recorded"}</strong>
              </div>
              <div>
                <span>Patient Address</span>
                <strong>{selectedReferral.patient_address || "Not recorded"}</strong>
              </div>
              <div>
                <span>Relative / Caregiver</span>
                <strong>{selectedReferral.relative_name || "Not recorded"}</strong>
              </div>
              <div>
                <span>Relationship</span>
                <strong>{selectedReferral.relative_relationship || "Not recorded"}</strong>
              </div>
              <div>
                <span>Relative Phone</span>
                <strong>{selectedReferral.relative_phone || "Not recorded"}</strong>
              </div>
              <div>
                <span>Diagnosis Status</span>
                <strong>
                  {formatClinicalLabel(selectedReferral.diagnosis_status)}
                </strong>
              </div>
            </div>

            {["discharged", "completed"].includes(selectedReferral.status) && <HospitalFeedback key={"feedback-" + selectedReferral.id} referral={selectedReferral} />}
            {["discharged", "completed"].includes(selectedReferral.status) && <PhcFollowUp key={"contact-" + selectedReferral.id} referralId={selectedReferral.id} dischargedAt={selectedReferral.discharged_at} />}

            <ReferralTimeline referral={selectedReferral} />

            <hr />

            <ReferralSourceDetails referral={selectedReferral} />
            {atomicInvestigationUpdatesEnabled && selectedReferral.status === "sent" &&
              actorId && selectedReferral.referring_user_id === actorId &&
              Array.isArray(selectedReferral.investigation_records) && <>
                {selectedReferral.investigation_records.map((record, index) =>
                  record && typeof record === "object" && !record.result_file_path &&
                  <label key={index}>Attach document for {record.investigation || record.name || `investigation ${index + 1}`}
                    <input type="file" disabled={attachmentBusy}
                      onChange={event => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        void attachMissingFile(selectedReferral, index, file);
                      }} />
                  </label>)}
                <p role="status">{attachmentStatus}</p>
              </>}

            <hr />

            {/* RECEIVING FACILITY */}



            <h3 className="receiving-updates-heading">
              Receiving Facility Updates
            </h3>

            <p>
              <strong>
                Final Diagnosis:
              </strong>{" "}
              {
                selectedReferral.final_diagnosis ||
                "Not yet recorded"
              }
            </p>

            <p>
              <strong>
                Assessment Findings:
              </strong>{" "}
              {
                selectedReferral.assessment_findings ||
                "Not yet recorded"
              }
            </p>

            <p>
              <strong>
                Treatment Provided:
              </strong>{" "}
              {
                selectedReferral.treatment_provided ||
                "Not yet recorded"
              }
            </p>

            <p>
              <strong>
                Procedures Performed:
              </strong>{" "}
              {
                selectedReferral.procedures_performed ||
                "Not yet recorded"
              }
            </p>

            <p>
              <strong>
                Clinical Feedback:
              </strong>{" "}
              {
                selectedReferral.clinical_feedback ||
                "No feedback yet"
              }
            </p>

            <p>
              <strong>
                Disposition:
              </strong>{" "}
              {
                selectedReferral.disposition ||
                "Not yet recorded"
              }
            </p>

            <hr />

            {/* INPATIENT */}

            <h3>
              Inpatient Information
            </h3>

            <p>
              <strong>
                Ward / Unit:
              </strong>{" "}
              {
                selectedReferral.ward_unit ||
                "Not admitted"
              }
            </p>

            <p>
              <strong>
                Admission Diagnosis:
              </strong>{" "}
              {
                selectedReferral.admission_diagnosis ||
                "Not recorded"
              }
            </p>

            <p>
              <strong>
                Admission Date:
              </strong>{" "}
              {
                selectedReferral.admission_at
                  ? new Date(
                      selectedReferral.admission_at
                    ).toLocaleString()
                  : "Not recorded"
              }
            </p>

            <p>
              <strong>
                Clinical Progress:
              </strong>{" "}
              {
                selectedReferral.clinical_progress ||
                "Not recorded"
              }
            </p>

            <p>
              <strong>
                Inpatient Treatment:
              </strong>{" "}
              {
                selectedReferral.inpatient_treatment ||
                "Not recorded"
              }
            </p>

            <hr />

            {/* DISCHARGE */}

            <h3>
              Discharge Information
            </h3>

            <p>
              <strong>
                Discharge Diagnosis:
              </strong>{" "}
              {
                selectedReferral.discharge_diagnosis ||
                "Not recorded"
              }
            </p>

            <p>
              <strong>
                Condition at Discharge:
              </strong>{" "}
              {
                selectedReferral.condition_at_discharge ||
                "Not recorded"
              }
            </p>

            <p>
              <strong>
                Discharge Medications:
              </strong>{" "}
              {
                selectedReferral.discharge_medications ||
                "Not recorded"
              }
            </p>

            <p>
              <strong>
                Follow-up Plan:
              </strong>{" "}
              {
                selectedReferral.follow_up_plan ||
                "Not recorded"
              }
            </p>

            <p>
              <strong>
                Discharged At:
              </strong>{" "}
              {
                selectedReferral.discharged_at
                  ? new Date(
                      selectedReferral.discharged_at
                    ).toLocaleString()
                  : "Not discharged"
              }
            </p>

            <hr />

            {/* BACK */}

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
              copyLabel="REFERRING FACILITY COPY"
            />

          </div>

        </div>

      )}

    </>
  );
}
