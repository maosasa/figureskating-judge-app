import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
})

const [
  { competitionData, sovByCode },
  {
    addJumpToCombination,
    completePendingEulerInsertion,
    createScoredElement,
    createScoredElements,
    createJumpPart,
    formatJumpSequence,
    getSpinTypeSelection,
    insertJumpAt,
    isLevelEditableCategory,
    isSpinVAllowed,
    parseJumpSequence,
    replaceJumpAt,
    setSpinType,
    setJumpComboBonus,
    setJumpElementKind,
    toggleSpinVMark,
  },
  {
    calculateBaseValue,
    calculateElementScore,
    calculateFallDeduction,
    calculateProgramScore,
    getRepeatReducedJumpIndexes,
    validateProgramRules,
  },
  { getJumpCallValues },
  { calculateAggregateUpdate },
  { getScoreRevisionKey },
  { createSavedProgramScore, getSavedProgramScore, parseSavedProgramScore },
  {
    calculateSpinLevel,
    calculateStSqLevel,
    createEmptySpinRequirements,
    createEmptyStSqRequirements,
    SPIN_FEATURES,
    STSQ_TURN_TYPES,
  },
  {
    getNextUnenteredGoeElementId,
    getUnenteredGoeElementIds,
    shouldConfirmIncompleteScore,
  },
  { createResultImageFileName, resultPngDataUrlToBlob },
] = await Promise.all([
  server.ssrLoadModule('/src/data/masterData.ts'),
  server.ssrLoadModule('/src/lib/elementParser.ts'),
  server.ssrLoadModule('/src/lib/scoringEngine.ts'),
  server.ssrLoadModule('/src/utils/sov.ts'),
  server.ssrLoadModule('/src/lib/scoreAggregation.ts'),
  server.ssrLoadModule('/src/lib/scoreRevision.ts'),
  server.ssrLoadModule('/src/lib/scoreRepository.ts'),
  server.ssrLoadModule('/src/utils/levelCalculator.ts'),
  server.ssrLoadModule('/src/lib/scoreInputStatus.ts'),
  server.ssrLoadModule('/src/lib/resultImageExport.ts'),
])

after(async () => {
  await server.close()
})

const seniorEntry = competitionData.entries.find(
  (entry) => entry.division === 'SENIOR' && entry.segment === 'FS',
)

function createValidProgram(entry = seniorEntry) {
  const elements = [
    createScoredElement('3F+Eu+2T+2A', 1),
    createScoredElement('3Lz+3S', 2),
    createScoredElement('2S', 3),
    createScoredElement('2Lo', 4),
    createScoredElement('3T', 5),
    createScoredElement('4F', 6),
    createScoredElement('FCSp4', 7),
    createScoredElement('CCoSp4', 8),
    createScoredElement('ChSp1', 9),
  ]
  elements.push(createScoredElement('ChSq1', 10))
  if (entry.division === 'SENIOR') elements.push(createScoredElement('StSq4', 11))
  return elements
}

test('2026-27 SOV uses zero-value Euler, quint jumps and ChSp values', () => {
  assert.equal(sovByCode.get('Eu').base_value, 0)
  assert.equal(sovByCode.get('Eu').goe_factor, 0)
  assert.equal(calculateBaseValue('5T'), 14)
  assert.equal(calculateBaseValue('ChSp1'), 3.5)
  assert.equal(calculateBaseValue('ChSq1'), 3.5)
  assert.equal(calculateBaseValue('LSp4'), 3.2)
  assert.equal(calculateBaseValue('StSq4'), 4.1)
  assert.equal(sovByCode.has('5A'), false)
})

test('junior PCS factors match senior factors for both segments', () => {
  const expected = [
    ['JUNIOR_MEN', 'SP', 1.67, 40.08],
    ['JUNIOR_MEN', 'FS', 3.33, 79.92],
    ['JUNIOR_WOMEN', 'SP', 1.33, 31.92],
    ['JUNIOR_WOMEN', 'FS', 2.67, 64.08],
    ['MEN', 'SP', 1.67, 40.08],
    ['MEN', 'FS', 3.33, 79.92],
    ['WOMEN', 'SP', 1.33, 31.92],
    ['WOMEN', 'FS', 2.67, 64.08],
  ]
  for (const [category, segment, factor, pcsScore] of expected) {
    const entries = competitionData.entries.filter(
      (entry) => entry.category === category && entry.segment === segment,
    )
    assert.equal(entries.length, 6)
    assert.ok(entries.every((entry) => entry.pcs_factor === factor))
    assert.equal(
      calculateProgramScore(
        entries[0],
        [],
        { co: 8, pr: 8, ss: 8 },
        0,
      ).pcs,
      pcsScore,
    )
  }

})

