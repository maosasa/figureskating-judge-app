import { useMemo, useState } from 'react'
import { competitionData, sovByCode } from './data/masterData'
import { useAggregatedStats } from './hooks/useAggregatedStats'
import {
  addJumpToCombination,
  createEulerJump,
  createJumpPart,
  createScoredElement,
  createScoredElements,
  insertJumpAt,
  MAX_JUMP_PARTS,
  removeJumpAt,
  replaceJumpAt,
  setJumpElementKind,
  setJumpElementAsZero,
  toggleSpinVMark,
} from './lib/elementParser'
import {
  calculateElementScore,
  calculateProgramScore,
  getDefaultPcs,
  getRepeatReducedSoloElementIds,
} from './lib/scoringEngine'
import type { CompetitionCategory, CompetitionEntry, Segment } from './types/competition'
import type { JumpType, PcsComponent, PcsValues, ScoredElement } from './types/scoring'

const categoryOptions: { value: CompetitionCategory; label: string }[] = [
  { value: 'JUNIOR_MEN', label: 'Jr 男子' },
  { value: 'JUNIOR_WOMEN', label: 'Jr 女子' },
  { value: 'MEN', label: '男子' },
  { value: 'WOMEN', label: '女子' },
]
const pcsOptions: { key: PcsComponent; label: string }[] = [
  { key: 'co', label: '構成 / CO' },
  { key: 'pr', label: '演技 / PR' },
  { key: 'ss', label: 'スケーティング / SS' },
]
const jumpRotations = [0, 1, 2, 3, 4, 5]
const jumpTypes: Exclude<JumpType, 'Eu'>[] = ['T', 'S', 'Lo', 'F', 'Lz', 'A']
const goeGrades = Array.from({ length: 11 }, (_, index) => index - 5)
const initialEntry = competitionData.entries.find(
  (entry) => entry.category === 'MEN' && entry.segment === 'FS',
) ?? competitionData.entries[0]
const initialElements = createScoredElements(initialEntry)

function getInitialJumpIndex(element: ScoredElement | undefined): number {
  if (!element || element.category !== 'JUMP') return 0
  if (element.jumps.length === 1 && element.jumps[0].rotations === 0) return 0
  return Math.min(element.jumps.length, MAX_JUMP_PARTS - 1)
}

const initialJumpIndex = getInitialJumpIndex(initialElements[0])
const initialJump = initialElements[0]?.jumps[initialJumpIndex]

function formatScore(value: number): string {
  return value.toFixed(2)
}

function formatGoe(value: number): string {
  return value > 0 ? `+${value}` : `${value}`
}

