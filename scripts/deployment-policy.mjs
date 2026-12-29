const staging = 'https://rcskuzmvyugbanygizri.supabase.co'
const production = 'https://uwwzbljufqbzkjflpnll.supabase.co'

export function deploymentPolicy(env) {
  if (!env.VERCEL && !env.VERCEL_ENV) return null
  const candidate = env.VERCEL_GIT_COMMIT_REF === 'v2.4/completion'
  const url = env.VITE_SUPABASE_URL
  if (candidate && env.VERCEL_ENV !== 'preview') throw new Error('V2.4 candidate requires Preview')
  if (candidate && url !== staging) throw new Error('V2.4 preview requires synthetic staging')
  if (env.VERCEL_ENV === 'production' && url !== production) throw new Error('Unexpected production backend')
  if (![staging, production].includes(url) || !env.VITE_SUPABASE_ANON_KEY?.trim()) throw new Error('Missing or unknown Supabase configuration')
  if (candidate) {
    for (const flag of ['VITE_ENCRYPTED_DRAFTS_ENABLED','VITE_ATOMIC_INVESTIGATIONS_ENABLED','VITE_ATOMIC_CLINICAL_SAVES_ENABLED']) {
      if (env[flag] !== 'true') throw new Error('Missing Preview setting ' + flag)
    }
  }
  return "connect-src 'self' " + url + ' ' + url.replace('https:', 'wss:') + "; img-src 'self' data: blob: " + url
}