test('GOE input status distinguishes an unentered element from an entered zero and skips NV', () => {
  const elements = [
    { id: 'first', goeGrade: 0 },
    { id: 'second', goeGrade: 0 },
    { id: 'no-value', goeGrade: 0, isNv: true },
  ]
  const entered = new Set(['first'])

  assert.deepEqual(getUnenteredGoeElementIds(elements, entered), ['second'])
  assert.equal(getNextUnenteredGoeElementId(elements, entered, 'first'), 'second')
  assert.equal(getNextUnenteredGoeElementId(elements, new Set(['first', 'second']), 'second'), null)
})

test('incomplete score confirmation is required for missing GOE or untouched PCS only', () => {
  const elements = [{ id: 'jump' }, { id: 'spin' }]
  assert.equal(shouldConfirmIncompleteScore(elements, new Set(['jump']), true), true)
  assert.equal(shouldConfirmIncompleteScore(elements, new Set(['jump', 'spin']), false), true)
  assert.equal(shouldConfirmIncompleteScore(elements, new Set(['jump', 'spin']), true), false)
  assert.equal(
    shouldConfirmIncompleteScore([{ id: 'no-value', isNv: true }], new Set(), true),
    false,
  )
})

test('result image export creates a PNG blob and a safe entry-and-segment file name', async () => {
  const blob = resultPngDataUrlToBlob(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/pfoAAAAASUVORK5CYII=',
  )
  assert.equal(blob.type, 'image/png')
  assert.ok(blob.size > 0)
  const signature = new Uint8Array(await blob.arrayBuffer()).slice(0, 8)
  assert.deepEqual([...signature], [137, 80, 78, 71, 13, 10, 26, 10])
  assert.equal(createResultImageFileName('entry/unsafe', 'FS'), 'judging-result-entry-unsafe-FS.png')
})

test('jump calls parse and format per component in protocol order', () => {
  const code = '3Lze<+3Tq'
  const jumps = parseJumpSequence(code)
  assert.equal(formatJumpSequence(jumps), code)
  assert.deepEqual(jumps[0].calls, { edge: 'e', rotation: '<' })
  assert.deepEqual(jumps[1].calls, { rotation: 'q' })
  assert.throws(() => parseJumpSequence('3Te!'), /ジャンプコード/)
  assert.throws(() => parseJumpSequence('3Te'), /エッジコール/)
})

test('jump calls adjust BV and GOE width, including combination and second-half scoring', () => {
  assert.deepEqual(getJumpCallValues(parseJumpSequence('3Lzq')[0]), {
    baseValue: 4.72,
    goeFactor: 0.47,
  })
  assert.deepEqual(getJumpCallValues(parseJumpSequence('3Lz!')[0]), {
    baseValue: 5.9,
    goeFactor: 0.59,
  })
  assert.deepEqual(getJumpCallValues(parseJumpSequence('3Lz<')[0]), {
    baseValue: 4.72,
    goeFactor: 0.47,
  })
  assert.deepEqual(getJumpCallValues(parseJumpSequence('3Lze')[0]), {
    baseValue: 4.72,
    goeFactor: 0.47,
  })
  assert.deepEqual(getJumpCallValues(parseJumpSequence('3Lzeq')[0]), {
    baseValue: 3.78,
    goeFactor: 0.38,
  })
  assert.deepEqual(getJumpCallValues(parseJumpSequence('3Lze<')[0]), {
    baseValue: 3.78,
    goeFactor: 0.38,
  })
  assert.deepEqual(getJumpCallValues(parseJumpSequence('4T<<')[0]), {
    baseValue: 4.2,
    goeFactor: 0.42,
  })
  assert.deepEqual(getJumpCallValues(parseJumpSequence('3A<<')[0]), {
    baseValue: 3.3,
    goeFactor: 0.33,
  })
  assert.deepEqual(getJumpCallValues(parseJumpSequence('1A<<')[0]), {
    baseValue: 0,
    goeFactor: 0,
  })
  assert.deepEqual(getJumpCallValues(parseJumpSequence('3Lze<<')[0]), {
    baseValue: 1.68,
    goeFactor: 0.17,
  })

  const combination = createScoredElement('3Lz!+3T<', 1, { isSecondHalf: true })
  const scored = calculateElementScore({ ...combination, goeGrade: 1 })
  assert.equal(scored.baseValue, 10.19)
  assert.equal(scored.goeValue, 0.59)
})

