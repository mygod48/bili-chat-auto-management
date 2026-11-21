import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchStats } from '../api.ts'
import type { StatsPayload } from '../types.ts'

export function useStats(instanceId: string): {
  payload: StatsPayload | null
  error: string | null
  rateText: string
  reload: () => Promise<void>
} {
  const [payload, setPayload] = useState<StatsPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [rateText, setRateText] = useState('0')
  const rateAt = useRef(0)
  const alive = useRef(true)

  const reload = useCallback(async () => {
    try {
      const next = await fetchStats(instanceId)
      if (!alive.current) return
      setPayload(next)
      setError(null)
      const now = Date.now()
      if (!next.overview.danmuEnabled) {
        rateAt.current = 0
        setRateText('0')
      } else if (rateAt.current === 0 || now - rateAt.current >= 10_000) {
        rateAt.current = now
        setRateText(String(next.overview.danmuPerMin || 0))
      }
    } catch {
      if (alive.current) setError('统计没有读到')
    }
  }, [instanceId])

  useEffect(() => {
    alive.current = true
    const timer = window.setInterval(() => {
      void reload()
    }, 1000)
    void reload()
    return () => {
      alive.current = false
      window.clearInterval(timer)
    }
  }, [reload])

  return { payload, error, rateText, reload }
}
