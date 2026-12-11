import { doc, getDoc, runTransaction, serverTimestamp } from 'firebase/firestore'
import { competitionData, sovByCode } from '../data/masterData'
import type { AggregatedStats, AggregatedStatsProvider } from '../hooks/useAggregatedStats'
import type { CompetitionEntry } from '../types/competition'
import type { PcsValues, ProgramScore, ScoredElement } from '../types/scoring'
import { calculateAggregateUpdate, type ScoreAggregateTotals, type ScoreTotals } from './scoreAggregation'
import { createScoredElement } from './elementParser'
import { calculateFallDeduction, calculateProgramScore } from './scoringEngine'
import { auth, db } from './firebase'

export interface SavedProgramScore extends ScoreTotals {
  uid: string
  programId: string
  entryId: string
  category: CompetitionEntry['category']
  segment: CompetitionEntry['segment']
  elements: ScoredElement[]
  pcsValues: PcsValues
  deductions: number
  deductionExtra: number
  needsResave?: boolean
}

export type SavedProgramScoreLoadResult =
  | { status: 'saved'; score: SavedProgramScore }
  | { status: 'not-found' }
  | { status: 'load-error'; error: Error }
  | { status: 'incompatible'; error: Error }

export type SavedProgramScoreReader = (
  entry: CompetitionEntry,
  uid: string,
) => Promise<unknown | null>

export interface SaveProgramScoreInput {
  uid: string
  entry: CompetitionEntry
  score: ProgramScore
  elements: ScoredElement[]
  pcsValues: PcsValues
  deductionExtra: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readNumber(value: unknown, field: string, entryId: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`統計データ ${entryId} の ${field} が不正です。`)
  }
  return value
}

function readScoreTotals(data: Record<string, unknown>, entryId: string): ScoreTotals {
  const total = readNumber(data.total, 'total', entryId)
  const tes = readNumber(data.tes, 'tes', entryId)
  const pcs = readNumber(data.pcs, 'pcs', entryId)
  if (total < 0 || total > 400 || tes < 0 || tes > 400 || pcs < 0 || pcs > 400) {
    throw new Error(`保存済みスコア ${entryId} の値が範囲外です。`)
  }
  return { total, tes, pcs }
}

function readAggregate(
  data: Record<string, unknown>,
  entryId: string,
): ScoreAggregateTotals {
  const sampleCount = readNumber(data.sampleCount, 'sampleCount', entryId)
  if (!Number.isInteger(sampleCount) || sampleCount < 1) {
    throw new Error(`統計データ ${entryId} の sampleCount が不正です。`)
  }
  const aggregate = {
    sampleCount,
    total: readNumber(data.totalSum, 'totalSum', entryId),
    tes: readNumber(data.tesSum, 'tesSum', entryId),
    pcs: readNumber(data.pcsSum, 'pcsSum', entryId),
  }
  if ([aggregate.total, aggregate.tes, aggregate.pcs].some(
    (value) => value < 0 || value > sampleCount * 400,
  )) {
    throw new Error(`統計データ ${entryId} の合計値が範囲外です。`)
  }
  return aggregate
}

function copyElements(elements: ScoredElement[]): ScoredElement[] {
  return elements.map((element) => ({
    ...element,
    jumps: element.jumps.map((jump) => {
      const { calls, ...part } = jump
      return calls ? { ...part, calls: { ...calls } } : part
    }),
  }))
}

export function createSavedProgramScore(input: SaveProgramScoreInput): SavedProgramScore {
  if (!input.uid) throw new Error('保存する採点にはUIDが必要です。')
  if (
    !Number.isInteger(input.deductionExtra)
    || input.deductionExtra < 0
    || input.deductionExtra > 3
  ) {
    throw new Error('追加減点は0〜3の整数で指定してください。')
  }
  const recalculated = calculateProgramScore(
    input.entry,
    input.elements,
    input.pcsValues,
    calculateFallDeduction(
      input.entry.division,
      input.elements.filter((element) => element.isFall).length,
    ) + input.deductionExtra,
    sovByCode,
  )
  if (
    !sameScore(recalculated.total, input.score.total)
    || !sameScore(recalculated.tes, input.score.tes)
    || !sameScore(recalculated.pcs, input.score.pcs)
    || !sameScore(recalculated.deductions, input.score.deductions)
  ) {
    throw new Error('保存する採点内容と計算済みスコアが一致しません。')
  }

  return {
    uid: input.uid,
    programId: input.entry.id,
    entryId: input.entry.id,
    category: input.entry.category,
    segment: input.entry.segment,
    elements: copyElements(input.elements),
    pcsValues: { ...input.pcsValues },
    deductions: recalculated.deductions,
    deductionExtra: input.deductionExtra,
    total: recalculated.total,
    tes: recalculated.tes,
    pcs: recalculated.pcs,
  }
}

function sameScore(left: number, right: number): boolean {
  return Math.abs(left - right) < 0.005
}

