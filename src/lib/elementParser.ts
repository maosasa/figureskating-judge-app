import { sovByCode } from '../data/masterData'
import type { CompetitionEntry, ElementCategory, PlannedElement } from '../types/competition'
import type {
  JumpElementKind,
  JumpEdgeCall,
  JumpPart,
  JumpRotationCall,
  JumpType,
  ScoredElement,
  SovEntry,
} from '../types/scoring'

export const JUMP_TYPES = ['T', 'S', 'Lo', 'F', 'Lz', 'A'] as const
export const JUMP_ROTATIONS = [0, 1, 2, 3, 4, 5] as const
export const MAX_JUMP_PARTS = 4
const MAX_LISTED_JUMPS = 3

export const SPIN_POSTURES = ['U', 'L', 'S', 'C', 'Co'] as const
export type SpinPosture = (typeof SPIN_POSTURES)[number]

export interface SpinTypeSelection {
  posture: SpinPosture
  changeFoot: boolean
  flying: boolean
}

export function isLevelEditableCategory(category: ElementCategory): boolean {
  return category === 'SPIN' || category === 'STEP'
}

const jumpPartPattern = /^(0|[1-5])(A|S|T|Lo|F|Lz)(!|e)?(<<|<|q)?$/
const nonJumpPattern = /^([A-Za-z]+)(B|[1-4])(V?)$/

function assertRotation(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 5) {
    throw new Error(`回転数は0〜5の整数で指定してください: ${value}`)
  }
}

function assertJumpPart(jump: JumpPart): void {
  if (jump.type === 'Eu') {
    if (jump.rotations !== null || jump.calls) {
      throw new Error('オイラー（Eu）に回転数やコールは指定できません。')
    }
    return
  }
  if (!JUMP_TYPES.includes(jump.type)) throw new Error(`未対応のジャンプ種別です: ${jump.type}`)
  if (jump.rotations === null) throw new Error(`${jump.type}には回転数が必要です。`)
  assertRotation(jump.rotations)
  if (jump.calls && (jump.rotations === 0 || !Object.keys(jump.calls).length)) {
    throw new Error('0回転のジャンプや空のコールは指定できません。')
  }
  if (
    jump.calls?.edge !== undefined
    && jump.calls.edge !== '!'
    && jump.calls.edge !== 'e'
  ) {
    throw new Error(`未対応のエッジコールです: ${jump.calls.edge}`)
  }
  if (
    jump.calls?.rotation !== undefined
    && !['q', '<', '<<'].includes(jump.calls.rotation)
  ) {
    throw new Error(`未対応の回転不足コールです: ${jump.calls.rotation}`)
  }
  if (
    jump.calls?.edge !== undefined
    && jump.type !== 'Lz'
    && jump.type !== 'F'
  ) {
    throw new Error('エッジコールはLzまたはFにのみ指定できます。')
  }
}

function validateJumpSequence(jumps: JumpPart[]): void {
  if (jumps.length > MAX_JUMP_PARTS) {
    throw new Error('オイラーを含めてジャンプ要素は最大4つまでです。')
  }
  jumps.forEach(assertJumpPart)

  if (jumps.some((jump) => jump.rotations === 0) && jumps.length !== 1) {
    throw new Error('0回転の抜けジャンプは単独要素として扱います。')
  }
  const listedJumps = jumps.filter((jump) => jump.type !== 'Eu')
  if (listedJumps.length > MAX_LISTED_JUMPS) {
    throw new Error('連続ジャンプに含められる規定ジャンプは最大3つまでです。')
  }
  const eulerIndex = jumps.findIndex((jump) => jump.type === 'Eu')
  if (jumps.filter((jump) => jump.type === 'Eu').length > 1) {
    throw new Error('1つのジャンプ要素にオイラー（Eu）は1回までです。')
  }
  if (eulerIndex !== -1 && (eulerIndex === 0 || eulerIndex === jumps.length - 1)) {
    throw new Error('オイラー（Eu）は2つの規定ジャンプの間に入力してください。')
  }
}

