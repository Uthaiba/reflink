import ReferralFigures from "./ReferralFigures.jsx";
import AggregateChart from "./AggregateChart.jsx";
import { createAggregateDraft } from "../../lib/aggregatePresentation.js";
import "../../aggregate-reporting.css";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { loadPublicHealthReport } from "../../lib/publicHealthReports.js";
import { escapeCsvCell } from "../../lib/reportingUtils.js";

const label = (key) => key.replaceAll("_", " ");
const display = (value) => value == null ? "Suppressed / unavailable" : String(value);

export default function PublicHealthIntelligence() {
  const [month, setMonth] = useState("");
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [datasetKey, setDatasetKey] = useState("volume");
  const requestId = useRef(0);

  const [live,setLive] = useState(true);
  useEffect(() => {
    if (!report || !live || loading) return;
    const id = requestId.current;
    let pending = false;
    const refresh = async () => {
      if (document.hidden || !navigator.onLine || pending) return;
      pending = true;
      try {
        const next = await loadPublicHealthReport(supabase,month);
        if (id === requestId.current) setReport(next);
      } catch {
        if (id === requestId.current) { setReport(null); setError("Refresh failed. Generate the report again."); }
      } finally { pending = false; }
    };
    const timer = setInterval(refresh,60000);
    window.addEventListener("online",refresh);
    document.addEventListener("visibilitychange",refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online",refresh);
      document.removeEventListener("visibilitychange",refresh);
      if (requestId.current === id) requestId.current++;
    };
  },[report,month,live,loading]);
  const load = async (event) => {
    event.preventDefault();
    const id = ++requestId.current;
    setLoading(true); setError(""); setReport(null);
    try {
      const result = await loadPublicHealthReport(supabase, month);
      if (requestId.current === id) setReport(result);
    } catch (failure) {
      if (requestId.current === id) setError(failure.message);
    } finally { if (requestId.current === id) setLoading(false); }
  };

  const exportAggregate = (dataset) => {
    const rows = [
      ["REFLINK institutional aggregate report", dataset.title],
      ["Period", report.period.start, report.period.end],
      ["Limitations", "Referral activity only; not population incidence or prevalence. Suppressed values must not be reconstructed."],
      dataset.columns.map(label),
      ...dataset.rows.map((row) => dataset.columns.map((column) => display(row[column]))),
    ];
    const csv = rows.map((row) => row.map(escapeCsvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "reflink-aggregate-" + dataset.key + "-" + report.period.start + ".csv";
    anchor.click(); URL.revokeObjectURL(url);
  };

  const downloadDraft = () => {
    const url = URL.createObjectURL(new Blob([createAggregateDraft(report)], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "reflink-monthly-draft-" + report.period.start + ".txt";
    anchor.click(); URL.revokeObjectURL(url);
  };

  return <section className="dashboard-card health-reports" aria-labelledby="rphi-title">
    <header className="report-masthead">
      <div>
        <h2 id="rphi-title">Public Health Intelligence</h2>
        <p>Explore monthly referral activity across participating facilities.</p>
      </div>
      <img className="official-document-logo" src="/reflink-logo.png" alt="REFLINK" width="192" height="64" />
    </header>
    <form onSubmit={load}>
      <label htmlFor="rphi-month">Reporting month (Africa/Lagos)</label>
      <input id="rphi-month" type="month" required value={month} disabled={loading}
        onChange={(event) => { setMonth(event.target.value); setReport(null); }} />
      <button type="submit" className="primary-button" disabled={loading}>{loading ? "Loading aggregates..." : "Generate report"}</button>
    </form>
    <div role="status" aria-live="polite">{loading && "Retrieving monthly reports…"}</div>
    {error && <p role="alert">{error}</p>}
    {!report && !error && !loading && <p>Select a calendar month to retrieve the approved aggregate reports.</p>}
    {report && <>
      <p role="status">Reporting period {report.period.start} to {report.period.end}. Retrieved {new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(new Date(report.generatedAt))} (Lagos). Current or future months may be incomplete.</p>
      <label className="refresh-choice"><input type="checkbox" checked={live} onChange={event=>setLive(event.target.checked)}/> Refresh every minute while visible</label>
      <ReferralFigures key={report.generatedAt} report={report} month={month}/>
      <label htmlFor="rphi-dataset">Report to explore</label>
      <select id="rphi-dataset" className="rphi-dataset" value={datasetKey}
        onChange={(event) => setDatasetKey(event.target.value)}>
        {report.datasets.map((dataset) => <option key={dataset.key} value={dataset.key}>{dataset.title}</option>)}
      </select>
      {report.datasets.filter((dataset) => dataset.key === datasetKey).map((dataset) => <section key={dataset.key}>
        <h3>{dataset.title}</h3>
        {dataset.key === "continuity" && <p>Among referrals discharged in the selected month, each referral counts once for each documented milestone as of retrieval. A contact attempt alone does not count as a performed encounter.</p>}
        <button type="button" className="secondary-button" onClick={() => exportAggregate(dataset)}>Download {dataset.title} CSV</button>
        {dataset.rows.length > 1 && <AggregateChart dataset={dataset} />}
        {!dataset.rows.length ? <p>No aggregate rows are available for this period.</p> :
          <div className="table-wrapper rphi-table" role="region" aria-label={dataset.title + " data table"} tabIndex={0}><table>
            <caption>{dataset.title}; {report.period.start} to {report.period.end}</caption>
            <thead><tr>{dataset.columns.map((column) => <th scope="col" key={column}>{label(column)}</th>)}</tr></thead>
            <tbody>{dataset.rows.map((row, index) => <tr key={index}>{dataset.columns.map((column) => <td key={column}>{display(row[column])}</td>)}</tr>)}</tbody>
          </table></div>}
      </section>)}
      <details open className="aggregate-draft">
        <summary>Monthly findings and downloadable review draft</summary>
<p>
  {report.period.start} to {report.period.end}
  {" · Participating facilities · Draft for review"}
</p>

{report.datasets
  .filter((dataset) => dataset.key === "volume")
  .map((dataset) => {
    const row = dataset.rows[0];
    if (!row) {
      return <p key={dataset.key}>No referral-volume summary was returned for this month.</p>;
    }

    const measures = [
      ["Referrals recorded", "referral_count"],
      ["Acknowledged", "acknowledged_count"],
      ["Arrival confirmed", "arrival_confirmed_count"],
      ["Assessment completed", "assessment_completed_count"],
      ["Referral completed", "referral_completed_count"],
    ];

    return (
      <div key={dataset.key} className="table-wrapper rphi-table">
        <table>
          <caption>Recorded referral milestones for the reporting month</caption>
          <thead>
            <tr><th scope="col">Measure</th><th scope="col">Count</th></tr>
          </thead>
          <tbody>
            {measures.map(([title, field]) => (
              <tr key={field}>
                <th scope="row">{title}</th>
                <td>{display(row[field])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  })}

<h4>Review notes</h4>
<ul>
  <li>Check whether participating facilities recorded all expected referral updates.</li>
  <li>Review missing milestones before drawing conclusions about patient outcomes.</li>
  <li>Keep withheld counts confidential when sharing this report.</li>
</ul>

<details>
  <summary>View sources and full review draft</summary>
  <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
    {createAggregateDraft(report)}
  </pre>
</details>

<button type="button" className="secondary-button" onClick={downloadDraft}>
  Download draft for review
</button>
      </details>
      <section><h3>Indicator methodology</h3>
        <p>Coverage depends on participation, recording completeness and referral selection. These reports describe recorded referrals. Missing and suppressed counts are distinct from zero. Review disclosure risk before sharing externally.</p>
        <p>Counts use the server's month boundaries in Africa/Lagos and exclude synthetic referrals. Facility reporting coverage describes system participation, not service availability or catchment population. Positive counts below five, complementary cells and unverified suppression metadata are withheld. Multiple reports can introduce disclosure risks; do not combine outputs to recover suppressed values.</p>
        <p>Changes in volume may reflect recording or participation changes. They require human investigation and do not establish disease outbreaks.</p>
      </section>
    </>}
  </section>;
}
