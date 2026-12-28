import test from 'node:test';
import assert from 'node:assert/strict';
import { referralJourney, filterReceivingReferrals, referralTimelineSteps, receivingReviewGuidance, isClosedReceivingReferral, searchLoadedReferrals } from '../src/lib/referralPresentation.js';

test('discharge does not invent formal closure and both events survive later closure', () => {
  const referral = { status: 'discharged', discharged_at: '2026-11-17T18:07:04Z' };
  let steps = referralJourney(referral);
  assert.equal(steps.find(s => s.key === 'discharged').timestamp, referral.discharged_at);
  assert.equal(steps.find(s => s.key === 'completed').timestamp, undefined);
  steps = referralJourney({ ...referral, completed_at: '2026-11-18T10:00:00Z' });
  assert.equal(steps.find(s => s.key === 'completed').timestamp, '2026-11-18T10:00:00Z');
  assert.equal(steps.find(s => s.key === 'discharged').timestamp, referral.discharged_at);
});

test('receiving views retain access to discharged and completed records', () => {
  const rows = ['sent','admitted','discharged','completed'].map(status => ({status}));
  assert.deepEqual(filterReceivingReferrals(rows).map(r => r.status), ['sent','admitted']);
  assert.deepEqual(filterReceivingReferrals(rows, 'closed').map(r => r.status), ['discharged','completed']);
  assert.deepEqual(filterReceivingReferrals(rows, 'all'), rows);
});

test('cancelled referrals remain accessible without appearing active', () => {
  const rows = [{ status: 'cancelled' }, { status: 'sent' }];
  assert.deepEqual(filterReceivingReferrals(rows, 'active'), [rows[1]]);
  assert.deepEqual(filterReceivingReferrals(rows, 'closed'), [rows[0]]);
  assert.deepEqual(filterReceivingReferrals(rows, 'all'), rows);
});

const time = '2026-11-18T10:00:00Z';
const stateFor = (referral, key) => referralTimelineSteps(referral).find(step => step.key === key)?.state;
const currentSteps = referral => referralTimelineSteps(referral).filter(step => step.state === 'current').map(step => step.key);

test('missing older timestamps never become current when a later clinical stage is known', () => {
  const referral = { status: 'patient_arrived', patient_arrived_at: time };
  assert.equal(stateFor(referral, 'created'), 'unrecorded');
  assert.equal(stateFor(referral, 'acknowledged'), 'unrecorded');
  assert.equal(stateFor(referral, 'arrived'), 'recorded');
  assert.deepEqual(currentSteps(referral), ['assessment']);
});

test('completed and cancelled records have no pending next action', () => {
  for (const status of ['completed', 'cancelled']) {
    const referral = { status, created_at: time };
    assert.deepEqual(currentSteps(referral), []);
    assert.equal(stateFor(referral, 'assessment'), 'unrecorded');
  }
});

test('admission and discharge show the appropriate next action without inventing timestamps', () => {
  const admitted = { status: 'admitted', assessment_completed_at: time };
  assert.equal(stateFor(admitted, 'admitted'), 'unrecorded');
  assert.deepEqual(currentSteps(admitted), ['discharged']);
  const discharged = { status: 'discharged', discharged_at: time };
  assert.equal(stateFor(discharged, 'discharged'), 'recorded');
  assert.deepEqual(currentSteps(discharged), ['completed']);
  assert.equal(referralJourney(discharged).find(step => step.key === 'completed').timestamp, undefined);
});

test('invalid dates and conflicting later events are not shown as current or completed', () => {
  const referral = { status: 'sent', created_at: 'bad date', patient_arrived_at: time };
  assert.equal(stateFor(referral, 'created'), 'invalid');
  assert.deepEqual(currentSteps(referral), []);
  assert.deepEqual(currentSteps({ status: 'unrecognised' }), []);
});

test('re-referral is distinct from confirmed receipt and remains active until closure or cancellation', () => {
  const referral = { status: 'referred_again', assessment_completed_at: time };
  assert.deepEqual(currentSteps(referral), ['completed']);
  assert.equal(filterReceivingReferrals([referral]).length, 1);
  assert.equal(isClosedReceivingReferral('referred_again'), false);
  assert.match(receivingReviewGuidance('referred_again'), /does not confirm receipt/);
  assert.match(receivingReviewGuidance('cancelled'), /cancelled/);
});

test('recorded observation assessment is not highlighted again as an unrecorded action', () => {
  const referral = { status: 'under_assessment', disposition: 'observation', assessment_completed_at: time };
  assert.deepEqual(currentSteps(referral), []);
  assert.equal(stateFor(referral, 'assessment'), 'recorded');
});

test('referral search is case-insensitive and limited to identifiers in the supplied view', () => {
  const rows = [
    { referral_number: 'REF-001', patient_identifier: 'Test-A', status: 'sent' },
    { referral_number: 'REF-002', patient_identifier: 'Test-B', status: 'completed', patient_phone: 'hidden-contact' },
    { referral_number: 'REF-003', patient_identifier: null, status: 'sent', clinical_summary: 'hidden-notes' },
  ];
  assert.deepEqual(searchLoadedReferrals(rows, '  ref-002 '), [rows[1]]);
  assert.deepEqual(searchLoadedReferrals(rows, 'TEST-a'), [rows[0]]);
  assert.deepEqual(searchLoadedReferrals(rows, 'hidden'), []);
  assert.deepEqual(searchLoadedReferrals(filterReceivingReferrals(rows), 'ref-002'), []);
  assert.equal(searchLoadedReferrals(rows, ' '), rows);
  assert.deepEqual(searchLoadedReferrals(rows, 'not present'), []);
});
