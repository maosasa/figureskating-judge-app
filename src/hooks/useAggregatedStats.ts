import { useCallback, useEffect, useState } from 'react'
import { competitionData } from '../data/masterData'
import { isFirebaseConfigured } from '../lib/firebase'
import { firestoreAggregatedStatsProvider } from '../lib/scoreRepository'

export interface RankBucket {
  label: string
  count: number
}

export interface ElementAggregate {
  order: number
  plannedCode: string
  averageGoe: number
  goeHistogram: number[]
}

export interface AggregatedStats {
  entryId: string
  sampleCount: number
  averageTotal: number
  averageTes: number
  averagePcs: number
  averageGoe: number
  rankDistribution: RankBucket[]
  elementStats: ElementAggregate[]
  updatedAt: string
}

export interface AggregatedStatsProvider {
  getForEntry(entryId: string): Promise<AggregatedStats>
}

function stableHash(value: string): number {
  return [...value].reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) % 997, 7)
}

function createMockStats(entryId: string): AggregatedStats {
  const entry = competitionData.entries.find((candidate) => candidate.id === entryId)
  if (!entry) throw new Error(`統計対象のエントリーが見つかりません: ${entryId}`)

  const hash = stableHash(entryId)
  const sampleCount = 860 + hash
  const rankShares = [0.12, 0.18, 0.21, 0.49]
  const rankLabels = ['1位', '2位', '3位', '4〜6位']
  let assignedCount = 0
  const rankDistribution = rankShares.map((share, index) => {
    const count = index === rankShares.length - 1
      ? sampleCount - assignedCount
      : Math.round(sampleCount * share)
    assignedCount += count
    return { label: rankLabels[index], count }
  })

  const elementStats = entry.planned_elements.map((element) => {
    const elementHash = stableHash(`${entryId}-${element.order}`)
    const averageGoe = Math.round((((elementHash % 41) - 8) / 10) * 100) / 100
    const histogram = Array.from({ length: 11 }, (_, index) => {
      const distanceFromAverage = Math.abs(index - (5 + averageGoe))
      return Math.max(2, Math.round(sampleCount / (distanceFromAverage * 4 + 8)))
    })
    return {
      order: element.order,
      plannedCode: element.default_code,
      averageGoe,
      goeHistogram: histogram,
    }
  })

  const averageTotal = 118 + (hash % 540) / 100
  const averagePcs = entry.division === 'JUNIOR' ? 58 + (hash % 600) / 100 : 65 + (hash % 700) / 100
  const averageTes = Math.round((averageTotal - averagePcs) * 100) / 100
  const averageGoe = elementStats.length
    ? Math.round((elementStats.reduce((sum, element) => sum + element.averageGoe, 0) / elementStats.length) * 100) / 100
    : 0
  const updatedAt = new Date(Math.floor(Date.now() / 300_000) * 300_000).toISOString()

  return {
    entryId,
    sampleCount,
    averageTotal,
    averageTes,
    averagePcs,
    averageGoe,
    rankDistribution,
    elementStats,
    updatedAt,
  }
}

export const mockAggregatedStatsProvider: AggregatedStatsProvider = {
  async getForEntry(entryId) {
    await new Promise((resolve) => window.setTimeout(resolve, 120))
    return createMockStats(entryId)
  },
}

const defaultAggregatedStatsProvider = isFirebaseConfigured
  ? firestoreAggregatedStatsProvider
  : mockAggregatedStatsProvider

export function useAggregatedStats(
  entryId: string | undefined,
  provider: AggregatedStatsProvider = defaultAggregatedStatsProvider,
) {
  const [stats, setStats] = useState<AggregatedStats | null>(null)
  const [loading, setLoading] = useState(Boolean(entryId))
  const [error, setError] = useState<Error | null>(null)
  const [refreshVersion, setRefreshVersion] = useState(0)
  const refresh = useCallback(() => setRefreshVersion((version) => version + 1), [])

  useEffect(() => {
    let active = true
    if (!entryId) {
      setStats(null)
      setLoading(false)
      setError(null)
      return () => {
        active = false
      }
    }
    const activeEntryId = entryId

    function refresh(showLoading: boolean) {
      if (showLoading) setLoading(true)
      setError(null)
      provider.getForEntry(activeEntryId).then((result) => {
        if (active) setStats(result)
      }).catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause : new Error(String(cause)))
      }).finally(() => {
        if (active && showLoading) setLoading(false)
      })
    }

    refresh(true)
    const intervalId = window.setInterval(() => refresh(false), 5 * 60 * 1000)

    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [entryId, provider, refreshVersion])

  return { stats, loading, error, refresh }
}
