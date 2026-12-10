import rawCompetition from './gpf_entries_full.json'
import rawDemoEntries from './demo_open_entries.json'
import rawSov from './sov_master.json'
import type {
  CompetitionCategory,
  CompetitionData,
  CompetitionEntry,
  CompetitionScheduleItem,
  ElementCategory,
  PersonalBest,
  PlannedElement,
  Segment,
} from '../types/competition'
import type { SovEntry } from '../types/scoring'

const categories: CompetitionCategory[] = ['JUNIOR_MEN', 'JUNIOR_WOMEN', 'MEN', 'WOMEN', 'OPEN']
const elementCategories: ElementCategory[] = ['JUMP', 'SPIN', 'STEP', 'CHOREO']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredString(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`マスターデータの ${key} が不正です。`)
  }
  return value
}

function requiredNumber(record: Record<string, unknown>, key: string): number {
  const value = record[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`マスターデータの ${key} が不正です。`)
  }
  return value
}

function parseCategory(value: unknown): CompetitionCategory {
  if (typeof value === 'string' && categories.includes(value as CompetitionCategory)) {
    return value as CompetitionCategory
  }
  throw new Error(`未対応の競技カテゴリです: ${String(value)}`)
}

function parseSegment(value: unknown): Segment {
  if (value === 'SP' || value === 'FS') return value
  throw new Error(`未対応のセグメントです: ${String(value)}`)
}

function parseScheduleItem(value: unknown): CompetitionScheduleItem {
  if (!isRecord(value)) throw new Error('大会スケジュールの形式が不正です。')
  return {
    date: requiredString(value, 'date'),
    time: requiredString(value, 'time'),
    category: parseCategory(value.category),
    segment: parseSegment(value.segment),
  }
}

function parsePlannedElement(value: unknown): PlannedElement {
  if (!isRecord(value)) throw new Error('予定要素の形式が不正です。')
  const category = value.category
  if (typeof category !== 'string' || !elementCategories.includes(category as ElementCategory)) {
    throw new Error(`未対応の要素カテゴリです: ${String(category)}`)
  }
  if (typeof value.is_second_half !== 'boolean') {
    throw new Error('予定要素の後半フラグが不正です。')
  }
  return {
    order: requiredNumber(value, 'order'),
    default_code: requiredString(value, 'default_code'),
    category: category as ElementCategory,
    is_second_half: value.is_second_half,
  }
}

function parsePersonalBest(value: unknown): PersonalBest | undefined {
  if (value === undefined || value === null) return undefined
  if (!isRecord(value)) throw new Error('自己ベストデータの形式が不正です。')
  const result: PersonalBest = {}
  for (const key of ['total', 'sp', 'fs'] as const) {
    const score = value[key]
    if (score !== undefined && (typeof score !== 'number' || !Number.isFinite(score))) {
      throw new Error(`自己ベストの ${key} が不正です。`)
    }
    if (typeof score === 'number') result[key] = score
  }
  return result
}

function parseEntry(value: unknown): CompetitionEntry {
  if (!isRecord(value) || !Array.isArray(value.planned_elements)) {
    throw new Error('大会エントリーの形式が不正です。')
  }
  const category = parseCategory(value.category)
  const division = value.division
  if (division !== 'JUNIOR' && division !== 'SENIOR') {
    throw new Error(`未対応のディビジョンです: ${String(division)}`)
  }
  if (typeof value.pcs_factor !== 'number' || value.pcs_factor <= 0) {
    throw new Error('PCS係数が不正です。')
  }

  const entry: CompetitionEntry = {
    id: requiredString(value, 'id'),
    division,
    category,
    segment: parseSegment(value.segment),
    scheduled_start_at: requiredString(value, 'scheduled_start_at'),
    entry_no: requiredNumber(value, 'entry_no'),
    starting_order: requiredNumber(value, 'starting_order'),
    skater_name: requiredString(value, 'skater_name'),
    skater_name_en: requiredString(value, 'skater_name_en'),
    country: requiredString(value, 'country'),
    pcs_factor: value.pcs_factor,
    planned_elements: value.planned_elements.map(parsePlannedElement),
  }
  if (division !== (category.startsWith('JUNIOR_') ? 'JUNIOR' : 'SENIOR')) {
    throw new Error(`エントリー ${entry.id} のディビジョンとカテゴリが一致しません。`)
  }

  const programMusic = value.program_music
  if (programMusic !== undefined && programMusic !== null) {
    if (typeof programMusic !== 'string') throw new Error(`エントリー ${entry.id} の曲目が不正です。`)
    entry.program_music = programMusic
  }
  const personalBest = parsePersonalBest(value.personal_best)
  if (personalBest) entry.personal_best = personalBest
  return entry
}

