import { useEffect, useState } from 'react'
import {
  calculateSpinLevel,
  calculateStSqLevel,
  createEmptySpinRequirements,
  createEmptyStSqRequirements,
  SPIN_FEATURES,
  STSQ_TURN_TYPES,
} from '../utils/levelCalculator'
import type {
  ElementLevel,
  SpinRequirements,
  StSqRequirements,
} from '../utils/levelCalculator'
import { calculateBaseValue } from '../lib/scoringEngine'
import { getSpinTypeSelection, isSpinVAllowed } from '../lib/elementParser'
import type { ScoredElement, SovEntry } from '../types/scoring'

interface LevelChecklistDrawerProps {
  element: ScoredElement | null
  isOpen: boolean
  sov: ReadonlyMap<string, SovEntry>
  onClose: () => void
  onConfirm: (code: string) => void
}

interface ChecklistState {
  stSq: StSqRequirements
  spin: SpinRequirements
  directLevel: ElementLevel | null
  isChecked: boolean
  sourceCode: string
}

const LEVEL_OPTIONS: ElementLevel[] = ['B', '1', '2', '3', '4']

function isElementLevel(level: string | null): level is ElementLevel {
  return level !== null && LEVEL_OPTIONS.includes(level as ElementLevel)
}

function createChecklistState(element: ScoredElement): ChecklistState {
  return {
    stSq: createEmptyStSqRequirements(),
    spin: createEmptySpinRequirements(element.vMark),
    directLevel: isElementLevel(element.level) ? element.level : null,
    isChecked: false,
    sourceCode: element.code,
  }
}

interface RequirementToggleProps {
  label: string
  description?: string
  checked: boolean
  onChange: () => void
}

function RequirementToggle({
  label,
  description,
  checked,
  onChange,
}: RequirementToggleProps) {
  return (
    <button
      type="button"
      aria-pressed={checked}
      onClick={onChange}
      className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-left shadow-sm transition hover:border-brandCyan focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brandCyan"
    >
      <span className="min-w-0">
        <span className="block text-xs font-extrabold text-slate-800">{label}</span>
        {description && <span className="mt-0.5 block text-[10px] font-bold text-slate-400">{description}</span>}
      </span>
      <span
        aria-hidden="true"
        className={`flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition ${
          checked ? 'bg-brandCyan' : 'bg-slate-200'
        }`}
      >
        <span className={`h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'translate-x-5' : ''}`} />
      </span>
    </button>
  )
}