test('+COMBO reduces BV and GOE, compounds with q and second-half bonus, and turns off when another jump is added', () => {
  const solo = createScoredElement('4T', 1)
  const comboBonus = setJumpComboBonus(solo, true)
  const comboScore = calculateElementScore({ ...comboBonus, goeGrade: 1 })
  assert.equal(comboBonus.isComboBonus, true)
  assert.equal(comboScore.baseValue, 7.6)
  assert.equal(comboScore.goeValue, 0.76)

  const qValues = getJumpCallValues(parseJumpSequence('4Tq')[0])
  assert.deepEqual(qValues, { baseValue: 7.6, goeFactor: 0.76 })
  const qCombo = setJumpComboBonus(createScoredElement('4Tq', 1), true)
  const qComboScore = calculateElementScore({ ...qCombo, goeGrade: 1 })
  assert.equal(qComboScore.baseValue, 6.08)
  assert.equal(qComboScore.goeValue, 0.61)

  const secondHalfScore = calculateElementScore({
    ...qCombo,
    isSecondHalf: true,
    goeGrade: 1,
  })
  assert.equal(secondHalfScore.baseValue, 6.69)
  assert.equal(secondHalfScore.goeValue, 0.61)

  const withSecondJump = addJumpToCombination(comboBonus, createJumpPart(3, 'T'))
  assert.equal(withSecondJump.isComboBonus, false)
  assert.equal(calculateElementScore(withSecondJump).baseValue, 13.7)

  const ordinaryCombination = createScoredElement('4T+3T', 1)
  assert.equal(ordinaryCombination.isComboBonus, false)
  assert.equal(calculateElementScore(ordinaryCombination).baseValue, 13.7)
})

test('aggregate update counts new programs once and applies resubmission score deltas', () => {
  const first = calculateAggregateUpdate(null, null, { total: 100, tes: 60, pcs: 40 })
  assert.deepEqual(first, { sampleCount: 1, total: 100, tes: 60, pcs: 40 })

  const updated = calculateAggregateUpdate(
    first,
    { total: 100, tes: 60, pcs: 40 },
    { total: 90, tes: 55, pcs: 35 },
  )
  assert.deepEqual(updated, { sampleCount: 1, total: 90, tes: 55, pcs: 35 })

  const withAnotherUser = calculateAggregateUpdate(
    updated,
    null,
    { total: 120, tes: 70, pcs: 50 },
  )
  assert.deepEqual(withAnotherUser, { sampleCount: 2, total: 210, tes: 125, pcs: 85 })
})

test('score revision changes when calls, GOE, PCS or deductions change', () => {
  const elements = [createScoredElement('3Lz!+3T<', 1)]
  const pcs = { co: 8.5, pr: 8.5, ss: 8.5 }
  const baseline = getScoreRevisionKey(elements, pcs, 0)
  assert.equal(getScoreRevisionKey(structuredClone(elements), { ...pcs }, 0), baseline)
  assert.notEqual(
    getScoreRevisionKey([createScoredElement('3Lze+3T<', 1)], pcs, 0),
    baseline,
  )
  assert.notEqual(
    getScoreRevisionKey([{ ...elements[0], goeGrade: 1 }], pcs, 0),
    baseline,
  )
  assert.notEqual(
    getScoreRevisionKey(elements, { ...pcs, co: 8.75 }, 0),
    baseline,
  )
  assert.notEqual(getScoreRevisionKey(elements, pcs, 1), baseline)
})

test('saved program details round-trip with jump calls and recomputed totals', () => {
  const entry = seniorEntry
  const elements = createScoredElements(entry)
  elements[0] = createScoredElement('3Lze<+2Tq', 1)
  elements[0].goeGrade = 2
  const spinIndex = elements.findIndex((element) => element.category === 'SPIN')
  const plannedSpin = elements[spinIndex]
  elements[spinIndex] = setSpinType(createScoredElement('CSSp4', plannedSpin.order, {
    id: plannedSpin.id,
    plannedCode: plannedSpin.plannedCode,
  }), { posture: 'C', changeFoot: true, flying: false })
  const pcsValues = { co: 8.75, pr: 8.5, ss: 8.25 }
  const deductionExtra = 1
  const score = calculateProgramScore(
    entry,
    elements,
    pcsValues,
    deductionExtra + elements.filter((element) => element.isFall).length,
  )
  const saved = createSavedProgramScore({
    uid: 'anonymous-test-user',
    entry,
    score,
    elements,
    pcsValues,
    deductionExtra,
  })
  const restored = parseSavedProgramScore(saved, entry, 'anonymous-test-user')

  assert.equal(restored.total, score.total)
  assert.equal(restored.deductions, deductionExtra)
  assert.equal(restored.elements[0].code, '3Lze<+2Tq')
  assert.deepEqual(restored.elements[0].jumps[0].calls, { edge: 'e', rotation: '<' })
  assert.equal(restored.elements[spinIndex].code, 'CCSp4')
  assert.equal(calculateElementScore(restored.elements[spinIndex]).baseValue, 3.8)
  assert.deepEqual(restored.pcsValues, pcsValues)
})

