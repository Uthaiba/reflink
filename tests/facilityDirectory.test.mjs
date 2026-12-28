import test from "node:test";
import assert from "node:assert/strict";
import { facilityDirectory, findFacilityConflict } from "../src/lib/facilityDirectory.js";

test("Board register contains 127 named centres across 17 LGAs", () => {
  const rows = facilityDirectory([]);
  assert.equal(rows.length, 127);
  assert.equal(new Set(rows.map(row => row.lga)).size, 17);
  assert.ok(rows.every(row => row.ward && row.name && row.id === null));
});
test("preserves live IDs and matches a unique PHC in the same state and LGA", () => {
  const phc = {id:"a", name:"Buni Yadi Primary Health Care Centre", state:"Yobe", lga:"Gujba", facility_type:"PHC"};
  const hospital = {...phc, id:"b", facility_type:"Private Hospital", ward:"Other ward"};
  const otherState = {...phc, id:"c", state:"Borno"};
  const rows = facilityDirectory([phc,hospital,otherState]);
  assert.equal(rows.length,129);
  assert.equal(rows.find(row=>row.id==="a").ward,"Buni Yadi");
  assert.equal(rows.find(row=>row.id==="b").ward,"Other ward");
  assert.equal(rows.find(row=>row.id==="c").ward,"");
  const ambiguous = facilityDirectory([phc,{...phc,id:"d"}]);
  assert.equal(ambiguous.length,129);
  assert.equal(ambiguous.find(row=>row.id==="a").ward,"");
});

test("registration detects PHC aliases without blocking edits to the same record", () => {
  const row = {id:"a", name:"Buni Yadi PHCC", state:"Yobe", lga:"Gujba", facility_type:"PHC"};
  const candidate = {...row, name:"Buni Yadi Primary Health Care Centre", facility_type:"Primary Health Care Centre"};
  assert.equal(findFacilityConflict([row], candidate), row);
  assert.equal(findFacilityConflict([row], candidate, "a"), null);
  assert.equal(findFacilityConflict([row], {...candidate, lga:"Bade"}), null);
  assert.equal(findFacilityConflict([row], {...candidate, facility_type:"General Hospital"}), null);
  assert.equal(facilityDirectory([candidate]).find(item => item.id === "a").ward, "Buni Yadi");
});
