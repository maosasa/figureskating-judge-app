export type CompetitionCategory =
  | 'JUNIOR_MEN'
  | 'JUNIOR_WOMEN'
  | 'MEN'
  | 'WOMEN'
  | 'OPEN'

export type Segment = 'SP' | 'FS'

export type ElementCategory = 'JUMP' | 'SPIN' | 'STEP' | 'CHOREO'

export interface CompetitionScheduleItem {
  date: string
  time: string
  category: CompetitionCategory
  segment: Segment
}

export interface Competition {
  id: string
  title: string
  season: string
  is_active: boolean
  schedule: CompetitionScheduleItem[]
}

export interface PersonalBest {
  total?: number
  sp?: number
  fs?: number
}

export interface PlannedElement {
  order: number
  default_code: string
  category: ElementCategory
  is_second_half: boolean
}

export interface CompetitionEntry {
  id: string
  division: 'JUNIOR' | 'SENIOR'
  category: CompetitionCategory
  segment: Segment
  scheduled_start_at: string
  entry_no: number
  starting_order: number
  skater_name: string
  skater_name_en: string
  country: string
  pcs_factor: number
  program_music?: string
  personal_best?: PersonalBest
  planned_elements: PlannedElement[]
}

export interface CompetitionData {
  competition: Competition
  entries: CompetitionEntry[]
}
