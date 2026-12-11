import { sovByCode } from '../data/masterData'
import type { JumpPart, SovEntry } from '../types/scoring'

export interface JumpCallValues {
  baseValue: number
  goeFactor: number
}

function roundToTwo(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function getValidEntry(code: string, sov: ReadonlyMap<string, SovEntry>): SovEntry | undefined {
  const entry = sov.get(code)
  return entry?.is_valid ? entry : undefined
}

function getScaledValues(baseValue: number): JumpCallValues {
  const roundedBase = roundToTwo(baseValue)
  return {
    baseValue: roundedBase,
    goeFactor: roundToTwo(roundedBase * 0.1),
  }
}

export function getJumpCallValues(
  jump: JumpPart,
  sov: ReadonlyMap<string, SovEntry> = sovByCode,
): JumpCallValues {
  if (jump.type === 'Eu') return { baseValue: 0, goeFactor: 0 }
  if (jump.rotations === null) {
    throw new Error(`${jump.type}には回転数が必要です。`)
  }
  if (jump.rotations === 0) return { baseValue: 0, goeFactor: 0 }
  if (
    jump.calls?.edge !== undefined
    && jump.type !== 'Lz'
    && jump.type !== 'F'
  ) {
    throw new Error('エッジコールはLzまたはFにのみ指定できます。')
  }

  const code = `${jump.rotations}${jump.type}`
  const regular = getValidEntry(code, sov)
  if (!regular) throw new Error(`SOVマスターに有効な要素がありません: ${code}`)

  const rotationCall = jump.calls?.rotation
  const edgeCall = jump.calls?.edge

  if (rotationCall === 'q') {
    if (edgeCall === 'e') {
      const edge = getValidEntry(`${code}e`, sov)
      return getScaledValues(edge?.base_value ?? regular.base_value * 0.8)
    }
    return {
      baseValue: regular.base_value,
      goeFactor: regular.goe_factor,
    }
  }

  if (rotationCall === '<<') {
    const lowerRotations = jump.rotations - 1
    if (lowerRotations === 0) return { baseValue: 0, goeFactor: 0 }
    const lowerCode = `${lowerRotations}${jump.type}`
    const lowerRegular = getValidEntry(lowerCode, sov)
    if (!lowerRegular) throw new Error(`SOVマスターに有効な要素がありません: ${lowerCode}`)
    if (edgeCall === 'e') {
      const lowerEdge = getValidEntry(`${lowerCode}e`, sov)
      return getScaledValues(lowerEdge?.base_value ?? lowerRegular.base_value * 0.8)
    }
    return getScaledValues(lowerRegular.base_value)
  }

  if (edgeCall === 'e') {
    if (rotationCall === '<') {
      const edgeUnderrotated = getValidEntry(`${code}e<`, sov)
      if (edgeUnderrotated) return getScaledValues(edgeUnderrotated.base_value)

      const underrotated = getValidEntry(`${code}<`, sov)
      const underrotatedBase = underrotated?.base_value ?? regular.base_value * 0.8
      return getScaledValues(underrotatedBase * 0.8)
    }

    const edge = getValidEntry(`${code}e`, sov)
    return getScaledValues(edge?.base_value ?? regular.base_value * 0.8)
  }

  if (rotationCall === '<') {
    const underrotated = getValidEntry(`${code}<`, sov)
    return getScaledValues(underrotated?.base_value ?? regular.base_value * 0.8)
  }

  return {
    baseValue: regular.base_value,
    goeFactor: regular.goe_factor,
  }
}