test('+COMBO survives save and restore while records without the optional field default to off', () => {
  const elements = createScoredElements(seniorEntry)
  const first = elements[0]
  elements[0] = setJumpComboBonus(createScoredElement('4Tq', 1, {
    id: first.id,
    plannedCode: first.plannedCode,
  }), true)
  const pcsValues = { co: 8.5, pr: 8.5, ss: 8.5 }
  const score = calculateProgramScore(seniorEntry, elements, pcsValues, 0)
  const saved = createSavedProgramScore({
    uid: 'anonymous-test-user',
    entry: seniorEntry,
    score,
    elements,
    pcsValues,
    deductionExtra: 0,
  })
  const restored = parseSavedProgramScore(saved, seniorEntry, 'anonymous-test-user')
  assert.equal(restored.elements[0].isComboBonus, true)
  assert.equal(calculateElementScore(restored.elements[0]).baseValue, 6.08)

  const legacyElements = createScoredElements(seniorEntry)
  const legacyScore = calculateProgramScore(seniorEntry, legacyElements, pcsValues, 0)
  const legacySaved = createSavedProgramScore({
    uid: 'anonymous-test-user',
    entry: seniorEntry,
    score: legacyScore,
    elements: legacyElements,
    pcsValues,
    deductionExtra: 0,
  })
  for (const element of legacySaved.elements) delete element.isComboBonus
  const restoredLegacy = parseSavedProgramScore(legacySaved, seniorEntry, 'anonymous-test-user')
  assert.equal(restoredLegacy.elements[0].isComboBonus, false)

  const legacySingleCombinationElements = createScoredElements(seniorEntry)
  const firstPlan = legacySingleCombinationElements[0]
  legacySingleCombinationElements[0] = {
    ...createScoredElement('4T', 1, {
      id: firstPlan.id,
      plannedCode: firstPlan.plannedCode,
    }),
    jumpElementKind: 'COMBINATION',
  }
  const legacySingleCombinationScore = calculateProgramScore(
    seniorEntry,
    legacySingleCombinationElements,
    pcsValues,
    0,
  )
  const legacySingleCombinationSaved = createSavedProgramScore({
    uid: 'anonymous-test-user',
    entry: seniorEntry,
    score: legacySingleCombinationScore,
    elements: legacySingleCombinationElements,
    pcsValues,
    deductionExtra: 0,
  })
  for (const element of legacySingleCombinationSaved.elements) delete element.isComboBonus
  const restoredSingleCombination = parseSavedProgramScore(
    legacySingleCombinationSaved,
    seniorEntry,
    'anonymous-test-user',
  )
  assert.equal(restoredSingleCombination.elements[0].jumpElementKind, 'COMBINATION')
  assert.equal(restoredSingleCombination.elements[0].isComboBonus, false)
})

test('saved score loading distinguishes saved, not found, read failure, and incompatible data', async () => {
  const entry = seniorEntry
  const elements = createScoredElements(entry)
  const pcsValues = { co: 8.5, pr: 8.5, ss: 8.5 }
  const score = calculateProgramScore(entry, elements, pcsValues, 0)
  const saved = createSavedProgramScore({
    uid: 'anonymous-test-user',
    entry,
    score,
    elements,
    pcsValues,
    deductionExtra: 0,
  })

  const restored = await getSavedProgramScore(entry, 'anonymous-test-user', async () => saved)
  assert.equal(restored.status, 'saved')
  if (restored.status === 'saved') assert.equal(restored.score.entryId, entry.id)

  const missing = await getSavedProgramScore(entry, 'anonymous-test-user', async () => null)
  assert.deepEqual(missing, { status: 'not-found' })

  const failed = await getSavedProgramScore(entry, 'anonymous-test-user', async () => {
    throw Object.assign(new Error('permission denied'), { code: 'permission-denied' })
  })
  assert.equal(failed.status, 'load-error')

  const incompatible = await getSavedProgramScore(
    entry,
    'anonymous-test-user',
    async () => ({ ...saved, elements: saved.elements.slice(1) }),
  )
  assert.equal(incompatible.status, 'incompatible')
})

test('Euler is zero-value, inserted between listed jumps, and not a jump count', () => {
  assert.equal(calculateBaseValue('3F+Eu+3S'), 9.6)
  const threeListed = createScoredElement('3F+3S+2A', 1)
  const withEuler = insertJumpAt(threeListed, 2, { rotations: null, type: 'Eu' })
  assert.equal(withEuler.code, '3F+3S+Eu+2A')
  assert.equal(withEuler.jumps.filter((jump) => jump.type !== 'Eu').length, 3)
})

test('legacy senior fall deductions recalculate on load and are marked for resubmission', () => {
  const elements = createScoredElements(seniorEntry).map((element, index) =>
    index < 3 ? { ...element, isFall: true } : element,
  )
  const pcsValues = { co: 8.5, pr: 8.5, ss: 8.5 }
  const updatedScore = calculateProgramScore(seniorEntry, elements, pcsValues, 4)
  const saved = createSavedProgramScore({
    uid: 'anonymous-test-user',
    entry: seniorEntry,
    score: updatedScore,
    elements,
    pcsValues,
    deductionExtra: 0,
  })
  const legacyScore = calculateProgramScore(seniorEntry, elements, pcsValues, 3)
  const restored = parseSavedProgramScore({
    ...saved,
    deductions: legacyScore.deductions,
    total: legacyScore.total,
  }, seniorEntry, 'anonymous-test-user')

  assert.equal(restored.deductions, 4)
  assert.equal(restored.total, updatedScore.total)
  assert.equal(restored.needsResave, true)
})

