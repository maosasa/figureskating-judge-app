import type { PcsValues, ScoredElement } from '../types/scoring'

export function getScoreRevisionKey(
  elements: ScoredElement[],
  pcsValues: PcsValues,
  deductionExtra: number,
): string {
  const normalizedElements = [...elements]
    .sort((left, right) => left.order - right.order)
    .map((element) => ({
      id: element.id,
      order: element.order,
      category: element.category,
      plannedCode: element.plannedCode,
      code: element.code,
      isSecondHalf: element.isSecondHalf,
      isNv: element.isNv,
      isFall: element.isFall,
      jumpElementKind: element.jumpElementKind,
      isComboBonus: element.isComboBonus,
      goeGrade: element.goeGrade,
      jumps: element.jumps.map((jump) => ({
        rotations: jump.rotations,
        type: jump.type,
        edgeCall: jump.calls?.edge ?? null,
        rotationCall: jump.calls?.rotation ?? null,
      })),
    }))

  return JSON.stringify({
    elements: normalizedElements,
    pcsValues: {
      co: pcsValues.co,
      pr: pcsValues.pr,
      ss: pcsValues.ss,
    },
    deductionExtra,
  })
}
