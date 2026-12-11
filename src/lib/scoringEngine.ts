import { sovByCode } from '../data/masterData'
import type { CompetitionEntry } from '../types/competition'
import type {
  ElementScore,
  PcsValues,
  ProgramRuleViolation,
  ProgramScore,
  ScoredElement,
  SovEntry,
} from '../types/scoring'
import { getJumpCallValues } from '../utils/sov'
import { formatJumpSequence, parseElementCode } from './elementParser'

function roundToTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function calculateFallDeduction(
  division: CompetitionEntry['division'],
  fallCount: number,
): number {
  if (!Number.isInteger(fallCount) || fallCount < 0) {
    throw new Error(`転倒回数は0以上の整数で指定してください: ${fallCount}`)
  }
  if (division === 'JUNIOR') return fallCount

  return Math.min(fallCount, 2)
    + 2 * Math.min(Math.max(fallCount - 2, 0), 2)
    + 3 * Math.max(fallCount - 4, 0)
}

function requireSov(code: string, sov: ReadonlyMap<string, SovEntry>): SovEntry {
  const entry = sov.get(code)
  if (!entry || !entry.is_valid) throw new Error(`SOVマスターに有効な要素がありません: ${code}`)
  return entry
}

function getElementCode(element: ScoredElement): string {
  if (element.category === 'JUMP') return formatJumpSequence(element.jumps)
  const code = element.code.replace(/V$/, '')
  return element.vMark ? `${code}V` : code
}

function getBaseAndGoeFactor(
  code: string,
  isSecondHalf: boolean,
  sov: ReadonlyMap<string, SovEntry>,
  isComboBonus = false,
): { baseValue: number; goeFactor: number } {
  const parsed = parseElementCode(code, sov)

  if (parsed.category === 'JUMP') {
    if (parsed.jumps.length === 0 || parsed.jumps[0].rotations === 0) {
      return { baseValue: 0, goeFactor: 0 }
    }
    const jumpValues = parsed.jumps.map((jump) => getJumpCallValues(jump, sov))
    const rawBaseValue = jumpValues.reduce((total, value) => total + value.baseValue, 0)
    const comboReducedBase = isComboBonus ? rawBaseValue * 0.8 : rawBaseValue
    const goeFactor = Math.max(...jumpValues.map((value) => value.goeFactor))
    return {
      baseValue: roundToTwo(isSecondHalf ? comboReducedBase * 1.1 : comboReducedBase),
      goeFactor: roundToTwo(isComboBonus ? goeFactor * 0.8 : goeFactor),
    }
  }

  const regularCode = code.replace(/V$/, '')
  const isVMarked = code.endsWith('V')
  const directEntry = sov.get(code)
  if (directEntry) {
    if (!directEntry.is_valid) throw new Error(`SOVマスター上で無効な要素です: ${code}`)
    return { baseValue: directEntry.base_value, goeFactor: directEntry.goe_factor }
  }
  if (!isVMarked) throw new Error(`SOVマスターに有効な要素がありません: ${code}`)

  const regularEntry = requireSov(regularCode, sov)
  return {
    baseValue: roundToTwo(regularEntry.base_value * 0.75),
    goeFactor: regularEntry.goe_factor,
  }
}

export function calculateBaseValue(
  elementCode: string,
  isSecondHalf = false,
  sov: ReadonlyMap<string, SovEntry> = sovByCode,
): number {
  return getBaseAndGoeFactor(elementCode, isSecondHalf, sov).baseValue
}

export function calculateElementScore(
  element: ScoredElement,
  sov: ReadonlyMap<string, SovEntry> = sovByCode,
  repeatReduced = false,
): ElementScore {
  if (element.isNv) {
    return { baseValue: 0, goeValue: 0, score: 0, repeatReduced: false }
  }
  if (!Number.isInteger(element.goeGrade) || element.goeGrade < -5 || element.goeGrade > 5) {
    throw new Error(`GOEは-5〜+5の整数で指定してください: ${element.goeGrade}`)
  }
  const code = getElementCode(element)
  const { baseValue, goeFactor } = getBaseAndGoeFactor(
    code,
    element.isSecondHalf,
    sov,
    element.isComboBonus,
  )
  const appliedBaseValue = repeatReduced
    ? roundToTwo(baseValue * 0.8)
    : baseValue
  const goeValue = roundToTwo(goeFactor * element.goeGrade)
  return {
    baseValue: appliedBaseValue,
    goeValue,
    score: Math.max(0, roundToTwo(appliedBaseValue + goeValue)),
    repeatReduced,
  }
}

