import {
  collection,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore'
import { competitionData } from '../data/masterData'
import type { AggregatedStats, AggregatedStatsProvider } from '../hooks/useAggregatedStats'
import type { CompetitionEntry } from '../types/competition'
import type { ProgramScore, ScoredElement } from '../types/scoring'
import { calculateElementScore, getRepeatReducedSoloElementIds } from './scoringEngine'
import { auth, db } from './firebase'

interface SubmitScoreInput {
  entry: CompetitionEntry
  score: ProgramScore
  elements: ScoredElement[]
}

export async function submitScoreWithStats({
  entry,
  score,
  elements,
}: SubmitScoreInput): Promise<void> {
  if (!db || !auth?.currentUser) {
    throw new Error('採点を保存するにはFirebaseの匿名認証が必要です。')
  }
  if (
    !Number.isFinite(score.total) ||
    score.total < 0 ||
    score.total > 400 ||
    !Number.isFinite(score.tes) ||
    !Number.isFinite(score.pcs)
  ) {
    throw new Error('採点結果が保存可能な範囲外です。')
  }

  const repeatReducedIds = getRepeatReducedSoloElementIds(entry, elements)
  const scoreRef = doc(collection(db, 'scores'))
  const statsRef = doc(db, 'stats_summary', entry.id)
  const batch = writeBatch(db)

  batch.set(scoreRef, {
    entryId: entry.id,
    category: entry.category,
    segment: entry.segment,
    total: score.total,
    tes: score.tes,
    pcs: score.pcs,
    deductions: score.deductions,
    elements: elements.map((element) => ({
      order: element.order,
      code: element.code,
      plannedCode: element.plannedCode,
      goeGrade: element.goeGrade,
      isSecondHalf: element.isSecondHalf,
      isNv: element.isNv,
      isFall: element.isFall,
      score: calculateElementScore(
        element,
        undefined,
        repeatReducedIds.has(element.id),
      ).score,
    })),
    uid: auth.currentUser.uid,
    createdAt: serverTimestamp(),
  })

  batch.set(statsRef, {
    entryId: entry.id,
    sampleCount: increment(1),
    totalSum: increment(score.total),
    tesSum: increment(score.tes),
    pcsSum: increment(score.pcs),
    updatedAt: serverTimestamp(),
    lastScoreId: scoreRef.id,
  }, { merge: true })

  await batch.commit()
}

function readNumber(
  value: unknown,
  field: string,
  entryId: string,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`統計データ ${entryId} の ${field} が不正です。`)
  }
  return value
}

export const firestoreAggregatedStatsProvider: AggregatedStatsProvider = {
  async getForEntry(entryId): Promise<AggregatedStats> {
    if (!db) throw new Error('Firebaseが設定されていないため、統計を取得できません。')

    const snapshot = await getDoc(doc(db, 'stats_summary', entryId))
    const entry = competitionData.entries.find((candidate) => candidate.id === entryId)
    if (!entry) throw new Error(`統計対象のエントリーが見つかりません: ${entryId}`)

    if (!snapshot.exists()) {
      return {
        entryId,
        sampleCount: 0,
        averageTotal: 0,
        averageTes: 0,
        averagePcs: 0,
        averageGoe: 0,
        rankDistribution: [],
        elementStats: [],
        updatedAt: new Date(0).toISOString(),
      }
    }

    const data = snapshot.data()
    const sampleCount = readNumber(data.sampleCount, 'sampleCount', entryId)
    if (!Number.isInteger(sampleCount) || sampleCount < 1) {
      throw new Error(`統計データ ${entryId} の sampleCount が不正です。`)
    }

    const totalSum = readNumber(data.totalSum, 'totalSum', entryId)
    const tesSum = readNumber(data.tesSum, 'tesSum', entryId)
    const pcsSum = readNumber(data.pcsSum, 'pcsSum', entryId)
    const updatedAt = data.updatedAt

    return {
      entryId,
      sampleCount,
      averageTotal: totalSum / sampleCount,
      averageTes: tesSum / sampleCount,
      averagePcs: pcsSum / sampleCount,
      averageGoe: 0,
      rankDistribution: [],
      elementStats: [],
      updatedAt: updatedAt && typeof updatedAt === 'object' && 'toDate' in updatedAt
        && typeof updatedAt.toDate === 'function'
        ? updatedAt.toDate().toISOString()
        : new Date(0).toISOString(),
    }
  },
}
