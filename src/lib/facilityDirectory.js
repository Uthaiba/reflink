import board from "../data/yobeWardPhcc.json" with { type: "json" };

const normalize = value => (value || "").trim().toLowerCase().replace(/\s+/g, " ");
const phcName = name => normalize(name).replace(/\b(primary health\s*care cent(?:re|er)|primary health cent(?:re|er)|phcc?|phc)\b/g, "").trim();

const isPhc = type => ["phc", "phcc", "primary health centre", "primary health care centre", "primary healthcare centre", "primary health center", "primary health care center", "primary healthcare center"].includes(normalize(type));

export function findFacilityConflict(facilities, candidate, editingId = null) {
  return facilities.find(row => row.id && row.id !== editingId &&
    normalize(row.state) === normalize(candidate.state) &&
    normalize(row.lga) === normalize(candidate.lga) &&
    (isPhc(row.facility_type) && isPhc(candidate.facility_type)
      ? phcName(row.name) === phcName(candidate.name)
      : normalize(row.facility_type) === normalize(candidate.facility_type) && normalize(row.name) === normalize(candidate.name)) &&
    (!normalize(row.ward) || !normalize(candidate.ward) || normalize(row.ward) === normalize(candidate.ward))) || null;
}

export function facilityDirectory(facilities) {
  const enrolled = new Set();
  const matches = facilities.map(facility => {
    const candidates = normalize(facility.state) === "yobe" &&
      isPhc(facility.facility_type)
      ? board.filter(row => normalize(row.lga) === normalize(facility.lga) && phcName(row.name) === phcName(facility.name))
      : [];
    return {facility, match: candidates.length === 1 ? candidates[0] : null};
  });
  const items = matches.map(({facility, match}) => {
    if (match && matches.filter(entry => entry.match === match).length === 1) enrolled.add(match);
    const ward = facility.ward || (enrolled.has(match) && match.ward) || "";
    return {...facility, ward};
  });
  for (const row of board) {
    if (!enrolled.has(row)) items.push({...row, state: "Yobe", facility_type: "PHC", id: null});
  }
  return items.sort((a,b) => [a.state,a.lga,a.ward,a.name].join("|").localeCompare([b.state,b.lga,b.ward,b.name].join("|")));
}