function validatePcs(pcs: PcsValues): void {
  for (const [component, value] of Object.entries(pcs)) {
    const quarterSteps = value * 4
    if (
      !Number.isFinite(value) ||
      value < 0.25 ||
      value > 10 ||
      Math.abs(quarterSteps - Math.round(quarterSteps)) > 1e-8
    ) {
      throw new Error(`PCS ${component.toUpperCase()} は0.25〜10.00の0.25刻みで指定してください。`)
    }
  }
}

export function calculateProgramScore(
  entry: CompetitionEntry,
  elements: ScoredElement[],
  pcs: PcsValues,
  deductions: number,
  sov: ReadonlyMap<string, SovEntry> = sovByCode,
): ProgramScore {
  validatePcs(pcs)
  if (!Number.isFinite(deductions) || deductions < 0) {
    throw new Error('減点は0以上の数値で指定してください。')
  }
  const repeatReducedElementIds = getRepeatReducedSoloElementIds(entry, elements)
  const tes = roundToTwo(elements.reduce(
    (total, element) => total + calculateElementScore(
      element,
      sov,
      repeatReducedElementIds.has(element.id),
    ).score,
    0,
  ))
  const pcsScore = roundToTwo((pcs.co + pcs.pr + pcs.ss) * entry.pcs_factor)
  return {
    tes,
    pcs: pcsScore,
    deductions,
    total: Math.max(0, roundToTwo(tes + pcsScore - deductions)),
    ruleViolations: validateProgramRules(entry, elements),
  }
}

export function getRepeatReducedSoloElementIds(
  entry: CompetitionEntry,
  elements: ScoredElement[],
): ReadonlySet<string> {
  if (entry.segment !== 'FS') return new Set()
  const occurrences = new Map<string, { element: ScoredElement; isSolo: boolean }[]>()
  for (const element of [...elements].sort((left, right) => left.order - right.order)) {
    if (element.category !== 'JUMP') continue
    const listedJumps = element.jumps.filter(
      (jump) => jump.type !== 'Eu' && jump.rotations !== null && jump.rotations >= 3,
    )
    for (const jump of listedJumps) {
      const code = `${jump.rotations}${jump.type}`
      const group = occurrences.get(code) ?? []
      group.push({
        element,
        isSolo: element.jumpElementKind === 'SOLO' && listedJumps.length === 1,
      })
      occurrences.set(code, group)
    }
  }

  const reducedIds = new Set<string>()
  for (const group of occurrences.values()) {
    if (group.length >= 2 && group[0].isSolo && group[1].isSolo) {
      reducedIds.add(group[1].element.id)
    }
  }
  return reducedIds
}

export function getRepeatReducedJumpIndexes(
  elements: ScoredElement[],
): ReadonlyMap<string, ReadonlySet<number>> {
  const occurrences = new Map<string, { elementId: string; jumpIndex: number; isInCombo: boolean }[]>()
  for (const element of [...elements].sort((left, right) => left.order - right.order)) {
    if (element.category !== 'JUMP') continue
    const isInCombo = element.isComboBonus
      || element.jumpElementKind === 'COMBINATION'
      || element.jumpElementKind === 'SEQUENCE'
    element.jumps.forEach((jump, jumpIndex) => {
      if (jump.type === 'Eu' || jump.rotations === null || jump.rotations <= 0) return
      const code = `${jump.rotations}${jump.type}`
      const group = occurrences.get(code) ?? []
      group.push({ elementId: element.id, jumpIndex, isInCombo })
      occurrences.set(code, group)
    })
  }

  const reducedIndexes = new Map<string, Set<number>>()
  const markReduced = ({ elementId, jumpIndex }: { elementId: string; jumpIndex: number }) => {
    const indexes = reducedIndexes.get(elementId) ?? new Set<number>()
    indexes.add(jumpIndex)
    reducedIndexes.set(elementId, indexes)
  }
  for (const group of occurrences.values()) {
    if (group.length >= 3) {
      group.slice(2).forEach(markReduced)
    } else if (group.length === 2 && group.every(({ isInCombo }) => !isInCombo)) {
      markReduced(group[1])
    }
  }
  return reducedIndexes
}

function getListedJumps(element: ScoredElement) {
  return element.jumps.filter(
    (jump) => jump.type !== 'Eu' && jump.rotations !== null && jump.rotations > 0,
  )
}

function getElementCodeWithoutV(element: ScoredElement): string {
  return element.code.replace(/V$/, '')
}