function formatScheduleDate(entry: CompetitionEntry): string {
  const date = new Intl.DateTimeFormat('ja-JP', {
    timeZone: 'Asia/Tokyo',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(entry.scheduled_start_at))
  return `${date} JST`
}

function App() {
  const [view, setView] = useState<'judge' | 'stats'>('judge')
  const [category, setCategory] = useState<CompetitionCategory>(initialEntry.category)
  const [segment, setSegment] = useState<Segment>(initialEntry.segment)
  const [selectedEntry, setSelectedEntry] = useState<CompetitionEntry | null>(initialEntry)
  const [elements, setElements] = useState<ScoredElement[]>(initialElements)
  const [selectedElementId, setSelectedElementId] = useState(
    initialElements[0]?.id ?? '',
  )
  const [selectedJumpIndex, setSelectedJumpIndex] = useState(initialJumpIndex)
  const [editorRotation, setEditorRotation] = useState<number | null>(initialJump?.rotations ?? null)
  const [editorType, setEditorType] = useState<JumpType | null>(initialJump?.type ?? null)
  const [editorError, setEditorError] = useState('')
  const [pcs, setPcs] = useState<PcsValues>(() => getDefaultPcs(initialEntry.division))
  const [deductionExtra, setDeductionExtra] = useState(0)

  const visibleEntries = useMemo(
    () => competitionData.entries
      .filter((entry) => entry.category === category && entry.segment === segment)
      .sort((left, right) => left.starting_order - right.starting_order),
    [category, segment],
  )
  const selectedElement = elements.find((element) => element.id === selectedElementId) ?? null
  const fallCount = elements.filter((element) => element.isFall).length
  const deductions = fallCount + deductionExtra
  const score = useMemo(
    () => selectedEntry
      ? calculateProgramScore(selectedEntry, elements, pcs, deductions, sovByCode)
      : null,
    [selectedEntry, elements, pcs, deductions],
  )
  const repeatReducedElementIds = useMemo(
    () => selectedEntry ? getRepeatReducedSoloElementIds(selectedEntry, elements) : new Set<string>(),
    [selectedEntry, elements],
  )
  const { stats, loading: statsLoading, error: statsError } = useAggregatedStats(selectedEntry?.id)

  function chooseEntry(entry: CompetitionEntry) {
    const plannedElements = createScoredElements(entry)
    setSelectedEntry(entry)
    setElements(plannedElements)
    setSelectedElementId(plannedElements[0]?.id ?? '')
    const jumpIndex = getInitialJumpIndex(plannedElements[0])
    setSelectedJumpIndex(jumpIndex)
    setEditorRotation(plannedElements[0]?.jumps[jumpIndex]?.rotations ?? null)
    setEditorType(plannedElements[0]?.jumps[jumpIndex]?.type ?? null)
    setEditorError('')
    setPcs(getDefaultPcs(entry.division))
    setDeductionExtra(0)
  }

  function changeFilters(nextCategory: CompetitionCategory, nextSegment: Segment) {
    setCategory(nextCategory)
    setSegment(nextSegment)
    const nextEntry = competitionData.entries
      .filter((entry) => entry.category === nextCategory && entry.segment === nextSegment)
      .sort((left, right) => left.starting_order - right.starting_order)[0]
    if (nextEntry) chooseEntry(nextEntry)
  }

  function selectElement(element: ScoredElement) {
    setSelectedElementId(element.id)
    const jumpIndex = getInitialJumpIndex(element)
    setSelectedJumpIndex(jumpIndex)
    setEditorRotation(element.jumps[jumpIndex]?.rotations ?? null)
    setEditorType(element.jumps[jumpIndex]?.type ?? null)
    setEditorError('')
  }

  function selectJumpIndex(index: number) {
    if (
      !selectedElement
      || index < 0
      || index > selectedElement.jumps.length
      || index >= MAX_JUMP_PARTS
    ) return
    setSelectedJumpIndex(index)
    const jump = selectedElement.jumps[index]
    setEditorRotation(jump?.rotations ?? null)
    setEditorType(jump?.type ?? null)
    setEditorError('')
  }

  function updateElement(updated: ScoredElement) {
    setElements((current) => current.map((element) => element.id === updated.id ? updated : element))
  }

  function commitJumpEdit(jump: ReturnType<typeof createEulerJump>) {
    if (!selectedElement || selectedElement.category !== 'JUMP') return
    try {
      const replacingBlank = selectedElement.jumps.length === 1
        && selectedElement.jumps[0].rotations === 0
        && selectedJumpIndex === 0
      const isExistingJump = selectedJumpIndex < selectedElement.jumps.length
      const updated = replacingBlank || isExistingJump
        ? replaceJumpAt(selectedElement, selectedJumpIndex, jump)
        : addJumpToCombination(selectedElement, jump)
      updateElement(updated)
      if (replacingBlank) {
        setSelectedJumpIndex(0)
      } else if (!isExistingJump) {
        if (updated.jumps.length < MAX_JUMP_PARTS) {
          setSelectedJumpIndex(updated.jumps.length)
          setEditorRotation(null)
          setEditorType(null)
        } else {
          const lastIndex = updated.jumps.length - 1
          setSelectedJumpIndex(lastIndex)
          setEditorRotation(updated.jumps[lastIndex].rotations)
          setEditorType(updated.jumps[lastIndex].type)
        }
      }
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'ジャンプを反映できませんでした。')
    }
  }

  function selectRotation(rotation: number) {
    if (!selectedElement || selectedElement.category !== 'JUMP') return
    setEditorError('')
    if (rotation === 0) {
      updateElement(setJumpElementAsZero(selectedElement))
      setSelectedJumpIndex(0)
      setEditorRotation(null)
      setEditorType(null)
      return
    }

    setEditorRotation(rotation)
    if (editorType && editorType !== 'Eu') {
      commitJumpEdit(createJumpPart(rotation, editorType))
    } else {
      setEditorType(null)
    }
  }

  function selectJumpType(type: Exclude<JumpType, 'Eu'>) {
    if (!selectedElement || selectedElement.category !== 'JUMP') return
    setEditorError('')
    setEditorType(type)
    if (editorRotation !== null) {
      commitJumpEdit(createJumpPart(editorRotation, type))
    }
  }

  function selectEuler() {
    if (!selectedElement || selectedElement.category !== 'JUMP') return
    try {
      const currentJump = selectedElement.jumps[selectedJumpIndex]
      const updated = currentJump?.type === 'Eu'
        ? replaceJumpAt(selectedElement, selectedJumpIndex, createEulerJump())
        : insertJumpAt(selectedElement, selectedJumpIndex, createEulerJump())
      updateElement(updated)
      setEditorRotation(null)
      setEditorType('Eu')
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'オイラーを反映できませんでした。')
    }
  }

  function chooseJumpElementKind(kind: 'COMBINATION' | 'SEQUENCE') {
    if (!selectedElement || selectedElement.category !== 'JUMP') return
    try {
      updateElement(setJumpElementKind(selectedElement, kind))
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'ジャンプ要素の種別を変更できませんでした。')
    }
  }

  function resetJumpElement() {
    if (!selectedElement || selectedElement.category !== 'JUMP') return
    try {
      const restored = createScoredElement(selectedElement.plannedCode, selectedElement.order, {
        id: selectedElement.id,
        isSecondHalf: selectedElement.isSecondHalf,
        plannedCode: selectedElement.plannedCode,
      })
      updateElement({
        ...restored,
        goeGrade: selectedElement.goeGrade,
        isNv: selectedElement.isNv,
        isFall: selectedElement.isFall,
      })
      const jumpIndex = getInitialJumpIndex(restored)
      setSelectedJumpIndex(jumpIndex)
      setEditorRotation(restored.jumps[jumpIndex]?.rotations ?? null)
      setEditorType(restored.jumps[jumpIndex]?.type ?? null)
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : '予定構成に戻せませんでした。')
    }
  }

  function deleteLastJump() {
    if (!selectedElement || selectedElement.category !== 'JUMP' || selectedElement.jumps.length === 0) return
    try {
      const lastIndex = selectedElement.jumps.length - 1
      const updated = removeJumpAt(selectedElement, lastIndex)
      updateElement(updated)
      const nextIndex = Math.min(lastIndex, updated.jumps.length)
      setSelectedJumpIndex(nextIndex)
      const nextJump = updated.jumps[nextIndex]
      setEditorRotation(nextJump?.rotations ?? null)
      setEditorType(nextJump?.type ?? null)
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'ジャンプを削除できませんでした。')
    }
  }

  function toggleSelectedSpinV() {
    if (!selectedElement || selectedElement.category !== 'SPIN') return
    updateElement(toggleSpinVMark(selectedElement))
  }

  function selectChoreographicSpin() {
    if (!selectedElement || selectedElement.category !== 'CHOREO') return
    if (selectedEntry?.segment !== 'FS') {
      setEditorError('ChSpはFS専用要素です。')
      return
    }
    try {
      const choreographicSpin = createScoredElement('ChSp1', selectedElement.order, {
        id: selectedElement.id,
        isSecondHalf: selectedElement.isSecondHalf,
        plannedCode: selectedElement.plannedCode,
      })
      updateElement({ ...choreographicSpin, goeGrade: selectedElement.goeGrade })
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'ChSpを反映できませんでした。')
    }
  }

  function updateGoe(elementId: string, goeGrade: number) {
    setElements((current) => current.map((element) =>
      element.id === elementId ? { ...element, goeGrade } : element,
    ))
  }

  function toggleNv(elementId: string) {
    setElements((current) => current.map((element) =>
      element.id === elementId ? { ...element, isNv: !element.isNv } : element,
    ))
  }

  function toggleFall(elementId: string) {
    setElements((current) => current.map((element) =>
      element.id === elementId
        ? { ...element, isFall: !element.isFall, goeGrade: element.isFall ? element.goeGrade : -5 }
        : element,
    ))
  }

  function updatePcs(component: PcsComponent, value: number) {
    setPcs((current) => ({ ...current, [component]: value }))
  }

  const isEditingJump = selectedElement?.category === 'JUMP'
  const canInsertEuler = Boolean(
    isEditingJump
    && selectedEntry?.segment === 'FS'
    && selectedJumpIndex > 0
    && selectedJumpIndex < (selectedElement?.jumps.length ?? 0)
    && !elements.some((element) =>
      element.id !== selectedElement?.id && element.jumps.some((jump) => jump.type === 'Eu'),
    ),
  )

  return (
    <div className="mx-auto min-h-dvh w-full max-w-[402px] overflow-x-clip bg-ice text-ink shadow-2xl">
      <header className="sticky top-0 z-30 max-h-[33dvh] overflow-y-auto border-b border-slate-700 bg-slate-950 pt-[calc(env(safe-area-inset-top)+0.25rem)] text-white shadow-xl">
        <div className="px-3 pb-2">
          <div className="flex items-center justify-between gap-3">
            <a className="flex min-w-0 items-center gap-2.5 text-white no-underline" href="/">
              <span className="grid size-10 shrink-0 place-items-center rounded-2xl rounded-bl-sm bg-violet text-xs font-black">
                GPF
              </span>
              <span className="truncate text-xs font-black tracking-tight sm:text-sm">
                JUDGE <span className="text-violet-300">PLAY</span>
                <span className="mt-1 hidden font-mono text-[8px] font-medium tracking-[0.18em] text-slate-400 sm:block">
                  FINAL 2026 · FAN MOCK
                </span>
              </span>
            </a>
            <nav aria-label="メインメニュー" className="flex shrink-0 rounded-xl bg-slate-800 p-1">
              <button
                aria-pressed={view === 'judge'}
                className={`min-h-10 rounded-lg px-3 py-2 text-[10px] font-extrabold ${
                  view === 'judge' ? 'bg-violet text-white' : 'text-slate-300'
                }`}
                onClick={() => setView('judge')}
                type="button"
              >
                採点
              </button>
              <button
                aria-pressed={view === 'stats'}
                className={`min-h-10 rounded-lg px-3 py-2 text-[10px] font-extrabold ${
                  view === 'stats' ? 'bg-violet text-white' : 'text-slate-300'
                }`}
                onClick={() => setView('stats')}
                type="button"
              >
                統計
              </button>
            </nav>
          </div>

          <div className="mt-1 grid grid-cols-3 gap-1.5">
            <label className="min-w-0">
              <select
                aria-label="カテゴリー"
                className="min-h-9 w-full rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-bold text-white"
                onChange={(event) => changeFilters(event.target.value as CompetitionCategory, segment)}
                value={category}
              >
                {categoryOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <label className="min-w-0">
              <select
                aria-label="セグメント"
                className="min-h-9 w-full rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-bold text-white"
                onChange={(event) => changeFilters(category, event.target.value as Segment)}
                value={segment}
              >
                <option value="SP">ショート (SP)</option>
                <option value="FS">フリー (FS)</option>
              </select>
            </label>
            <label className="min-w-0">
              <select
                aria-label="選手"
                className="min-h-9 w-full truncate rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-bold text-white"
                onChange={(event) => {
                  const entry = visibleEntries.find((candidate) => candidate.id === event.target.value)
                  if (entry) chooseEntry(entry)
                }}
                value={selectedEntry?.id ?? ''}
              >
                {visibleEntries.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    #{entry.starting_order} {entry.skater_name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {view === 'judge' && selectedEntry && score && (
            <>
              <div className="mt-1 grid grid-cols-5 divide-x divide-slate-700 rounded-lg bg-slate-900 px-1 py-1 text-center">
                <ScoreMetric label="TES" value={formatScore(score.tes)} />
                <ScoreMetric label="PCS" value={formatScore(score.pcs)} />
                <ScoreMetric label="DED" value={score.deductions ? `-${formatScore(score.deductions)}` : '0.00'} />
                <ScoreMetric label="TOTAL" value={formatScore(score.total)} highlight />
                <button
                  className="min-h-8 rounded-md bg-violet px-1 text-[8px] font-black text-white"
                  onClick={() => document.getElementById('pcs-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  type="button"
                >
                  PCS・減点へ
                </button>
              </div>
              {score.ruleViolations.length > 0 && (
                <details className="mt-2 rounded-lg border border-amber-400/40 bg-amber-950/60 px-2.5 py-1.5 text-[9px] text-amber-100">
                  <summary className="cursor-pointer font-bold">
                    ルール確認: {score.ruleViolations.length}件
                  </summary>
                  <ul className="mb-1 mt-1 list-disc space-y-0.5 pl-4">
                    {score.ruleViolations.map((violation) => (
                      <li key={violation.code}>{violation.message}</li>
                    ))}
                  </ul>
                </details>
              )}
              {selectedElement && (
                <div className="mt-1 rounded-lg border border-cyan-400/40 bg-slate-800 p-1.5">
                  <div className="flex min-w-0 items-center gap-1">
                    <span className="shrink-0 rounded bg-cyan-400 px-1.5 py-1 font-mono text-[8px] font-black text-slate-950">
                      #{selectedElement.order}
                    </span>
                    <strong className="min-w-0 flex-1 truncate font-mono text-[10px]">{selectedElement.code}</strong>
                    {isEditingJump && (
                      <span className="shrink-0 font-mono text-[8px] text-cyan-200">
                        BV {formatScore(calculateElementScore(selectedElement, sovByCode, repeatReducedElementIds.has(selectedElement.id)).baseValue)}
                      </span>
                    )}
                    {selectedElement.isSecondHalf && (
                      <span className="shrink-0 rounded bg-amber-300 px-1 py-0.5 text-[8px] font-black text-amber-950">x1.1</span>
                    )}
                    {isEditingJump && (
                      <>
                        <button
                          className="min-h-7 shrink-0 rounded-md bg-slate-700 px-1.5 text-[7px] font-bold text-white disabled:opacity-40"
                          disabled={selectedElement.jumps.length === 0}
                          onClick={deleteLastJump}
                          type="button"
                        >
                          1つ削除
                        </button>
                        <button
                          className="min-h-7 shrink-0 rounded-md bg-slate-700 px-1.5 text-[7px] font-bold text-white"
                          onClick={resetJumpElement}
                          type="button"
                        >
                          予定に戻す
                        </button>
                      </>
                    )}
                    {selectedElement.category === 'SPIN' && (
                      <button
                        aria-pressed={selectedElement.vMark}
                        className={`min-h-8 shrink-0 rounded-lg px-3 text-[9px] font-black ${
                          selectedElement.vMark ? 'bg-coral text-white' : 'bg-slate-700 text-slate-200'
                        }`}
                        onClick={toggleSelectedSpinV}
                        type="button"
                      >
                        V {selectedElement.vMark ? 'ON' : 'OFF'}
                      </button>
                    )}
                    {selectedElement.category === 'CHOREO' && selectedEntry.segment === 'FS' && (
                      <button
                        aria-pressed={selectedElement.code === 'ChSp1'}
                        className={`min-h-8 shrink-0 rounded-lg px-3 text-[9px] font-black ${
                          selectedElement.code === 'ChSp1'
                            ? 'bg-indigo-400 text-slate-950'
                            : 'bg-slate-700 text-slate-200'
                        }`}
                        onClick={selectChoreographicSpin}
                        type="button"
                      >
                        ChSp1
                      </button>
                    )}
                  </div>

                  {isEditingJump && (
                    <>
                      <div className="mb-1.5 flex min-w-0 gap-1 overflow-x-auto pb-0.5">
                        {selectedElement.jumps.map((jump, index) => (
                          <button
                            aria-pressed={selectedJumpIndex === index}
                            className={`min-h-8 shrink-0 rounded-md px-2.5 font-mono text-[9px] font-bold ${
                              selectedJumpIndex === index ? 'bg-cyan-400 text-slate-950' : 'bg-slate-700 text-slate-200'
                            }`}
                            key={`${selectedElement.id}-jump-${index}`}
                            onClick={() => selectJumpIndex(index)}
                            type="button"
                          >
                            {jump.type === 'Eu' ? 'Eu' : `${jump.rotations}${jump.type}`}
                          </button>
                        ))}
                      </div>
                      {selectedElement.jumps.filter((jump) => jump.type !== 'Eu').length > 1 && (
                        <div className="mb-1.5 grid grid-cols-2 gap-1">
                          <button
                            aria-pressed={selectedElement.jumpElementKind === 'COMBINATION'}
                            className={`min-h-8 rounded-md px-1 text-[8px] font-bold ${
                              selectedElement.jumpElementKind === 'COMBINATION'
                                ? 'bg-violet-400 text-slate-950'
                                : 'bg-slate-700 text-white'
                            }`}
                            onClick={() => chooseJumpElementKind('COMBINATION')}
                            type="button"
                          >
                            コンビネーション
                          </button>
                          <button
                            aria-pressed={selectedElement.jumpElementKind === 'SEQUENCE'}
                            className={`min-h-8 rounded-md px-1 text-[8px] font-bold ${
                              selectedElement.jumpElementKind === 'SEQUENCE'
                                ? 'bg-indigo-400 text-slate-950'
                                : 'bg-slate-700 text-white'
                            }`}
                            onClick={() => chooseJumpElementKind('SEQUENCE')}
                            type="button"
                          >
                            シークエンス
                          </button>
                        </div>
                      )}
                      <div className="grid grid-cols-6 gap-1">
                        {jumpRotations.map((rotation) => (
                          <button
                            aria-pressed={editorRotation === rotation}
                            className={`min-h-8 rounded-md font-mono text-[10px] font-bold ${
                              editorRotation === rotation
                                ? 'bg-cyan-400 text-slate-950'
                                : 'bg-slate-700 text-white'
                            }`}
                            key={rotation}
                            onClick={() => selectRotation(rotation)}
                            type="button"
                          >
                            {rotation === 0 ? '0 抜' : rotation}
                          </button>
                        ))}
                      </div>
                      <div className="mt-1 grid grid-cols-7 gap-1">
                        {jumpTypes.map((type) => (
                          <button
                            aria-pressed={editorType === type}
                            className={`min-h-8 rounded-md font-mono text-[9px] font-bold ${
                              editorType === type ? 'bg-violet-400 text-slate-950' : 'bg-slate-700 text-white'
                            }`}
                            key={type}
                            onClick={() => selectJumpType(type)}
                            type="button"
                          >
                            {type}
                          </button>
                        ))}
                        <button
                          aria-pressed={editorType === 'Eu'}
                          className={`min-h-8 rounded-md font-mono text-[9px] font-bold ${
                            editorType === 'Eu'
                              ? 'bg-indigo-400 text-slate-950'
                              : canInsertEuler ? 'bg-slate-700 text-white' : 'bg-slate-800 text-slate-500'
                          }`}
                          disabled={!canInsertEuler}
                          onClick={selectEuler}
                          type="button"
                        >
                          Eu
                        </button>
                      </div>
                    </>
                  )}
                  {selectedElement.category === 'SPIN' && (
                    <p className="mb-0 text-[8px] text-slate-300">V表記を切り替えます。</p>
                  )}
                  {editorError && <p className="mb-0 mt-1 text-[9px] font-bold text-rose-300" role="alert">{editorError}</p>}
                </div>
              )}
            </>
          )}
        </div>
      </header>

      <main className="px-3 pb-[calc(5rem+env(safe-area-inset-bottom))] pt-4">
        {view === 'judge' && selectedEntry && score && (
          <div className="grid min-w-0 items-start gap-4">
            <section>
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <p className="mb-1 font-mono text-[9px] tracking-[0.18em] text-violet">YOUR ELEMENTS</p>
                  <h1 className="mb-0 text-lg font-black sm:text-xl">{selectedEntry.skater_name} の予定要素</h1>
                  <p className="mb-0 mt-1 text-[9px] text-muted">
                    {selectedEntry.category} · {selectedEntry.segment} · {formatScheduleDate(selectedEntry)}
                  </p>
                </div>
                <span className="rounded-full bg-violet-100 px-2.5 py-1 text-[9px] font-bold text-violet">
                  {elements.length} ELEMENTS
                </span>
              </div>

              <div className="space-y-2.5">
                {elements.map((element) => {
                  const elementScore = calculateElementScore(
                    element,
                    sovByCode,
                    repeatReducedElementIds.has(element.id),
                  )
                  const isSelected = element.id === selectedElementId
                  return (
                    <article
                      aria-current={isSelected ? 'true' : undefined}
                      className={`rounded-2xl border-2 bg-white p-3 shadow-sm transition ${
                        isSelected ? 'border-violet ring-2 ring-violet/15' : 'border-transparent'
                      }`}
                      key={element.id}
                    >
                      <div className="flex w-full items-center gap-1.5 text-left">
                        <button
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                          onClick={() => selectElement(element)}
                          type="button"
                        >
                          <span className={`grid size-7 shrink-0 place-items-center rounded-lg font-mono text-[10px] font-bold ${
                            isSelected ? 'bg-violet text-white' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {element.order}
                          </span>
                          <span className="min-w-0">
                            <strong className="block truncate font-mono text-sm">{element.code}</strong>
                            {isSelected && <span className="block text-[8px] font-black text-violet">編集中</span>}
                            {!isSelected && element.isFall && <span className="block text-[8px] font-black text-coral">Fall ON</span>}
                          </span>
                        </button>
                        <button
                          aria-pressed={element.isNv}
                          className={`min-h-8 shrink-0 rounded-md px-2 text-[8px] font-black ${
                            element.isNv ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'
                          }`}
                          onClick={() => toggleNv(element.id)}
                          type="button"
                        >
                          NV
                        </button>
                        <button
                          aria-pressed={element.isFall}
                          className={`min-h-8 shrink-0 rounded-md px-2 text-[8px] font-black ${
                            element.isFall ? 'bg-coral text-white' : 'bg-slate-100 text-slate-600'
                          }`}
                          onClick={() => toggleFall(element.id)}
                          type="button"
                          >
                          Fall
                        </button>
                        {element.isSecondHalf && (
                          <span className="shrink-0 rounded-md bg-amber-100 px-1 py-1 text-[7px] font-black text-amber-800">x1.1</span>
                        )}
                        <span className="shrink-0 text-right">
                          <strong className="block font-mono text-sm">
                            {element.isNv ? 'NV 0.00' : formatScore(elementScore.score)}
                          </strong>
                          <span className="block font-mono text-[7px] text-muted">
                            BV {element.isNv ? '0.00' : formatScore(elementScore.baseValue)}
                          </span>
                        </span>
                      </div>
                      <div className="mt-2 grid grid-cols-11 gap-1">
                        {goeGrades.map((grade) => (
                          <button
                            aria-label={`GOE ${formatGoe(grade)}`}
                            aria-pressed={element.goeGrade === grade}
                            className={`min-h-8 rounded-md font-mono text-[8px] font-black transition active:scale-95 ${
                              element.goeGrade === grade
                                ? grade > 0 ? 'bg-emerald-500 text-white shadow-md'
                                  : grade < 0 ? 'bg-coral text-white shadow-md'
                                    : 'bg-violet text-white shadow-md'
                                : grade > 0 ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                  : grade < 0 ? 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                            key={grade}
                            onClick={() => updateGoe(element.id, grade)}
                            type="button"
                          >
                            {formatGoe(grade)}
                          </button>
                        ))}
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>

            <aside className="min-w-0 space-y-4">
              <section id="pcs-section" className="scroll-mt-4 rounded-3xl border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
                <div className="mb-4 flex items-start justify-between gap-2">
                  <div>
                    <p className="mb-1 font-mono text-[9px] tracking-[0.18em] text-violet">PROGRAM COMPONENTS</p>
                    <h2 className="mb-0 text-sm font-black">演技構成点 <span className="font-mono text-[10px] text-muted">×{selectedEntry.pcs_factor}</span></h2>
                  </div>
                  <span className="rounded-full bg-violet-50 px-2 py-1 font-mono text-[8px] font-bold text-violet">
                    {selectedEntry.division === 'JUNIOR' ? 'Jr 初期 7.50' : 'Senior 初期 8.50'}
                  </span>
                </div>
                <div className="space-y-4">
                  {pcsOptions.map((option) => (
                    <div className="rounded-xl bg-slate-50 p-3" key={option.key}>
                      <div className="mb-2 flex items-center justify-between">
                        <label className="text-[10px] font-extrabold text-slate-700" htmlFor={`pcs-${option.key}`}>
                          {option.label}
                        </label>
                        <output className="font-mono text-sm font-black text-violet">
                          {pcs[option.key].toFixed(2)}
                        </output>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          aria-label={`${option.label}を0.25下げる`}
                          className="grid size-8 shrink-0 place-items-center rounded-lg bg-white font-black text-slate-600 shadow-sm"
                          onClick={() => updatePcs(option.key, Math.max(0.25, pcs[option.key] - 0.25))}
                          type="button"
                        >
                          −
                        </button>
                        <input
                          className="w-full accent-violet"
                          id={`pcs-${option.key}`}
                          max="10"
                          min="0.25"
                          onChange={(event) => updatePcs(option.key, Number(event.target.value))}
                          step="0.25"
                          type="range"
                          value={pcs[option.key]}
                        />
                        <button
                          aria-label={`${option.label}を0.25上げる`}
                          className="grid size-8 shrink-0 place-items-center rounded-lg bg-violet font-black text-white shadow-sm"
                          onClick={() => updatePcs(option.key, Math.min(10, pcs[option.key] + 0.25))}
                          type="button"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-3">
                  <p className="mb-1 font-mono text-[9px] tracking-[0.18em] text-coral">ADDITIONAL DEDUCTIONS</p>
                  <h2 className="mb-0 text-sm font-black">追加の減点</h2>
                  <p className="mb-0 mt-1 text-[8px] text-muted">タイムバイオレーション、衣装・小道具違反など</p>
                </div>
                <div className="flex items-center justify-center gap-4">
                  <button
                    aria-label="追加の減点を1.00減らす"
                    className="min-h-11 w-12 rounded-xl bg-slate-100 text-lg font-black text-slate-700"
                    onClick={() => setDeductionExtra((value) => Math.max(0, value - 1))}
                    type="button"
                  >
                    +
                  </button>
                  <output className="min-w-20 text-center font-mono text-xl font-black text-coral">
                    -{deductionExtra.toFixed(2)}
                  </output>
                  <button
                    aria-label="追加の減点を1.00増やす"
                    className="min-h-11 w-12 rounded-xl bg-coral text-lg font-black text-white"
                    onClick={() => setDeductionExtra((value) => Math.min(10, value + 1))}
                    type="button"
                  >
                    −
                  </button>
                </div>
                <p className="mb-0 mt-2 text-center font-mono text-[9px] font-bold text-muted">
                  転倒 {fallCount}回（-{fallCount.toFixed(2)}）＋追加 -{deductionExtra.toFixed(2)}
                </p>
              </section>

              <section className="rounded-3xl bg-gradient-to-br from-violet-700 to-indigo-900 p-4 text-white shadow-lg sm:p-5">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="mb-0 text-sm font-black">マイ・スコア</h2>
                  <span className="font-mono text-[8px] tracking-wider text-violet-200">LIVE SCORE</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <ScoreBreakdown label="TES" value={formatScore(score.tes)} />
                  <ScoreBreakdown label="PCS" value={formatScore(score.pcs)} />
                  <ScoreBreakdown label="減点" value={score.deductions ? `-${formatScore(score.deductions)}` : '0.00'} />
                  <ScoreBreakdown label="TOTAL" value={formatScore(score.total)} emphasis />
                </div>
              </section>
            </aside>
          </div>
        )}

        {view === 'stats' && selectedEntry && (
          <StatsPage
            entry={selectedEntry}
            error={statsError}
            loading={statsLoading}
            stats={stats}
          />
        )}

        <footer className="mt-7 flex flex-col gap-1 border-t border-slate-200 pt-4 text-[9px] text-muted sm:flex-row sm:justify-between">
          <span>{competitionData.entries.length} ENTRIES · {sovByCode.size} SOV ITEMS</span>
          <span>ISUおよび大会公式とは無関係の非公式ファン向けモックです。</span>
        </footer>
      </main>
      <div className="fixed bottom-0 left-1/2 z-40 w-full max-w-[402px] -translate-x-1/2 border-t border-violet-200 bg-ice/95 px-3 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] pt-2 backdrop-blur">
        <button
          className="min-h-12 w-full rounded-xl bg-gradient-to-r from-violet to-indigo-700 px-3 text-sm font-black text-white shadow-xl"
          onClick={() => {
            setView('stats')
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
          type="button"
        >
          採点を確定して結果・統計を見る！
        </button>
      </div>
    </div>
  )
}

function ScoreMetric({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="min-w-0 px-1">
      <span className="block truncate font-mono text-[8px] tracking-wider text-slate-400">{label}</span>
      <strong className={`mt-1 block truncate font-mono text-[11px] font-bold sm:text-sm ${highlight ? 'text-amber-300' : 'text-white'}`}>
        {value}
      </strong>
    </div>
  )
}

function ScoreBreakdown({ label, value, emphasis = false }: { label: string; value: string; emphasis?: boolean }) {
  return (
    <div>
      <span className="block text-[8px] font-bold tracking-wider text-violet-200">{label}</span>
      <strong className={`mt-1 block font-mono ${emphasis ? 'text-xl text-amber-200' : 'text-sm'}`}>{value}</strong>
    </div>
  )
}

function StatsPage({
  entry,
  stats,
  loading,
  error,
}: {
  entry: CompetitionEntry
  stats: ReturnType<typeof useAggregatedStats>['stats']
  loading: boolean
  error: Error | null
}) {
  return (
    <section>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 font-mono text-[9px] tracking-[0.18em] text-violet">03 / AGGREGATED STATS</p>
          <h1 className="mb-1 text-xl font-black sm:text-2xl">みんなの採点統計</h1>
          <p className="mb-0 text-[10px] text-muted">{entry.skater_name} · {entry.category} {entry.segment}</p>
        </div>
        <span className="rounded-full bg-amber-100 px-3 py-1.5 font-mono text-[9px] font-bold text-amber-900">
          MOCK DATA
        </span>
      </div>

      <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[10px] font-bold leading-relaxed text-amber-900">
        集計データは約5分ごとに更新されます。現在は表示確認用のモックデータです。Firestore / BigQueryには接続していません。
      </div>

      {loading && <p className="rounded-2xl bg-white p-5 text-center text-xs text-muted">集計データを読み込んでいます…</p>}
      {error && <p className="rounded-2xl bg-rose-50 p-5 text-xs font-bold text-rose-700" role="alert">{error.message}</p>}
      {!loading && !error && stats && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="サンプル投票数" value={stats.sampleCount.toLocaleString('ja-JP')} suffix="件" color="violet" />
            <StatCard label="平均 TOTAL" value={formatScore(stats.averageTotal)} suffix="pts" color="indigo" />
            <StatCard label="平均 GOE" value={formatGoe(stats.averageGoe)} suffix="grade" color="emerald" />
            <StatCard label="最終集計" value={new Intl.DateTimeFormat('ja-JP', { hour: '2-digit', minute: '2-digit' }).format(new Date(stats.updatedAt))} suffix="JST" color="amber" />
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-2">
            <section className="rounded-3xl border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-4">
                <p className="mb-1 font-mono text-[9px] tracking-[0.16em] text-violet">RANK DISTRIBUTION</p>
                <h2 className="mb-0 text-sm font-black">順位分布（モック）</h2>
              </div>
              <div className="mb-4 grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-slate-50 p-3">
                  <span className="block text-[8px] font-bold text-muted">平均TES</span>
                  <strong className="mt-1 block font-mono text-sm text-violet">{formatScore(stats.averageTes)}</strong>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <span className="block text-[8px] font-bold text-muted">平均PCS</span>
                  <strong className="mt-1 block font-mono text-sm text-violet">{formatScore(stats.averagePcs)}</strong>
                </div>
              </div>
              <div className="space-y-3">
                {stats.rankDistribution.map((bucket) => {
                  const percentage = stats.sampleCount ? bucket.count / stats.sampleCount * 100 : 0
                  return (
                    <div key={bucket.label}>
                      <div className="mb-1 flex justify-between text-[9px] font-bold">
                        <span>{bucket.label}</span>
                        <span className="font-mono text-muted">{bucket.count.toLocaleString('ja-JP')} · {percentage.toFixed(1)}%</span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-gradient-to-r from-violet to-indigo-400" style={{ width: `${percentage}%` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>

            <section className="rounded-3xl border border-violet-100 bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-4">
                <p className="mb-1 font-mono text-[9px] tracking-[0.16em] text-violet">ELEMENT GOE</p>
                <h2 className="mb-0 text-sm font-black">要素別・平均GOE</h2>
              </div>
              <div className="space-y-3">
                {stats.elementStats.map((element) => (
                  <div className="rounded-2xl bg-slate-50 p-3" key={element.order}>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-[10px] font-bold">
                        <span className="mr-1.5 text-violet">#{element.order}</span>{element.plannedCode}
                      </span>
                      <strong className={`font-mono text-xs ${element.averageGoe >= 0 ? 'text-emerald-700' : 'text-coral'}`}>
                        {formatGoe(element.averageGoe)}
                      </strong>
                    </div>
                    <GoeHistogram values={element.goeHistogram} />
                  </div>
                ))}
              </div>
            </section>
          </div>
          <p className="mb-0 mt-4 text-right text-[8px] text-muted">
            モック集計 · 更新時刻 {new Date(stats.updatedAt).toLocaleString('ja-JP')}
          </p>
        </>
      )}
    </section>
  )
}

function StatCard({
  label,
  value,
  suffix,
  color,
}: {
  label: string
  value: string
  suffix: string
  color: 'violet' | 'indigo' | 'emerald' | 'amber'
}) {
  const colors = {
    violet: 'bg-violet-50 text-violet-800',
    indigo: 'bg-indigo-50 text-indigo-800',
    emerald: 'bg-emerald-50 text-emerald-800',
    amber: 'bg-amber-50 text-amber-900',
  }
  return (
    <div className={`rounded-2xl p-3 sm:p-4 ${colors[color]}`}>
      <span className="block text-[8px] font-bold opacity-70">{label}</span>
      <strong className="mt-1 block truncate font-mono text-lg font-black sm:text-xl">{value}</strong>
      <span className="text-[8px] font-bold opacity-70">{suffix}</span>
    </div>
  )
}

function GoeHistogram({ values }: { values: number[] }) {
  const max = Math.max(1, ...values)
  return (
    <div className="grid grid-cols-11 items-end gap-1" aria-label="GOE分布 -5から+5">
      {values.map((value, index) => (
        <div className="flex flex-col items-center gap-1" key={`${index}-${value}`}>
          <div
            className={`w-full rounded-t-sm ${index < 5 ? 'bg-coral/75' : index > 5 ? 'bg-emerald-500/75' : 'bg-violet/70'}`}
            style={{ height: `${Math.max(3, value / max * 34)}px` }}
            title={`GOE ${index - 5}: ${value}`}
          />
          <span className="font-mono text-[7px] text-muted">{index - 5}</span>
        </div>
      ))}
    </div>
  )
}

export default App
