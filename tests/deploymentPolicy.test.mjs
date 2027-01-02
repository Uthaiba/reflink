import test from 'node:test'
import assert from 'node:assert/strict'
import { deploymentPolicy } from '../scripts/deployment-policy.mjs'

const preview = {
  VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'v2.4/completion',
  VITE_SUPABASE_URL: 'https://rcskuzmvyugbanygizri.supabase.co', VITE_SUPABASE_ANON_KEY: 'fixture',
  VITE_ENCRYPTED_DRAFTS_ENABLED: 'true', VITE_ATOMIC_INVESTIGATIONS_ENABLED: 'true',
  VITE_ATOMIC_CLINICAL_SAVES_ENABLED: 'true'
}
test('release preview only permits staging', () => {
  const policy = deploymentPolicy(preview)
  assert.ok(policy.includes(preview.VITE_SUPABASE_URL))
  assert.ok(!policy.includes('uwwzbljufqbzkjflpnll.supabase.co'))
  for (const url of ['', 'https://uwwzbljufqbzkjflpnll.supabase.co', preview.VITE_SUPABASE_URL + '.invalid']) {
    assert.throws(() => deploymentPolicy({...preview,VITE_SUPABASE_URL:url}))
  }
  assert.throws(() => deploymentPolicy({...preview,VERCEL_ENV:'production'}))
  assert.throws(() => deploymentPolicy({...preview,VITE_ATOMIC_CLINICAL_SAVES_ENABLED:'false'}))
  assert.throws(() => deploymentPolicy({...preview,VITE_SUPABASE_ANON_KEY:''}))
})
test('production stays isolated and local builds remain available', () => {
  const main = {...preview,VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main'}
  assert.throws(() => deploymentPolicy(main))
  assert.ok(!deploymentPolicy({...main,VITE_SUPABASE_URL:'https://uwwzbljufqbzkjflpnll.supabase.co'}).includes('rcskuzmvyugbanygizri.supabase.co'))
  assert.equal(deploymentPolicy({}),null)
})

test('v2.4 pilot branches cannot inherit the production backend', () => {
  const pilot = {...preview, VERCEL_GIT_COMMIT_REF:'v2.4/offline-reconnect'}
  assert.match(deploymentPolicy(pilot), /rcskuzmvyugbanygizri/)
  assert.throws(() => deploymentPolicy({...pilot,VITE_SUPABASE_URL:'https://uwwzbljufqbzkjflpnll.supabase.co'}))
  assert.throws(() => deploymentPolicy({...pilot,VERCEL_ENV:'production'}))
})
