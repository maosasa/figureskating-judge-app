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
    createScoredElement,
    createScoredElements,
    formatJumpSequence,
    insertJumpAt,
    parseJumpSequence,
    setJumpElementKind,
  },
  {
    calculateBaseValue,
    calculateElementScore,
    calculateProgramScore,
    getRepeatReducedSoloElementIds,
    validateProgramRules,
  },
  { getJumpCallValues },
  { calculateAggregateUpdate },
  { getScoreRevisionKey },
  { createSavedProgramScore, parseSavedProgramScore },
] = await Promise.all([
  server.ssrLoadModule('/src/data/masterData.ts'),
  server.ssrLoadModule('/src/lib/elementParser.ts'),
  server.ssrLoadModule('/src/lib/scoringEngine.ts'),
  server.ssrLoadModule('/src/utils/sov.ts'),
  server.ssrLoadModule('/src/lib/scoreAggregation.ts'),
  server.ssrLoadModule('/src/lib/scoreRevision.ts'),
  server.ssrLoadModule('/src/lib/scoreRepository.ts'),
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
    baseValue: 5.9,
    goeFactor: 0.59,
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
    baseValue: 4.72,
    goeFactor: 0.47,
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
  assert.deepEqual(restored.pcsValues, pcsValues)
})

test('Euler is zero-value, inserted between listed jumps, and not a jump count', () => {
  assert.equal(calculateBaseValue('3F+Eu+3S'), 9.6)
  const threeListed = createScoredElement('3F+3S+2A', 1)
  const withEuler = insertJumpAt(threeListed, 2, { rotations: null, type: 'Eu' })
  assert.equal(withEuler.code, '3F+3S+Eu+2A')
  assert.equal(withEuler.jumps.filter((jump) => jump.type !== 'Eu').length, 3)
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

test('second solo repetition of a triple jump receives 80% BV, not reduced GOE', () => {
  const elements = createValidProgram()
  elements[4] = createScoredElement('3T', 5)
  elements[5] = createScoredElement('3T', 6)
  const entry = { ...seniorEntry, planned_elements: [] }
  const reduced = getRepeatReducedSoloElementIds(entry, elements)
  assert.ok(reduced.has(elements[5].id))
  const score = calculateElementScore({ ...elements[5], goeGrade: 1 }, sovByCode, true)
  assert.equal(score.baseValue, 3.36)
  assert.equal(score.goeValue, 0.42)
  assert.equal(score.score, 3.78)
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
