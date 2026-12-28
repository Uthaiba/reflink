export function formatPatientAge(ageInMonths) {
  const months = Number(ageInMonths);
  if (!Number.isFinite(months) || months < 0) return "Age not recorded";
  const wholeMonths = Math.floor(months);
  if (wholeMonths < 12) return `${wholeMonths} ${wholeMonths === 1 ? "month" : "months"}`;
  const years = Math.floor(wholeMonths / 12);
  const remainingMonths = wholeMonths % 12;
  if (remainingMonths === 0) return `${years} ${years === 1 ? "year" : "years"}`;
  return `${years} ${years === 1 ? "year" : "years"} ${remainingMonths} ${remainingMonths === 1 ? "month" : "months"}`;
}

export function normalizePatientAgeToMonths(value, unit) {
  if (value === "" || value === null || value === undefined) return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  return unit === "years" ? Math.round(numeric * 12) : Math.round(numeric);
}

export function getStatusLabel(status) {
  if (!status) return "Unknown";

  const labels = {
    sent: "New Referral",
    acknowledged: "Acknowledged",
    patient_arrived: "Patient Arrived",
    under_assessment: "Under Assessment",
    admitted: "Admitted",
    discharged: "Discharged",
    referred_again: "Re-referred",
    completed: "Completed",
    cancelled: "Cancelled",
  };

  return labels[status] || String(status)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}