test('a pending Euler can be completed after adding the next jump', () => {
  const singleJump = createScoredElement('3F', 1)
  const completed = completePendingEulerInsertion(
    singleJump,
    1,
    createJumpPart(2, 'T'),
  )
  assert.equal(completed.code, '3F+Eu+2T')

  const zeroPlaceholder = createScoredElement('0', 2)
  const firstJump = replaceJumpAt(zeroPlaceholder, 0, createJumpPart(3, 'F'))
  const completedFromZero = completePendingEulerInsertion(
    firstJump,
    1,
    createJumpPart(2, 'T'),
  )
  assert.equal(completedFromZero.code, '3F+Eu+2T')
})

test('sequence elements use full jump values and require an Axel after the first jump', () => {
  const sequence = setJumpElementKind(createScoredElement('3T+2A', 1), 'SEQUENCE')
  assert.equal(sequence.jumpElementKind, 'SEQUENCE')
  assert.equal(calculateElementScore(sequence).baseValue, 7.5)
  assert.throws(
    () => setJumpElementKind(createScoredElement('3T+3S', 1), 'SEQUENCE'),
    /アクセル系ジャンプ/,
  )
})

test('FS rule checks accept the compliant element structure', () => {
  assert.deepEqual(validateProgramRules(seniorEntry, createValidProgram()), [])
})

test('FS rule checks require one ChSq in addition to ChSp', () => {
  const withoutChoreoSequence = createValidProgram().filter((element) => element.code !== 'ChSq1')
  assert.ok(validateProgramRules(seniorEntry, withoutChoreoSequence).some(
    (violation) => violation.code === 'FS_CHSQ_REQUIRED',
  ))
})

test('FS rule checks report missing Axel and unbalanced combination lengths', () => {
  const noAxel = createValidProgram()
  noAxel[0] = createScoredElement('3F+Eu+2T+2S', 1)
  noAxel[1] = createScoredElement('3Lz+3S', 2)
  assert.ok(validateProgramRules(seniorEntry, noAxel).some(
    (violation) => violation.code === 'FS_AXEL_REQUIRED',
  ))

  const longSecondCombination = createValidProgram()
  longSecondCombination[0] = createScoredElement('3F+2T+2A', 1)
  longSecondCombination[1] = createScoredElement('3Lz+3S+2A', 2)
  assert.ok(validateProgramRules(seniorEntry, longSecondCombination).some(
    (violation) => violation.code === 'FS_COMBINATION_LENGTH',
  ))
})

test('FS rule checks reject Euler in the combination paired with a sequence', () => {
  const elements = createValidProgram()
  elements[0] = setJumpElementKind(createScoredElement('3F+Eu+2T+2A', 1), 'SEQUENCE')
  elements[1] = createScoredElement('3Lz+Eu+3S', 2)
  const codes = validateProgramRules(seniorEntry, elements).map((violation) => violation.code)
  assert.ok(codes.includes('FS_SEQUENCE_EULER_COMBINATION'))
  assert.ok(codes.includes('FS_EULER_COUNT'))
})

test('second solo repetition receives 80% BV while GOE uses the original BV', () => {
  const elements = [createScoredElement('3T', 1), createScoredElement('3T', 2)]
  const repeatIndexes = getRepeatReducedJumpIndexes(elements)
  assert.equal(repeatIndexes.get(elements[1].id)?.has(0), true)
  const score = calculateElementScore(
    { ...elements[1], goeGrade: 1 },
    sovByCode,
    repeatIndexes.get(elements[1].id),
  )
  assert.equal(score.baseValue, 3.36)
  assert.equal(score.goeValue, 0.42)
  assert.equal(score.score, 3.78)
  assert.equal(score.repeatReduced, true)
  const negativeGoe = calculateElementScore(
    { ...elements[1], goeGrade: -5 },
    sovByCode,
    repeatIndexes.get(elements[1].id),
  )
  assert.equal(negativeGoe.goeValue, -2.1)

  const spEntry = { ...seniorEntry, segment: 'SP', planned_elements: [] }
  const programScore = calculateProgramScore(
    spEntry,
    elements,
    { co: 8.5, pr: 8.5, ss: 8.5 },
    0,
  )
  assert.equal(programScore.tes, 7.56)
})