export function validateProgramRules(
  entry: CompetitionEntry,
  elements: ScoredElement[],
): ProgramRuleViolation[] {
  const violations: ProgramRuleViolation[] = []
  const add = (code: string, message: string) => {
    if (!violations.some((violation) => violation.code === code)) {
      violations.push({ code, message })
    }
  }
  const jumpElements = elements
    .filter((element) => element.category === 'JUMP')
    .sort((left, right) => left.order - right.order)
  const listedByElement = jumpElements.map((element) => ({
    element,
    listedJumps: getListedJumps(element),
  }))
  const choreographicElements = elements.filter((element) => element.category === 'CHOREO')
  const choreographicSpins = choreographicElements.filter(
    (element) => getElementCodeWithoutV(element) === 'ChSp1',
  )
  const stepElements = elements.filter((element) => element.category === 'STEP')
  const spins = elements.filter((element) => element.category === 'SPIN')

  if (entry.segment === 'SP') {
    if (listedByElement.some(({ listedJumps }) => listedJumps.some((jump) => jump.rotations === 5))) {
      add('SP_QUINT_NOT_ALLOWED', 'SPでは5回転ジャンプは認められていません。')
    }
    if (listedByElement.some(({ element }) => element.jumps.some((jump) => jump.type === 'Eu'))) {
      add('SP_EULER_NOT_ALLOWED', 'SPのジャンプコンビネーションにEuは含められません。')
    }
    if (choreographicSpins.length > 0) {
      add('SP_CHSP_NOT_ALLOWED', 'ChSpはFSのみの要素です。')
    }
    if (stepElements.length !== 1) {
      add('SP_STEP_SEQUENCE_COUNT', 'SPにはStep Sequenceを1つ含める必要があります。')
    }
    return violations
  }

  if (jumpElements.length !== 6) {
    add('FS_JUMP_ELEMENT_COUNT', 'FSのジャンプ要素は6つ必要です。')
  }
  if (!listedByElement.some(({ listedJumps }) => listedJumps.some((jump) => jump.type === 'A'))) {
    add('FS_AXEL_REQUIRED', 'FSにはアクセル系ジャンプを少なくとも1つ含める必要があります。')
  }

  const multiJumpElements = listedByElement.filter(({ listedJumps }) => listedJumps.length > 1)
  const sequences = multiJumpElements.filter(({ element }) => element.jumpElementKind === 'SEQUENCE')
  const combinations = multiJumpElements.filter(({ element }) => element.jumpElementKind === 'COMBINATION')
  if (multiJumpElements.length > 2) {
    add('FS_COMBINATION_COUNT', 'FSのコンビネーション／シークエンスは最大2要素です。')
  }
  if (sequences.length > 1) {
    add('FS_SEQUENCE_COUNT', 'FSのジャンプシークエンスは最大1要素です。')
  }
  if (multiJumpElements.length === 2) {
    const jumpCounts = multiJumpElements
      .map(({ listedJumps }) => listedJumps.length)
      .sort((left, right) => right - left)
    if (jumpCounts[0] > 3 || jumpCounts[1] > 2) {
      add('FS_COMBINATION_LENGTH', '2つの連続ジャンプ要素は、3本までの要素と2本までの要素に分けてください。')
    }
  }
  if (sequences.length === 1) {
    const sequenceJumps = sequences[0].listedJumps
    if (
      sequenceJumps.length < 2
      || sequenceJumps.length > 3
      || !sequenceJumps.slice(1).some((jump) => jump.type === 'A')
    ) {
      add('FS_SEQUENCE_SHAPE', 'シークエンスは2〜3本で、2本目または3本目にアクセル系ジャンプが必要です。')
    }
    if (multiJumpElements.length === 2 && combinations[0]?.element.jumps.some((jump) => jump.type === 'Eu')) {
      add('FS_SEQUENCE_EULER_COMBINATION', 'シークエンスと組み合わせるコンビネーションにEuは含められません。')
    }
    if (multiJumpElements.length === 2 && combinations.length !== 1) {
      add('FS_SEQUENCE_PAIRING', 'シークエンスを含む場合、もう1要素はEuを使わないコンビネーションにしてください。')
    }
  }
  if (listedByElement.some(({ element, listedJumps }) =>
    element.jumpElementKind === 'SOLO' && listedJumps.length > 1,
  )) {
    add('FS_SOLO_HAS_MULTIPLE_JUMPS', '複数ジャンプを含む要素はコンビネーションまたはシークエンスに指定してください。')
  }

  const allJumpOccurrences = listedByElement.flatMap(({ element, listedJumps }) =>
    listedJumps.map((jump) => ({ element, jump })),
  )
  const jumpTypeCounts = new Map<string, number>()
  const doubleJumpCounts = new Map<string, number>()
  const highJumpCounts = new Map<string, number>()
  const eulerCount = jumpElements.reduce(
    (total, element) => total + element.jumps.filter((jump) => jump.type === 'Eu').length,
    0,
  )

  for (const { element, jump } of allJumpOccurrences) {
    const typeCount = jumpTypeCounts.get(jump.type) ?? 0
    jumpTypeCounts.set(jump.type, typeCount + 1)
    if (jump.rotations === 2) {
      const code = `${jump.rotations}${jump.type}`
      doubleJumpCounts.set(code, (doubleJumpCounts.get(code) ?? 0) + 1)
    }
    if (jump.rotations !== null && jump.rotations >= 3) {
      const code = `${jump.rotations}${jump.type}`
      highJumpCounts.set(code, (highJumpCounts.get(code) ?? 0) + 1)
    }
    if (jump.rotations === 5 && element.jumpElementKind !== 'SOLO') {
      add('FS_QUINT_SOLO_ONLY', 'FSの5回転ジャンプは単独ジャンプとしてのみ実施できます。')
    }
  }
  if ([...jumpTypeCounts.values()].some((count) => count > 3)) {
    add('FS_JUMP_TYPE_REPEAT', '同じ種類のジャンプは回転数にかかわらず最大3回です。')
  }
  if ([...doubleJumpCounts.values()].some((count) => count > 2)) {
    add('FS_DOUBLE_REPEAT', '同じ2回転ジャンプ（2Aを含む）は合計2回までです。')
  }
  if ([...highJumpCounts.values()].some((count) => count > 2)) {
    add('FS_HIGH_JUMP_REPEAT', '同じ3回転以上のジャンプは最大2回までです。')
  }
  if ([...highJumpCounts.values()].filter((count) => count >= 2).length > 2) {
    add('FS_REPEATED_HIGH_JUMP_COUNT', '3回転以上のジャンプで2回繰り返せる種類は最大2種類です。')
  }
  if ([...highJumpCounts].filter(([code]) => code.startsWith('4') || code.startsWith('5'))
    .filter(([, count]) => count >= 2).length > 1) {
    add('FS_REPEATED_QUAD_QUINT_COUNT', '2回繰り返せる4回転／5回転ジャンプは合計1種類までです。')
  }
  if (eulerCount > 1) {
    add('FS_EULER_COUNT', 'FSで実施できるEuはプログラム全体で1回までです。')
  }

  const freeSkatingChoreoSequences = choreographicElements.filter(
    (element) => getElementCodeWithoutV(element) === 'ChSq1',
  )
  if (freeSkatingChoreoSequences.length !== 1) {
    add('FS_CHSQ_REQUIRED', 'FSにはChSqを1つ含める必要があります。')
  }
  if (choreographicSpins.length !== 1) {
    add('FS_CHSP_REQUIRED', 'FSにはChSpを1つ含める必要があります。')
  }
  if (spins.length + choreographicSpins.length > 3) {
    add('FS_SPIN_COUNT', 'FSのスピン要素はChSpを含めて最大3つです。')
  }
  if (!spins.some((element) => getElementCodeWithoutV(element).includes('CoSp'))) {
    add('FS_SPIN_COMBINATION_REQUIRED', 'FSにはスピンコンビネーションを1つ含める必要があります。')
  }
  if (!spins.some((element) => {
    const code = getElementCodeWithoutV(element)
    return code.startsWith('F') && !code.includes('CoSp')
  })) {
    add('FS_FLYING_SPIN_REQUIRED', 'FSには足換え・姿勢変更のないフライングスピンを1つ含める必要があります。')
  }

  if (entry.division === 'JUNIOR' && stepElements.length > 0) {
    add('JUNIOR_FS_STEP_NOT_INCLUDED', '2026–2027シーズンのジュニアFSにStep Sequenceは含まれません。')
  } else if (entry.division === 'SENIOR' && stepElements.length !== 1) {
    add('SENIOR_FS_STEP_SEQUENCE_COUNT', 'シニアFSにはStep Sequenceを1つ含める必要があります。')
  }
  return violations
}

export function getDefaultPcs(division: CompetitionEntry['division']): PcsValues {
  const value = division === 'JUNIOR' ? 7.5 : 8.5
  return { co: value, pr: value, ss: value }
}