function isJumpElementKind(
  value: unknown,
): value is Exclude<ScoredElement['jumpElementKind'], null> {
  return value === 'SOLO' || value === 'COMBINATION' || value === 'SEQUENCE'
}

function parseSavedElements(
  value: unknown,
  entry: CompetitionEntry,
): ScoredElement[] {
  if (!Array.isArray(value) || value.length !== entry.planned_elements.length) {
    throw new Error(`保存済みスコア ${entry.id} の要素一覧が不正です。`)
  }

  const elements = value.map((item, index) => {
    if (!isRecord(item)) throw new Error(`保存済み要素 ${index + 1} が不正です。`)
    const {
      id,
      order,
      code,
      plannedCode,
      isSecondHalf,
      isNv,
      isFall,
      goeGrade,
      isComboBonus,
    } = item
    if (
      typeof id !== 'string'
      || typeof order !== 'number'
      || !Number.isInteger(order)
      || typeof code !== 'string'
      || typeof plannedCode !== 'string'
      || typeof isSecondHalf !== 'boolean'
      || typeof isNv !== 'boolean'
      || typeof isFall !== 'boolean'
      || typeof goeGrade !== 'number'
      || !Number.isInteger(goeGrade)
      || goeGrade < -5
      || goeGrade > 5
      || (isComboBonus !== undefined && typeof isComboBonus !== 'boolean')
    ) {
      throw new Error(`保存済み要素 ${index + 1} の内容が不正です。`)
    }

    const element = createScoredElement(code, order, {
      id,
      isSecondHalf,
      plannedCode,
    }, sovByCode)
    const plan = entry.planned_elements.find((planned) => planned.order === order)
    if (!plan || plan.category !== element.category) {
      throw new Error(`保存済み要素 ${order} のカテゴリが一致しません。`)
    }

    let jumpElementKind: ScoredElement['jumpElementKind'] = null
    if (element.category === 'JUMP') {
      if (!isJumpElementKind(item.jumpElementKind)) {
        throw new Error(`保存済み要素 ${order} のジャンプ種別が不正です。`)
      }
      if (
        isComboBonus === true
        && element.jumps.filter((jump) => jump.type !== 'Eu' && jump.rotations !== 0).length !== 1
      ) {
        throw new Error(`保存済み要素 ${order} の+COMBO設定が不正です。`)
      }
      jumpElementKind = item.jumpElementKind
    } else if (item.jumpElementKind !== null || isComboBonus === true) {
      throw new Error(`保存済み要素 ${order} のジャンプ種別が不正です。`)
    }

    return {
      ...element,
      isNv,
      isFall,
      goeGrade,
      isComboBonus: isComboBonus === true,
      jumpElementKind,
    }
  })

  if (new Set(elements.map((element) => element.id)).size !== elements.length) {
    throw new Error(`保存済みスコア ${entry.id} に重複した要素IDがあります。`)
  }
  if (new Set(elements.map((element) => element.order)).size !== elements.length) {
    throw new Error(`保存済みスコア ${entry.id} に重複した要素番号があります。`)
  }
  return elements
}

export function parseSavedProgramScore(
  value: unknown,
  entry: CompetitionEntry,
  expectedUid: string,
): SavedProgramScore {
  if (!isRecord(value)) throw new Error(`保存済みスコア ${entry.id} が不正です。`)
  if (
    value.uid !== expectedUid
    || value.programId !== entry.id
    || value.entryId !== entry.id
    || value.category !== entry.category
    || value.segment !== entry.segment
  ) {
    throw new Error(`保存済みスコア ${entry.id} の所有者またはプログラムが一致しません。`)
  }

  const elements = parseSavedElements(value.elements, entry)
  const pcsValue = value.pcsValues
  if (!isRecord(pcsValue)) throw new Error(`保存済みスコア ${entry.id} のPCSが不正です。`)
  const pcsValues = {
    co: readNumber(pcsValue.co, 'pcsValues.co', entry.id),
    pr: readNumber(pcsValue.pr, 'pcsValues.pr', entry.id),
    ss: readNumber(pcsValue.ss, 'pcsValues.ss', entry.id),
  }
  const deductionExtra = readNumber(value.deductionExtra, 'deductionExtra', entry.id)
  if (!Number.isInteger(deductionExtra) || deductionExtra < 0 || deductionExtra > 3) {
    throw new Error(`保存済みスコア ${entry.id} の追加減点が不正です。`)
  }
  const savedDeductions = readNumber(value.deductions, 'deductions', entry.id)
  const computed = calculateProgramScore(
    entry,
    elements,
    pcsValues,
    calculateFallDeduction(
      entry.division,
      elements.filter((element) => element.isFall).length,
    ) + deductionExtra,
    sovByCode,
  )
  const totals = readScoreTotals(value, entry.id)
  const needsResave = !sameScore(computed.total, totals.total)
    || !sameScore(computed.tes, totals.tes)
    || !sameScore(computed.pcs, totals.pcs)
    || !sameScore(computed.deductions, savedDeductions)

  return {
    uid: expectedUid,
    programId: entry.id,
    entryId: entry.id,
    category: entry.category,
    segment: entry.segment,
    elements,
    pcsValues,
    deductionExtra,
    deductions: computed.deductions,
    total: computed.total,
    tes: computed.tes,
    pcs: computed.pcs,
    ...(needsResave ? { needsResave: true } : {}),
  }
}

