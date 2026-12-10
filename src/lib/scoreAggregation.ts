export interface ScoreTotals {
  total: number
  tes: number
  pcs: number
}

export interface ScoreAggregateTotals extends ScoreTotals {
  sampleCount: number
}

export function calculateAggregateUpdate(
  aggregate: ScoreAggregateTotals | null,
  previousScore: ScoreTotals | null,
  nextScore: ScoreTotals,
): ScoreAggregateTotals {
  if (!aggregate && previousScore) {
    throw new Error('既存スコアがあるのに集計データがありません。')
  }

  const sampleCount = (aggregate?.sampleCount ?? 0) + (previousScore ? 0 : 1)
  const next = {
    sampleCount,
    total: roundToTwo((aggregate?.total ?? 0) + nextScore.total - (previousScore?.total ?? 0)),
    tes: roundToTwo((aggregate?.tes ?? 0) + nextScore.tes - (previousScore?.tes ?? 0)),
    pcs: roundToTwo((aggregate?.pcs ?? 0) + nextScore.pcs - (previousScore?.pcs ?? 0)),
  }

  if (
    !Number.isInteger(next.sampleCount)
    || next.sampleCount < 1
    || [next.total, next.tes, next.pcs].some((value) => !Number.isFinite(value) || value < -0.005)
  ) {
    throw new Error('更新後の集計値が不正です。')
  }

  return {
    sampleCount: next.sampleCount,
    total: Math.max(0, next.total),
    tes: Math.max(0, next.tes),
    pcs: Math.max(0, next.pcs),
  }
}

function roundToTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}
