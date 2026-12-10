import { sovByCode } from '../data/masterData'
import { calculateBaseValue } from '../lib/scoringEngine'
import type { SovEntry } from '../types/scoring'

export const STSQ_TURN_TYPES = [
  { key: 'rocker', label: 'ロッカー' },
  { key: 'counter', label: 'カウンター' },
  { key: 'bracket', label: 'ブラケット' },
  { key: 'twizzle', label: 'ツイズル' },
  { key: 'loop', label: 'ループ' },
  { key: 'choctaw', label: 'チョクトー' },
] as const

export type StSqTurnType = (typeof STSQ_TURN_TYPES)[number]['key']
export type ElementLevel = 'B' | '1' | '2' | '3' | '4'

export interface StSqRequirements {
  turns: Record<StSqTurnType, { ccw: boolean; cw: boolean }>
  bothDirections: boolean
  upperBodyMovement: boolean
  difficultCombinations: boolean
}

export const SPIN_FEATURES = [
  { key: 'difficultVariationOne', label: '難度バリエーション（1つ目）' },
  { key: 'difficultVariationTwo', label: '難度バリエーション（2つ目・足換え時は別足）' },
  { key: 'difficultEntryOrExit', label: '難度入りまたは難度出' },
  { key: 'jumpInSpin', label: 'スピン中の難度ポジションへのジャンプ／フライング難度着氷' },
  { key: 'jumpAtChangeOfFoot', label: '足換え時のジャンプ' },
  { key: 'clearEdgeChange', label: '明確なエッジ変更（後ろ向きから前向き）' },
  { key: 'eightRevolutionsInDifficultPosition', label: '難度姿勢での連続8回転以上' },
  { key: 'clearIncreaseOfSpeed', label: '明確な回転速度の増加' },
  { key: 'threeBasicPositionsWithoutChangeOfFoot', label: '足換えなしでの3基本姿勢の連続変更' },
] as const

export type SpinFeature = (typeof SPIN_FEATURES)[number]['key']

export interface SpinRequirements {
  features: Record<SpinFeature, boolean>
  isV: boolean
}

export interface LevelCalculation {
  level: ElementLevel
  code: string
  baseValue: number
  featureCount: number
}

export interface StSqLevelCalculation extends LevelCalculation {
  performedCount: number
  varietyLevel: 0 | 1 | 2 | 3 | 4
}

export function createEmptyStSqRequirements(): StSqRequirements {
  const turns = {} as StSqRequirements['turns']
  for (const { key } of STSQ_TURN_TYPES) {
    turns[key] = { ccw: false, cw: false }
  }
  return {
    turns,
    bothDirections: false,
    upperBodyMovement: false,
    difficultCombinations: false,
  }
}

export function createEmptySpinRequirements(isV = false): SpinRequirements {
  const features = {} as SpinRequirements['features']
  for (const { key } of SPIN_FEATURES) {
    features[key] = false
  }
  return { features, isV }
}

export function calculateStSqLevel(
  requirements: StSqRequirements,
  sov: ReadonlyMap<string, SovEntry> = sovByCode,
): StSqLevelCalculation {
  const performedCount = Object.values(requirements.turns)
    .reduce((count, directions) => count + Number(directions.ccw) + Number(directions.cw), 0)
  const varietyLevel: StSqLevelCalculation['varietyLevel'] =
    performedCount >= 11 ? 4
      : performedCount >= 9 ? 3
        : performedCount >= 7 ? 2
          : performedCount >= 5 ? 1
            : 0
  const otherRequirementCount = Number(requirements.bothDirections)
    + Number(requirements.upperBodyMovement)
    + Number(requirements.difficultCombinations)
  const level: ElementLevel = varietyLevel === 0
    ? 'B'
    : String(Math.min(varietyLevel, 1 + otherRequirementCount)) as ElementLevel
  const code = `StSq${level}`

  return {
    level,
    code,
    baseValue: calculateBaseValue(code, false, sov),
    featureCount: otherRequirementCount,
    performedCount,
    varietyLevel,
  }
}

export function calculateSpinLevel(
  spinPrefix: string,
  requirements: SpinRequirements,
  sov: ReadonlyMap<string, SovEntry> = sovByCode,
): LevelCalculation {
  const featureCount = Object.values(requirements.features).filter(Boolean).length
  const level: ElementLevel = featureCount === 0
    ? 'B'
    : String(Math.min(featureCount, 4)) as ElementLevel
  const code = `${spinPrefix}${level}${requirements.isV ? 'V' : ''}`

  return {
    level,
    code,
    baseValue: calculateBaseValue(code, false, sov),
    featureCount,
  }
}