export function getLocalScoreStorageKey(uid: string, programId: string): string {
  return `skate-judge-score:${uid}:${programId}`
}

export function readSavedProgramScoreFromLocal(
  uid: string,
  entry: CompetitionEntry,
): SavedProgramScoreLoadResult {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(getLocalScoreStorageKey(uid, entry.id))
  } catch (cause) {
    return {
      status: 'load-error',
      error: cause instanceof Error ? cause : new Error(String(cause)),
    }
  }
  if (raw === null) return { status: 'not-found' }

  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch (cause) {
    return {
      status: 'incompatible',
      error: new Error(`端末内の保存データを解析できません: ${cause instanceof Error ? cause.message : String(cause)}`),
    }
  }
  try {
    return { status: 'saved', score: parseSavedProgramScore(value, entry, uid) }
  } catch (cause) {
    return {
      status: 'incompatible',
      error: cause instanceof Error ? cause : new Error(String(cause)),
    }
  }
}

export function writeSavedProgramScoreToLocal(score: SavedProgramScore): void {
  window.localStorage.setItem(
    getLocalScoreStorageKey(score.uid, score.programId),
    JSON.stringify(score),
  )
}

export async function getSavedProgramScore(
  entry: CompetitionEntry,
  uid: string,
  reader?: SavedProgramScoreReader,
): Promise<SavedProgramScoreLoadResult> {
  const readDocument = reader ?? (async (targetEntry: CompetitionEntry, targetUid: string) => {
    if (!db) throw new Error('Firebaseが設定されていないため、保存済みスコアを取得できません。')
    const snapshot = await getDoc(doc(db, 'scores', `${targetUid}_${targetEntry.id}`))
    return snapshot.exists() ? snapshot.data() : null
  })

  let value: unknown | null
  try {
    value = await readDocument(entry, uid)
  } catch (cause) {
    return {
      status: 'load-error',
      error: cause instanceof Error ? cause : new Error(String(cause)),
    }
  }
  if (value === null) return { status: 'not-found' }

  try {
    return { status: 'saved', score: parseSavedProgramScore(value, entry, uid) }
  } catch (cause) {
    return {
      status: 'incompatible',
      error: cause instanceof Error ? cause : new Error(String(cause)),
    }
  }
}

export async function submitScoreWithStats(input: SaveProgramScoreInput): Promise<SavedProgramScore> {
  if (!db || !auth?.currentUser) {
    throw new Error('採点を保存するにはFirebaseの匿名認証が必要です。')
  }
  if (input.uid !== auth.currentUser.uid) {
    throw new Error('現在の認証ユーザーと採点データのUIDが一致しません。')
  }

  const savedScore = createSavedProgramScore(input)
  const scoreRef = doc(db, 'scores', `${input.uid}_${input.entry.id}`)
  const statsRef = doc(db, 'stats_summary', input.entry.id)

  await runTransaction(db, async (transaction) => {
    const [scoreSnapshot, statsSnapshot] = await Promise.all([
      transaction.get(scoreRef),
      transaction.get(statsRef),
    ])
    const previousData = scoreSnapshot.exists() ? scoreSnapshot.data() : null
    if (
      previousData
      && (
        previousData.uid !== input.uid
        || previousData.programId !== input.entry.id
        || previousData.entryId !== input.entry.id
      )
    ) {
      throw new Error('既存スコアの所有者またはプログラムが一致しません。')
    }
    const previousScore = previousData
      ? readScoreTotals(previousData, input.entry.id)
      : null
    const aggregate = statsSnapshot.exists()
      ? readAggregate(statsSnapshot.data(), input.entry.id)
      : null
    const updatedAggregate = calculateAggregateUpdate(aggregate, previousScore, savedScore)
    const existingData = previousData

    transaction.set(scoreRef, {
      ...savedScore,
      createdAt: existingData?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
    transaction.set(statsRef, {
      entryId: input.entry.id,
      sampleCount: updatedAggregate.sampleCount,
      totalSum: updatedAggregate.total,
      tesSum: updatedAggregate.tes,
      pcsSum: updatedAggregate.pcs,
      updatedAt: serverTimestamp(),
      lastScoreId: scoreRef.id,
    })
  })

  return savedScore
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

    const totals = readAggregate(snapshot.data(), entryId)
    const updatedAt = snapshot.data().updatedAt

    return {
      entryId,
      sampleCount: totals.sampleCount,
      averageTotal: totals.total / totals.sampleCount,
      averageTes: totals.tes / totals.sampleCount,
      averagePcs: totals.pcs / totals.sampleCount,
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