export function createJumpPart(
  rotations: number,
  type: Exclude<JumpType, 'Eu'>,
  calls?: JumpPart['calls'],
): JumpPart {
  assertRotation(rotations)
  if (!JUMP_TYPES.includes(type)) throw new Error(`未対応のジャンプ種別です: ${type}`)
  const jump: JumpPart = {
    rotations,
    type,
    ...(calls && Object.keys(calls).length > 0 ? { calls: { ...calls } } : {}),
  }
  assertJumpPart(jump)
  return jump
}

export function createEulerJump(): JumpPart {
  return { rotations: null, type: 'Eu' }
}

export function parseJumpCode(code: string): JumpPart {
  if (code === 'Eu') return createEulerJump()

  const match = jumpPartPattern.exec(code)
  if (!match) throw new Error(`未対応のジャンプコードです: ${code}`)
  const edgeCall = match[3] as JumpEdgeCall | undefined
  const rotationCall = match[4] as JumpRotationCall | undefined
  const calls = {
    ...(edgeCall ? { edge: edgeCall } : {}),
    ...(rotationCall ? { rotation: rotationCall } : {}),
  }
  return createJumpPart(
    Number(match[1]),
    match[2] as Exclude<JumpType, 'Eu'>,
    Object.keys(calls).length > 0 ? calls : undefined,
  )
}

export function parseJumpSequence(code: string): JumpPart[] {
  const jumps = code === '0' ? [{ rotations: 0, type: 'T' as const }] : code.split('+').map(parseJumpCode)
  validateJumpSequence(jumps)
  return jumps
}

export function formatJumpSequence(jumps: JumpPart[]): string {
  validateJumpSequence(jumps)
  if (jumps.length === 0 || jumps[0].rotations === 0) return '0'
  return jumps.map((jump) => jump.type === 'Eu'
    ? 'Eu'
    : `${jump.rotations}${jump.type}${jump.calls?.edge ?? ''}${jump.calls?.rotation ?? ''}`,
  ).join('+')
}

export interface ParsedElementCode {
  category: ElementCategory
  jumps: JumpPart[]
  basePrefix: string | null
  level: string | null
  vMark: boolean
}

export function parseElementCode(
  code: string,
  sov: ReadonlyMap<string, SovEntry> = sovByCode,
): ParsedElementCode {
  if (code === '0' || code.includes('+') || jumpPartPattern.test(code) || code === 'Eu') {
    const jumps = parseJumpSequence(code)
    for (const jump of jumps) {
      if (jump.rotations === 0) continue
      const jumpCode = jump.type === 'Eu' ? 'Eu' : `${jump.rotations}${jump.type}`
      requireValidSov(jumpCode, sov)
    }
    return { category: 'JUMP', jumps, basePrefix: null, level: null, vMark: false }
  }

  const match = nonJumpPattern.exec(code)
  if (!match) throw new Error(`要素コードを解釈できません: ${code}`)
  const [, basePrefix, level, vSuffix] = match
  const baseCode = `${basePrefix}${level}`
  const baseEntry = requireValidSov(baseCode, sov)
  if (baseEntry.category === 'JUMP') throw new Error(`ジャンプコードとして解釈してください: ${code}`)
  return {
    category: baseEntry.category,
    jumps: [],
    basePrefix,
    level,
    vMark: vSuffix === 'V',
  }
}

function requireValidSov(code: string, sov: ReadonlyMap<string, SovEntry>): SovEntry {
  const entry = sov.get(code)
  if (!entry || !entry.is_valid) throw new Error(`SOVマスターに有効な要素がありません: ${code}`)
  return entry
}

export function createScoredElement(
  code: string,
  order: number,
  options: { id?: string; isSecondHalf?: boolean; plannedCode?: string } = {},
  sov: ReadonlyMap<string, SovEntry> = sovByCode,
): ScoredElement {
  if (!Number.isInteger(order) || order < 1) throw new Error('要素番号は1以上の整数で指定してください。')
  const parsed = parseElementCode(code, sov)
  return {
    id: options.id ?? `element-${order}`,
    order,
    category: parsed.category,
    plannedCode: options.plannedCode ?? code,
    code,
    isSecondHalf: options.isSecondHalf ?? false,
    isNv: false,
    isFall: false,
    jumps: parsed.jumps,
    isComboBonus: false,
    jumpElementKind: parsed.category === 'JUMP'
      ? parsed.jumps.filter((jump) => jump.type !== 'Eu').length > 1
        ? 'COMBINATION'
        : 'SOLO'
      : null,
    level: parsed.level,
    vMark: parsed.vMark,
    goeGrade: 0,
  }
}