test('repeat in a combination affects its BV but not difficulty selection for GOE', () => {
  const elements = [
    createScoredElement('3Lz+2T', 1),
    createScoredElement('3Lz', 2),
    createScoredElement('3Lz+3F', 3),
  ]
  const repeatIndexes = getRepeatReducedJumpIndexes(elements)
  assert.equal(repeatIndexes.get(elements[2].id)?.has(0), true)
  const score = calculateElementScore(
    { ...elements[2], goeGrade: 1 },
    sovByCode,
    repeatIndexes.get(elements[2].id),
  )
  assert.equal(score.baseValue, 10.02)
  assert.equal(score.goeValue, 0.59)

  const afterCalls = [createScoredElement('3T<', 1), createScoredElement('3T<', 2)]
  const callRepeatIndexes = getRepeatReducedJumpIndexes(afterCalls)
  const underrotated = calculateElementScore(
    { ...afterCalls[1], goeGrade: 1 },
    sovByCode,
    callRepeatIndexes.get(afterCalls[1].id),
  )
  assert.equal(underrotated.baseValue, 2.69)
  assert.equal(underrotated.goeValue, 0.34)

  const edgeCalls = [createScoredElement('3Lze', 1), createScoredElement('3Lze', 2)]
  const edgeRepeatIndexes = getRepeatReducedJumpIndexes(edgeCalls)
  const edgeCalled = calculateElementScore(
    { ...edgeCalls[1], goeGrade: 1 },
    sovByCode,
    edgeRepeatIndexes.get(edgeCalls[1].id),
  )
  assert.equal(edgeCalled.baseValue, 3.78)
  assert.equal(edgeCalled.goeValue, 0.47)
})

test('third 3T in a combination has a 3.36 BV after +REP', () => {
  const elements = [
    createScoredElement('3T+3T', 1),
    createScoredElement('3F+3T', 2),
  ]
  const repeatIndexes = getRepeatReducedJumpIndexes(elements)
  assert.equal(repeatIndexes.get(elements[1].id)?.has(1), true)
  const score = calculateElementScore(elements[1], sovByCode, repeatIndexes.get(elements[1].id))
  assert.equal(score.baseValue, 8.66)
})

test('+REP is recalculated from saved elements after score restore', () => {
  const entry = seniorEntry
  const elements = createScoredElements(entry)
  elements[0] = createScoredElement('3T', 1, {
    id: elements[0].id,
    plannedCode: elements[0].plannedCode,
  })
  elements[1] = createScoredElement('3T', 2, {
    id: elements[1].id,
    plannedCode: elements[1].plannedCode,
  })
  const pcsValues = { co: 8.5, pr: 8.5, ss: 8.5 }
  const score = calculateProgramScore(entry, elements, pcsValues, 0)
  const saved = createSavedProgramScore({
    uid: 'anonymous-test-user',
    entry,
    score,
    elements,
    pcsValues,
    deductionExtra: 0,
  })
  const restored = parseSavedProgramScore(saved, entry, 'anonymous-test-user')
  const repeatIndexes = getRepeatReducedJumpIndexes(restored.elements)

  assert.equal(restored.total, score.total)
  assert.equal(repeatIndexes.get(restored.elements[1].id)?.has(0), true)
  assert.equal(
    calculateElementScore(
      restored.elements[1],
      sovByCode,
      repeatIndexes.get(restored.elements[1].id),
    ).baseValue,
    3.36,
  )
})

test('repeat detection marks jump indexes, respects combinations and ignores Euler', () => {
  const secondSolo = [createScoredElement('3T', 1), createScoredElement('3T', 2)]
  assert.deepEqual(
    [...getRepeatReducedJumpIndexes(secondSolo).get(secondSolo[1].id)],
    [0],
  )

  const thirdWithCombination = [
    createScoredElement('3T+2A', 1),
    createScoredElement('3T', 2),
    createScoredElement('3T', 3),
  ]
  assert.equal(
    getRepeatReducedJumpIndexes(thirdWithCombination).get(thirdWithCombination[2].id)?.has(0),
    true,
  )
  assert.equal(getRepeatReducedJumpIndexes(thirdWithCombination).has(thirdWithCombination[1].id), false)

  const oneInCombination = [createScoredElement('3T+2A', 1), createScoredElement('3T', 2)]
  assert.equal(getRepeatReducedJumpIndexes(oneInCombination).size, 0)

  const comboBonusElement = setJumpComboBonus(createScoredElement('3T', 1), true)
  const comboBonusPair = [comboBonusElement, createScoredElement('3T', 2)]
  assert.equal(getRepeatReducedJumpIndexes(comboBonusPair).size, 0)

  const eulers = [
    createScoredElement('3T+Eu+2A', 1),
    createScoredElement('3T+Eu+2A', 2),
    createScoredElement('3F+Eu+2T', 3),
  ]
  assert.equal(getRepeatReducedJumpIndexes(eulers).size, 0)

  const beforeEdit = getRepeatReducedJumpIndexes(secondSolo)
  const afterEdit = getRepeatReducedJumpIndexes([
    secondSolo[0],
    replaceJumpAt(secondSolo[1], 0, createJumpPart(3, 'S')),
  ])
  assert.equal(beforeEdit.has(secondSolo[1].id), true)
  assert.equal(afterEdit.size, 0)
})

