import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase.js";
import { monthlyPeriod } from "../../lib/reportingUtils.js";
import { projectAggregateRows, REPORT_DATASETS } from "../../lib/publicHealthReports.js";

const palette = ["#006856","#274884","#a04714","#703989","#006b88","#87435a"];
const indicators = [["Recorded","referral_count"],["Acknowledged","acknowledged_count"],["Arrived","arrival_confirmed_count"],["Assessed","assessment_completed_count"],["Completed","referral_completed_count"]];
const show = value => value == null ? "Withheld" : value.toLocaleString("en-NG");

function Trend({month, current}) {
  const [history,setHistory] = useState(null);
  useEffect(() => {
    let active = true;
    const [year,m] = month.split("-").map(Number);
    const def = REPORT_DATASETS.find(item => item.key === "volume");
    Promise.all(Array.from({length:5},async (_,index) => {
      const date = new Date(Date.UTC(year,m-6+index,1)).toISOString().slice(0,7);
      try {
        const period = monthlyPeriod(date);
        const {data,error} = await supabase.rpc(def.rpc,{p_start_date:period.start,p_end_date:period.end});
        if (error || data?.length !== 1) throw new Error();
        return {date,value:projectAggregateRows(data,def.columns)[0].referral_count};
      } catch { return {date,missing:true}; }
    })).then(rows => {if(active) setHistory(rows);});
    return () => {active=false;};
  },[month]);
  if (!history) return <p>Loading six months of referral totals…</p>;
  const rows = [...history,{date:month,value:current?.referral_count,missing:!current}];
  const max = Math.max(1,...rows.map(row => row.value ?? 0));
  const y = value => 112 - 96 * value / max;
  return <>
    {rows.some(row=>row.value>0) ? <svg viewBox="0 0 320 128" aria-hidden="true">
      {[16,64,112].map(v => <path key={v} d={"M10 "+v+" H310"} stroke="#c5d3da"/>)}
      {rows.map(({value,date},i) => value == null ? null : <g key={date}>
        {rows[i-1]?.value != null && <line x1={i*58-43} y1={y(rows[i-1].value)} x2={15+i*58} y2={y(value)} stroke="#006856" strokeWidth="3"/>}
        <circle cx={15+i*58} cy={y(value)} r="4" fill="#006856"/>
      </g>)}
    </svg> : <p>{rows.some(row=>row.value===0) ? "All visible monthly counts are zero. Gaps are listed below." : "No visible totals for this period."}</p>}
    {rows.map(row => <div className="figure-row" key={row.date}><span>{row.date}</span><strong>{row.missing ? "Unavailable" : show(row.value)}</strong></div>)}
  </>;
}

export default function ReferralFigures({report,month}) {
  const current = report.datasets.find(item => item.key==="volume")?.rows[0];
  const paths = report.datasets.find(item => item.key==="pathways").rows;
  const visible = paths.filter(row => row.referral_count > 0);
  const total = visible.reduce((sum,row) => sum+row.referral_count,0);
  const max = Math.max(1,...indicators.map(([,key]) => current?.[key] ?? 0));
  const hidden = current && indicators.every(([,key]) => current[key] == null);
  const stops = visible.map((row,i) => {
    const start = visible.slice(0,i).reduce((sum,item)=>sum+item.referral_count,0);
    return palette[i%palette.length]+" "+100*start/total+"% "+100*(start+row.referral_count)/total+"%";
  });
  return <section aria-label="Monthly referral charts" className={hidden && !total ? "report-figures compact-figures" : "report-figures"}>
    <article><h3>Referral milestones</h3>
      {hidden ? <p>All five milestone counts are withheld for this month. Counts below five and related totals may be hidden to protect confidentiality. Withheld does not mean zero.</p> : current ? indicators.map(([label,key]) => <div key={key}>
        <div className="figure-row"><span>{label}</span><strong>{show(current[key])}</strong></div>
        {current[key]!=null && <div className="figure-track"><div style={{width:100*current[key]/max+"%"}}/></div>}
      </div>) : <p>No volume data available.</p>}
    </article>
    <article><h3>Referral pathways</h3>
      {total ? <><div aria-hidden="true" className="pathway-pie" style={{background:"conic-gradient("+stops.join(",")+")"}}/>
      {visible.map((row,i) => <div className="figure-row" key={i}><span><i style={{background:palette[i%palette.length]}}/>{row.sending_facility_type} → {row.receiving_facility_type}</span><strong>{show(row.referral_count)} · {(100*row.referral_count/total).toFixed(1)}%</strong></div>)}</> : <p>No pathway shares can be plotted for this month. Only visible positive counts are included.</p>}
      {total > 0 && <p>Shares use visible counts only. Withheld pathways are excluded.</p>}
    </article>
    <article><h3>Monthly referrals</h3><Trend key={month} month={month} current={current}/></article>
  </section>;
}