export function createScoredElements(
  entry: CompetitionEntry,
  sov: ReadonlyMap<string, SovEntry> = sovByCode,
): ScoredElement[] {
  return entry.planned_elements.map((element: PlannedElement) => {
    const scored = createScoredElement(
      element.default_code,
      element.order,
      {
        id: `${entry.id}-${element.order}`,
        isSecondHalf: element.is_second_half,
      },
      sov,
    )
    if (scored.category !== element.category) {
      throw new Error(`予定要素 ${element.default_code} のカテゴリが一致しません。`)
    }
    return scored
  })
}

function withJumpParts(element: ScoredElement, jumps: JumpPart[]): ScoredElement {
  if (element.category !== 'JUMP') throw new Error('ジャンプ要素以外は編集できません。')
  const code = formatJumpSequence(jumps)
  parseElementCode(code)
  const listedJumpCount = jumps.filter(
    (jump) => jump.type !== 'Eu' && jump.rotations !== 0,
  ).length
  const jumpElementKind: JumpElementKind = listedJumpCount < 2
    ? 'SOLO'
    : element.jumpElementKind === 'SEQUENCE' ? 'SEQUENCE' : 'COMBINATION'
  return {
    ...element,
    code,
    jumps,
    jumpElementKind,
    isComboBonus: listedJumpCount === 1 && element.isComboBonus,
  }
}

export function setJumpComboBonus(
  element: ScoredElement,
  enabled = !element.isComboBonus,
): ScoredElement {
  if (element.category !== 'JUMP') throw new Error('+COMBOはジャンプ要素にのみ設定できます。')
  const listedJumpCount = element.jumps.filter(
    (jump) => jump.type !== 'Eu' && jump.rotations !== 0,
  ).length
  if (enabled && listedJumpCount !== 1) {
    throw new Error('+COMBOはジャンプが1つの要素にのみ設定できます。')
  }
  return { ...element, isComboBonus: enabled }
}

export function setJumpElementAsZero(element: ScoredElement): ScoredElement {
  if (element.category !== 'JUMP') throw new Error('ジャンプ要素以外は編集できません。')
  return {
    ...element,
    code: '0',
    jumps: [{ rotations: 0, type: 'T' }],
    jumpElementKind: 'SOLO',
    isComboBonus: false,
    goeGrade: 0,
  }
}

export function addJumpToCombination(element: ScoredElement, jump: JumpPart): ScoredElement {
  const jumps = [...element.jumps, jump]
  validateJumpSequence(jumps)
  return withJumpParts(element, jumps)
}

export function insertJumpAt(
  element: ScoredElement,
  index: number,
  jump: JumpPart,
): ScoredElement {
  if (element.category !== 'JUMP') throw new Error('ジャンプ要素以外は編集できません。')
  if (!Number.isInteger(index) || index < 1 || index >= element.jumps.length) {
    throw new Error(`オイラーを挿入できる位置ではありません: ${index}`)
  }
  const jumps = [...element.jumps.slice(0, index), jump, ...element.jumps.slice(index)]
  validateJumpSequence(jumps)
  return withJumpParts(element, jumps)
}

export function completePendingEulerInsertion(
  element: ScoredElement,
  eulerIndex: number,
  nextJump: JumpPart,
): ScoredElement {
  const withNextJump = addJumpToCombination(element, nextJump)
  return insertJumpAt(withNextJump, eulerIndex, createEulerJump())
}

export function replaceJumpAt(
  element: ScoredElement,
  index: number,
  jump: JumpPart,
): ScoredElement {
  if (!Number.isInteger(index) || index < 0 || index >= element.jumps.length) {
    throw new Error(`ジャンプ位置が範囲外です: ${index}`)
  }
  const jumps = element.jumps.map((current, currentIndex) => currentIndex === index ? jump : current)
  validateJumpSequence(jumps)
  return withJumpParts(element, jumps)
}