test('NV elements score zero and Fall elements add deductions', () => {
  const elements = createValidProgram()
  const nvElement = { ...elements[0], isNv: true }
  const fallElement = { ...elements[1], isFall: true, goeGrade: -5 }
  const nvScore = calculateElementScore(nvElement)
  assert.equal(nvScore.baseValue, 0)
  assert.equal(nvScore.goeValue, 0)
  assert.equal(nvScore.score, 0)

  const entry = { ...seniorEntry, planned_elements: [] }
  const score = calculateProgramScore(
    entry,
    [nvElement, fallElement],
    { co: 8.5, pr: 8.5, ss: 8.5 },
    2,
  )
  assert.equal(score.deductions, 2)
  assert.equal(score.total, score.tes + score.pcs - 2)
})

test('fall deductions follow division-specific schedules from zero to six falls', () => {
  const seniorExpected = [0, 1, 2, 4, 6, 9, 12]
  const juniorExpected = [0, 1, 2, 3, 4, 5, 6]
  const juniorEntry = competitionData.entries.find(
    (candidate) => candidate.division === 'JUNIOR' && candidate.segment === 'FS',
  )
  assert.ok(juniorEntry)

  for (let fallCount = 0; fallCount <= 6; fallCount += 1) {
    assert.equal(calculateFallDeduction('SENIOR', fallCount), seniorExpected[fallCount])
    assert.equal(calculateFallDeduction('JUNIOR', fallCount), juniorExpected[fallCount])

    for (const [entry, expectedDeduction] of [
      [seniorEntry, seniorExpected[fallCount]],
      [juniorEntry, juniorExpected[fallCount]],
    ]) {
      const elements = createScoredElements(entry)
      for (let index = 0; index < fallCount; index += 1) {
        elements[index] = { ...elements[index], isFall: true }
      }
      const score = calculateProgramScore(
        entry,
        elements,
        { co: 8.5, pr: 8.5, ss: 8.5 },
        calculateFallDeduction(entry.division, fallCount),
      )
      assert.equal(score.deductions, expectedDeduction)
      assert.equal(score.total, Math.max(0, score.tes + score.pcs - expectedDeduction))
    }
  }
})

test('master free-skating plans follow 2026-27 structure', () => {
  const freeSkatingEntries = competitionData.entries.filter((entry) => entry.segment === 'FS')
  for (const entry of freeSkatingEntries) {
    const plannedElements = entry.planned_elements.map((element) =>
      createScoredElement(element.default_code, element.order, {
        isSecondHalf: element.is_second_half,
      }),
    )
    const violations = validateProgramRules(entry, plannedElements)
    assert.deepEqual(violations, [], `${entry.id} has rule warnings`)

    const expectedElementCount = entry.division === 'SENIOR' ? 11 : 10
    assert.equal(entry.planned_elements.length, expectedElementCount, `${entry.id} element count`)
    assert.equal(entry.planned_elements.filter((element) => element.category === 'JUMP').length, 6)
    assert.equal(entry.planned_elements.filter((element) => element.default_code === 'ChSp1').length, 1)
    assert.equal(entry.planned_elements.filter((element) => element.default_code === 'ChSq1').length, 1)
    assert.equal(
      entry.planned_elements.filter((element) => element.category === 'STEP').length,
      entry.division === 'SENIOR' ? 1 : 0,
    )
  }
})

test('StSq variety levels use the specified performed-turn thresholds', () => {
  const expectedLevels = [
    [0, 'B'],
    [4, 'B'],
    [5, '1'],
    [6, '1'],
    [7, '2'],
    [8, '2'],
    [9, '3'],
    [10, '3'],
    [11, '4'],
    [12, '4'],
  ]

  for (const [count, expectedLevel] of expectedLevels) {
    const requirements = createEmptyStSqRequirements()
    const slots = STSQ_TURN_TYPES.flatMap(({ key }) => [
      [key, 'ccw'],
      [key, 'cw'],
    ])
    for (const [turn, direction] of slots.slice(0, count)) {
      requirements.turns[turn][direction] = true
    }

    assert.equal(calculateStSqLevel(requirements).varietyLevel, expectedLevel === 'B'
      ? 0
      : Number(expectedLevel))
  }
})

test('StSq final level is capped by the variety and three additional requirements', () => {
  const requirements = createEmptyStSqRequirements()
  const slots = STSQ_TURN_TYPES.flatMap(({ key }) => [
    [key, 'ccw'],
    [key, 'cw'],
  ])
  for (const [turn, direction] of slots.slice(0, 9)) {
    requirements.turns[turn][direction] = true
  }

  assert.equal(calculateStSqLevel(requirements).level, '1')
  requirements.bothDirections = true
  assert.equal(calculateStSqLevel(requirements).level, '2')
  requirements.upperBodyMovement = true
  assert.equal(calculateStSqLevel(requirements).level, '3')
  requirements.difficultCombinations = true
  assert.equal(calculateStSqLevel(requirements).level, '3')

  for (const { key } of STSQ_TURN_TYPES.slice(0, 6)) {
    requirements.turns[key].ccw = true
    requirements.turns[key].cw = true
  }
  assert.equal(calculateStSqLevel(requirements).level, '4')
  assert.equal(calculateStSqLevel(requirements).baseValue, 4.1)
})