export function LevelChecklistDrawer({
  element,
  isOpen,
  sov,
  onClose,
  onConfirm,
}: LevelChecklistDrawerProps) {
  const [checklists, setChecklists] = useState<Record<string, ChecklistState>>({})

  useEffect(() => {
    if (!isOpen) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  const isStSq = element?.category === 'STEP'
  const isSpin = element?.category === 'SPIN'
  const spinType = isSpin && element ? getSpinTypeSelection(element) : null
  const spinVAllowed = spinType ? isSpinVAllowed(spinType) : false
  const storedChecklist = element ? checklists[element.id] : undefined
  const checklist = element
    ? storedChecklist?.sourceCode === element.code
      ? storedChecklist
      : createChecklistState(element)
    : null
  const spinRequirements = checklist
    ? { ...checklist.spin, isV: spinVAllowed && checklist.spin.isV }
    : null
  const stSqResult = isStSq && checklist
    ? calculateStSqLevel(checklist.stSq, sov)
    : null
  const spinPrefix = isSpin && element
    ? element.code.replace(/(?:B|[1-4])V?$/, '')
    : null
  const spinResult = spinPrefix && spinRequirements
    ? calculateSpinLevel(spinPrefix, spinRequirements, sov)
    : null
  const calculatedLevel = stSqResult?.level ?? spinResult?.level ?? null
  const level = checklist?.directLevel ?? calculatedLevel
  const code = level === null
    ? null
    : isStSq
      ? `StSq${level}`
      : spinPrefix
        ? `${spinPrefix}${level}${spinRequirements?.isV ? 'V' : ''}`
        : null
  const baseValue = code ? calculateBaseValue(code, false, sov) : null
  const currentLevel = checklist?.directLevel ?? element?.level ?? null
  const formatLevel = (value: string | null) => value === 'B'
    ? 'Base'
    : value ? `Lv.${value}` : '未設定'

  function updateChecklist(next: (current: ChecklistState) => ChecklistState) {
    if (!element) return
    setChecklists((current) => ({
      ...current,
      [element.id]: next(current[element.id] ?? createChecklistState(element)),
    }))
  }

  function updateStSq(next: StSqRequirements) {
    updateChecklist((current) => ({
      ...current,
      stSq: next,
      directLevel: null,
      isChecked: true,
    }))
  }

  function updateSpin(next: SpinRequirements, clearDirectLevel = true) {
    updateChecklist((current) => ({
      ...current,
      spin: next,
      directLevel: clearDirectLevel ? null : current.directLevel,
      isChecked: clearDirectLevel ? true : current.isChecked,
    }))
  }

  useEffect(() => {
    if (!isOpen || (!isSpin && !isStSq) || !element) return
    setChecklists((current) => {
      const state = current[element.id] ?? createChecklistState(element)
      if (state.sourceCode !== element.code) {
        return { ...current, [element.id]: createChecklistState(element) }
      }
      if (!isSpin || state.spin.isV === element.vMark) return current
      return {
        ...current,
        [element.id]: { ...state, spin: { ...state.spin, isV: element.vMark } },
      }
    })
  }, [isOpen, isSpin, isStSq, element?.id, element?.code, element?.vMark])

  if (!isOpen || !element || (!isStSq && !isSpin) || !checklist || !code || baseValue === null) {
    return null
  }

  const activeLevel = checklist.directLevel ?? calculatedLevel

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center">
      <button
        type="button"
        aria-label="レベルチェックを閉じる"
        onClick={onClose}
        className="absolute inset-0 h-full w-full bg-slate-950/55 backdrop-blur-sm"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="level-drawer-title"
        className="level-drawer-enter relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-b-3xl bg-iceBg shadow-2xl"
      >
        <header className="sticky top-0 z-10 shrink-0 bg-slate-900 px-4 pb-3 pt-[env(safe-area-inset-top)] text-white shadow-lg">
          <div className="flex items-center justify-between gap-3 pt-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 rounded-lg bg-brandYellow px-2 py-1 font-display text-[10px] font-black text-slate-900">
                #{element.order}
              </span>
              <span
                id="level-drawer-title"
                aria-live="polite"
                className="truncate rounded-xl bg-brandCyan px-3 py-1 font-display text-lg font-bold text-slate-950"
              >
                {code}
              </span>
              <span className="shrink-0 text-[10px] font-bold text-slate-300">BV</span>
              <strong className="shrink-0 font-display text-sm text-brandYellow">
                {baseValue.toFixed(2)}
              </strong>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="game-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xl font-bold text-white hover:bg-slate-600"
            >
              ×
            </button>
          </div>

          <div className="mt-3 grid grid-cols-5 gap-1.5">
            {LEVEL_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={activeLevel === option}
                onClick={() => updateChecklist((current) => ({ ...current, directLevel: option }))}
                className={`game-btn min-h-10 rounded-xl font-display text-sm font-bold ${
                  activeLevel === option
                    ? 'bg-brandYellow text-slate-900 shadow-btn-yellow'
                    : 'bg-slate-700 text-white hover:bg-slate-600'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">
          {isStSq && stSqResult && (
            <>
              <section className="rounded-2xl border border-sky-100 bg-white p-3 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold text-slate-800">
                      実施数: {stSqResult.performedCount} / 12 個
                    </p>
                    <p className="mt-0.5 text-[10px] font-bold text-slate-500">
                      {checklist.isChecked
                        ? `種類数判定: ${stSqResult.varietyLevel === 0 ? 'Base' : `Lv.${stSqResult.varietyLevel}`}`
                        : `種類数判定: 未判定（現在レベル ${formatLevel(currentLevel)}）`}
                      {' ・ '}目安 5:Lv1 / 7:Lv2 / 9:Lv3 / 11:Lv4
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const turns = createEmptyStSqRequirements().turns
                        for (const { key } of STSQ_TURN_TYPES) {
                          turns[key] = { ccw: true, cw: true }
                        }
                        updateStSq({ ...checklist.stSq, turns })
                      }}
                      className="rounded-lg bg-sky-50 px-2.5 py-1.5 text-[10px] font-extrabold text-brandCyan hover:bg-sky-100"
                    >
                      全選択
                    </button>
                    <button
                      type="button"
                      onClick={() => updateStSq({
                        ...checklist.stSq,
                        turns: createEmptyStSqRequirements().turns,
                      })}
                      className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[10px] font-extrabold text-slate-600 hover:bg-slate-200"
                    >
                      クリア
                    </button>
                  </div>
                </div>
              </section>

              <section aria-label="ディフィカルトターン・ステップの方向別実施">
                <div className="mb-1.5 grid grid-cols-[minmax(0,1.25fr)_1fr_1fr] gap-1.5 px-1 text-center text-[10px] font-extrabold text-slate-500">
                  <span />
                  <span><span aria-hidden="true" className="text-base">↺</span> 順</span>
                  <span><span aria-hidden="true" className="text-base">↻</span> 逆</span>
                </div>
                <div className="space-y-1.5">
                  {STSQ_TURN_TYPES.map(({ key, label }) => (
                    <div
                      key={key}
                      className="grid grid-cols-[minmax(0,1.25fr)_1fr_1fr] items-center gap-1.5"
                    >
                      <span className="text-xs font-extrabold text-slate-700">{label}</span>
                      {(['ccw', 'cw'] as const).map((direction) => {
                        const checked = checklist.stSq.turns[key][direction]
                        return (
                          <button
                            key={direction}
                            type="button"
                            aria-label={`${label}・${direction === 'ccw' ? '順方向' : '逆方向'}`}
                            aria-pressed={checked}
                            onClick={() => updateStSq({
                              ...checklist.stSq,
                              turns: {
                                ...checklist.stSq.turns,
                                [key]: {
                                  ...checklist.stSq.turns[key],
                                  [direction]: !checked,
                                },
                              },
                            })}
                            className={`game-btn min-h-11 rounded-xl border-2 text-sm font-black transition ${
                              checked
                                ? 'border-brandCyan bg-sky-100 text-brandCyan shadow-sm'
                                : 'border-slate-200 bg-white text-slate-400 hover:border-sky-300'
                            }`}
                          >
                            {checked ? '✓' : '＋'}
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>
              </section>

              <section className="space-y-2" aria-label="その他のStSq要件">
                <h3 className="px-1 text-xs font-extrabold text-slate-700">その他の要件</h3>
                <RequirementToggle
                  label="両方向の回転"
                  description="順・逆方向それぞれで1/3以上"
                  checked={checklist.stSq.bothDirections}
                  onChange={() => updateStSq({
                    ...checklist.stSq,
                    bothDirections: !checklist.stSq.bothDirections,
                  })}
                />
                <RequirementToggle
                  label="上半身・体幹の明確な動き"
                  description="プログラムの1/3以上"
                  checked={checklist.stSq.upperBodyMovement}
                  onChange={() => updateStSq({
                    ...checklist.stSq,
                    upperBodyMovement: !checklist.stSq.upperBodyMovement,
                  })}
                />
                <RequirementToggle
                  label="難度ターン・ステップの組み合わせ"
                  description="異なる2種類を左右両足で各1回"
                  checked={checklist.stSq.difficultCombinations}
                  onChange={() => updateStSq({
                    ...checklist.stSq,
                    difficultCombinations: !checklist.stSq.difficultCombinations,
                  })}
                />
              </section>
            </>
          )}

          {isSpin && spinResult && (
            <>
              <section className="rounded-2xl border border-sky-100 bg-white p-3 shadow-sm">
                <p className="text-sm font-extrabold text-slate-800">
                  Feature: {spinResult.featureCount} / {SPIN_FEATURES.length}
                  {' ・ '}{checklist.isChecked
                    ? `チェック判定: ${spinResult.level === 'B' ? 'Base' : `Lv.${spinResult.level}`}`
                    : `チェック判定: 未判定（現在レベル ${formatLevel(currentLevel)}）`}
                </p>
                <p className="mt-0.5 text-[10px] font-bold text-slate-500">
                  1項目ごとに1レベル、4項目以上でLv.4
                </p>
              </section>

              <section className="space-y-1.5" aria-label="スピンレベル要件">
                {SPIN_FEATURES.map(({ key, label }) => (
                  <RequirementToggle
                    key={key}
                    label={label}
                    checked={checklist.spin.features[key]}
                    onChange={() => updateSpin({
                      ...checklist.spin,
                      features: {
                        ...checklist.spin.features,
                        [key]: !checklist.spin.features[key],
                      },
                    })}
                  />
                ))}
              </section>

              {spinVAllowed && (
                <RequirementToggle
                  label="V判定：基本姿勢の回転数不足"
                  description="Vはレベルとは別に基礎点へ反映"
                  checked={checklist.spin.isV}
                  onChange={() => updateSpin({
                    ...checklist.spin,
                    isV: !checklist.spin.isV,
                  }, false)}
                />
              )}
            </>
          )}
        </div>

        <footer className="shrink-0 border-t border-sky-100 bg-white px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => onConfirm(code)}
            className="game-btn w-full rounded-2xl bg-gradient-to-r from-brandCyan to-sky-500 py-3.5 text-sm font-extrabold text-white shadow-btn-cyan"
          >
            {checklist.isChecked ? '判定結果でレベルを上書き' : '選択中のレベルを反映'}
          </button>
        </footer>
      </section>
    </div>
  )
}