export function setJumpElementKind(
  element: ScoredElement,
  kind: JumpElementKind,
): ScoredElement {
  if (element.category !== 'JUMP') throw new Error('ジャンプ以外は種別を変更できません。')
  const listedJumps = element.jumps.filter((jump) => jump.type !== 'Eu')
  if (kind === 'SOLO' && listedJumps.length > 1) {
    throw new Error('複数ジャンプの要素は単独ジャンプにできません。')
  }
  if (kind !== 'SOLO' && listedJumps.length < 2) {
    throw new Error('コンビネーション／シークエンスには規定ジャンプが2つ以上必要です。')
  }
  if (kind === 'SEQUENCE' && !listedJumps.slice(1).some((jump) => jump.type === 'A')) {
    throw new Error('シークエンスは2つ目または3つ目にアクセル系ジャンプが必要です。')
  }
  return { ...element, jumpElementKind: kind }
}

export function removeJumpAt(element: ScoredElement, index: number): ScoredElement {
  if (element.category !== 'JUMP') throw new Error('ジャンプ要素以外は編集できません。')
  if (!Number.isInteger(index) || index < 0 || index >= element.jumps.length) {
    throw new Error(`ジャンプ位置が範囲外です: ${index}`)
  }
  const jumps = element.jumps.filter((_, currentIndex) => currentIndex !== index)
  const validEulerPositions = jumps.filter((jump, jumpIndex) =>
    jump.type !== 'Eu' || (jumpIndex > 0 && jumpIndex < jumps.length - 1),
  )
  return withJumpParts(element, validEulerPositions)
}

export function toggleSpinVMark(
  element: ScoredElement,
  enabled = !element.vMark,
): ScoredElement {
  if (element.category !== 'SPIN') throw new Error('Vマークはスピン要素にのみ設定できます。')
  const selection = getSpinTypeSelection(element)
  if (enabled && !isSpinVAllowed(selection)) {
    throw new Error('このスピン種類にVマークは設定できません。')
  }
  const codeWithoutV = element.code.replace(/V$/, '')
  const code = enabled ? `${codeWithoutV}V` : codeWithoutV
  return { ...element, code, vMark: enabled }
}

export function getSpinTypeSelection(element: ScoredElement): SpinTypeSelection {
  if (element.category !== 'SPIN') throw new Error('スピン以外から種類を取得できません。')
  const prefix = element.code.replace(/(?:B|[1-4])V?$/, '')
  const match = /^(F?)(C?)(Co|[ULSC])Sp$/.exec(prefix)
  if (!match) throw new Error(`スピン種類を解釈できません: ${element.code}`)
  return {
    flying: match[1] === 'F',
    changeFoot: match[2] === 'C',
    posture: match[3] as SpinPosture,
  }
}

export function isSpinVAllowed(selection: SpinTypeSelection): boolean {
  return selection.changeFoot || selection.flying || selection.posture === 'Co'
}

export function setSpinType(
  element: ScoredElement,
  selection: SpinTypeSelection,
  sov: ReadonlyMap<string, SovEntry> = sovByCode,
): ScoredElement {
  if (element.category !== 'SPIN') throw new Error('スピン以外は種類を変更できません。')
  const level = element.code.match(/(B|[1-4])V?$/)?.[1]
  if (!level) throw new Error(`スピンレベルを解釈できません: ${element.code}`)
  const prefix = `${selection.flying ? 'F' : ''}${selection.changeFoot ? 'C' : ''}${selection.posture}Sp`
  const vMark = element.vMark && isSpinVAllowed(selection)
  const code = `${prefix}${level}${vMark ? 'V' : ''}`
  const updated = createScoredElement(code, element.order, {
    id: element.id,
    isSecondHalf: element.isSecondHalf,
    plannedCode: element.plannedCode,
  }, sov)
  return {
    ...updated,
    isNv: element.isNv,
    isFall: element.isFall,
    goeGrade: element.goeGrade,
  }
}
