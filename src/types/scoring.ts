import type { ElementCategory } from './competition'

export type JumpType = 'A' | 'S' | 'T' | 'Lo' | 'F' | 'Lz' | 'Eu'
export type JumpElementKind = 'SOLO' | 'COMBINATION' | 'SEQUENCE'
export type JumpRotationCall = 'q' | '<' | '<<'
export type JumpEdgeCall = '!' | 'e'
export type PcsComponent = 'co' | 'pr' | 'ss'

export interface SovEntry {
  id: string
  category: ElementCategory
  base_value: number
  goe_factor: number
  is_valid: boolean
}

export interface JumpPart {
  rotations: number | null
  type: JumpType
  calls?: {
    edge?: JumpEdgeCall
    rotation?: JumpRotationCall
  }
}

export interface ScoredElement {
  id: string
  order: number
  category: ElementCategory
  plannedCode: string
  code: string
  isSecondHalf: boolean
  isNv: boolean
  isFall: boolean
  jumps: JumpPart[]
  jumpElementKind: JumpElementKind | null
  isComboBonus: boolean
  level: string | null
  vMark: boolean
  goeGrade: number
}

export interface ElementScore {
  baseValue: number
  goeValue: number
  score: number
  repeatReduced: boolean
}

export interface ProgramRuleViolation {
  code: string
  message: string
}

export interface ProgramScore {
  tes: number
  pcs: number
  deductions: number
  total: number
  ruleViolations: ProgramRuleViolation[]
}

export interface PcsValues {
  co: number
  pr: number
  ss: number
}
