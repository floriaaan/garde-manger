import { useEffect, useMemo, useState } from 'react'
import { loadPasswordEstimator } from './load-password-estimator.js'

type Score = 0 | 1 | 2 | 3 | 4
type Estimate = (password: string, userInputs: string[]) => { score: Score }

/**
 * The strength of a password being chosen, `null` while it is not known: the
 * dictionary behind it is large, so it loads with the form and not with the
 * app. It only advises — signing up never waits for it, nor fails without it.
 */
export function usePasswordStrength(password: string, name: string, email: string): Score | null {
  const [estimate, setEstimate] = useState<Estimate | null>(null)

  useEffect(() => {
    let mounted = true
    loadPasswordEstimator().then(
      (loaded) => { if (mounted) setEstimate(() => loaded) },
      () => undefined,
    )
    return () => { mounted = false }
  }, [])

  return useMemo(() => {
    if (!estimate) return null
    return password ? estimate(password.slice(0, 100), [name, email]).score : 0
  }, [estimate, password, name, email])
}