function parseCompetitionData(value: unknown): CompetitionData {
  if (!isRecord(value) || !isRecord(value.competition) || !Array.isArray(value.entries)) {
    throw new Error('大会エントリーデータのルート形式が不正です。')
  }
  const competition = value.competition
  if (!Array.isArray(competition.schedule) || typeof competition.is_active !== 'boolean') {
    throw new Error('大会マスターまたはスケジュールの形式が不正です。')
  }
  const entries = value.entries.map(parseEntry)
  if (entries.length !== 48) {
    throw new Error(`大会エントリーは48件必要です（読み込み件数: ${entries.length}）。`)
  }
  return {
    competition: {
      id: requiredString(competition, 'id'),
      title: requiredString(competition, 'title'),
      season: requiredString(competition, 'season'),
      is_active: competition.is_active,
      schedule: competition.schedule.map(parseScheduleItem),
    },
    entries,
  }
}

function parseDemoEntries(value: unknown): CompetitionEntry[] {
  if (!Array.isArray(value)) {
    throw new Error('体験用エントリーデータの形式が不正です。')
  }
  const entries = value.map(parseEntry)
  if (
    entries.length !== 6 ||
    entries.some((entry) => entry.category !== 'OPEN' || entry.segment !== 'FS')
  ) {
    throw new Error('体験用カテゴリにはOPENのFS演技が6件必要です。')
  }
  return entries
}

function parseSovEntries(value: unknown): SovEntry[] {
  if (!Array.isArray(value)) throw new Error('SOVマスターの形式が不正です。')
  const rows = value.map((item): SovEntry => {
    if (!isRecord(item) || typeof item.is_valid !== 'boolean') {
      throw new Error('SOV項目の形式が不正です。')
    }
    const category = item.category
    if (typeof category !== 'string' || !elementCategories.includes(category as ElementCategory)) {
      throw new Error(`未対応のSOVカテゴリです: ${String(category)}`)
    }
    return {
      id: requiredString(item, 'id'),
      category: category as ElementCategory,
      base_value: requiredNumber(item, 'base_value'),
      goe_factor: requiredNumber(item, 'goe_factor'),
      is_valid: item.is_valid,
    }
  })
  if (new Set(rows.map((row) => row.id)).size !== rows.length) {
    throw new Error('SOVマスターに重複した要素コードがあります。')
  }
  return rows
}

const officialCompetitionData = parseCompetitionData(rawCompetition)
const demoEntries = parseDemoEntries(rawDemoEntries)
const officialEntryIds = new Set(officialCompetitionData.entries.map((entry) => entry.id))
const demoEntryIds = new Set(demoEntries.map((entry) => entry.id))
if (
  demoEntryIds.size !== demoEntries.length ||
  demoEntries.some((entry) => officialEntryIds.has(entry.id))
) {
  throw new Error('体験用エントリーIDが重複しています。')
}

export const competitionData: CompetitionData = {
  ...officialCompetitionData,
  entries: [...officialCompetitionData.entries, ...demoEntries],
}
export const sovEntries = parseSovEntries(rawSov)
export const sovByCode = new Map(sovEntries.map((entry) => [entry.id, entry]))

for (const entry of competitionData.entries) {
  for (const element of entry.planned_elements) {
    const componentCodes = element.category === 'JUMP'
      ? element.default_code.split('+').map((code) => code === 'Eu' ? 'Eu' : code)
      : [element.default_code]
    for (const code of componentCodes) {
      const sov = sovByCode.get(code)
      if (!sov || !sov.is_valid) {
        throw new Error(`エントリー ${entry.id} の要素 ${code} がSOVマスターにありません。`)
      }
    }
  }
}