test('Spin level counts features up to level 4 and applies V to code and value', () => {
  for (let count = 0; count <= SPIN_FEATURES.length; count += 1) {
    const requirements = createEmptySpinRequirements()
    for (const { key } of SPIN_FEATURES.slice(0, count)) {
      requirements.features[key] = true
    }
    const expectedLevel = count === 0 ? 'B' : String(Math.min(count, 4))
    const result = calculateSpinLevel('CCoSp', requirements)
    assert.equal(result.level, expectedLevel)
    assert.equal(result.code, `CCoSp${expectedLevel}`)
  }

  const vMarked = createEmptySpinRequirements(true)
  vMarked.features.difficultVariationOne = true
  assert.equal(calculateSpinLevel('CCoSp', vMarked).code, 'CCoSp1V')
  assert.equal(calculateSpinLevel('CCoSp', vMarked).baseValue, 1.8)
})

test('spin type selector covers all 20 posture and prefix combinations', () => {
  const source = createScoredElement('CSSp4', 1)
  const postures = ['U', 'L', 'S', 'C', 'Co']
  for (const posture of postures) {
    for (const changeFoot of [false, true]) {
      for (const flying of [false, true]) {
        const selection = { posture, changeFoot, flying }
        const prefix = `${flying ? 'F' : ''}${changeFoot ? 'C' : ''}${posture}Sp`
        const updated = setSpinType(source, selection)
        assert.equal(updated.code, `${prefix}4`)
        assert.equal(updated.level, '4')
        assert.equal(sovByCode.has(updated.code), true)
        assert.equal(isSpinVAllowed(selection), changeFoot || flying || posture === 'Co')
        if (isSpinVAllowed(selection)) assert.equal(sovByCode.has(`${prefix}4V`), true)
      }
    }
  }

  const changedPosture = setSpinType(source, {
    ...getSpinTypeSelection(source),
    posture: 'C',
  })
  assert.equal(changedPosture.code, 'CCSp4')
  assert.equal(calculateBaseValue(changedPosture.code), 3.8)
  assert.equal(calculateBaseValue('CCSp3'), 3.4)

  const flyingFootChangeSit = setSpinType(source, {
    posture: 'S',
    changeFoot: true,
    flying: true,
  })
  assert.equal(flyingFootChangeSit.code, 'FCSSp4')
  assert.equal(sovByCode.has(flyingFootChangeSit.code), true)
})

test('spin V is cleared when changing to a basic form and unavailable for basic forms', () => {
  const flyingV = createScoredElement('FUSp3V', 1)
  const basic = setSpinType(flyingV, {
    posture: 'U',
    changeFoot: false,
    flying: false,
  })
  assert.equal(basic.code, 'USp3')
  assert.equal(basic.vMark, false)
  assert.throws(() => toggleSpinVMark(basic, true), /Vマークは設定できません/)

  const changeFootSpin = setSpinType(createScoredElement('USp3', 3), {
    posture: 'U',
    changeFoot: true,
    flying: false,
  })
  assert.equal(toggleSpinVMark(changeFootSpin, true).code, 'CUSp3V')
})

test('ChSq and ChSp do not expose editable element levels', () => {
  for (const code of ['ChSq1', 'ChSp1']) {
    const element = createScoredElement(code, 1)
    assert.equal(element.category, 'CHOREO')
    assert.equal(isLevelEditableCategory(element.category), false)
    assert.equal(calculateBaseValue(code), 3.5)
    assert.throws(() => getSpinTypeSelection(element), /スピン以外から種類を取得できません/)
    assert.throws(() => setSpinType(element, {
      posture: 'S',
      changeFoot: true,
      flying: false,
    }), /スピン以外は種類を変更できません/)
  }
  assert.equal(isLevelEditableCategory('SPIN'), true)
  assert.equal(isLevelEditableCategory('STEP'), true)
})

test('OPEN demo category has six fictional FS entries and preserves the 48 official entries', () => {
  const officialEntries = competitionData.entries.filter((entry) => entry.category !== 'OPEN')
  const demoEntries = competitionData.entries.filter((entry) => entry.category === 'OPEN')

  assert.equal(officialEntries.length, 48)
  assert.equal(demoEntries.length, 6)
  assert.ok(demoEntries.every((entry) => entry.segment === 'FS'))
  assert.ok(demoEntries.every((entry) => entry.skater_name.startsWith('デモ選手 ')))
  assert.equal(new Set(demoEntries.map((entry) => entry.id)).size, 6)
  assert.equal(new Set(demoEntries.map((entry) => entry.skater_name)).size, 6)
})
