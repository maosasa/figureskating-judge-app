import { Fragment, useMemo, useRef, useState } from 'react'
import { LevelChecklistDrawer } from './components/LevelChecklistDrawer'
import { competitionData, sovByCode } from './data/masterData'
import { useAggregatedStats } from './hooks/useAggregatedStats'
import {
  addJumpToCombination,
  completePendingEulerInsertion,
  createEulerJump,
  createJumpPart,
  createScoredElement,
  createScoredElements,
  getSpinTypeSelection,
  isLevelEditableCategory,
  isSpinVAllowed,
  insertJumpAt,
  MAX_JUMP_PARTS,
  removeJumpAt,
  replaceJumpAt,
  setSpinType,
  SPIN_POSTURES,
  setJumpComboBonus,
  setJumpElementAsZero,
  toggleSpinVMark,
} from './lib/elementParser'
import {
  calculateElementScore,
  calculateFallDeduction,
  calculateProgramScore,
  getDefaultPcs,
  getRepeatReducedJumpIndexes,
} from './lib/scoringEngine'
import { ensureAnonymousAuth, isFirebaseConfigured } from './lib/firebase'
import {
  createSavedProgramScore,
  getSavedProgramScore,
  readSavedProgramScoreFromLocal,
  submitScoreWithStats,
  writeSavedProgramScoreToLocal,
  type SavedProgramScore,
} from './lib/scoreRepository'
import { getScoreRevisionKey } from './lib/scoreRevision'
import {
  createResultImageFileName,
  createResultPngBlob,
} from './lib/resultImageExport'
import {
  getNextUnenteredGoeElementId,
  getUnenteredGoeElementIds,
  shouldConfirmIncompleteScore,
} from './lib/scoreInputStatus'
import type { CompetitionCategory, CompetitionEntry, Segment } from './types/competition'
import type {
  JumpEdgeCall,
  JumpRotationCall,
  JumpType,
  PcsComponent,
  PcsValues,
  JumpPart,
  ScoredElement,
} from './types/scoring'

const categoryOptions: { value: CompetitionCategory; label: string }[] = [
  { value: 'MEN', label: 'MEN' },
  { value: 'WOMEN', label: 'WOMEN' },
  { value: 'JUNIOR_MEN', label: 'JR MEN' },
  { value: 'JUNIOR_WOMEN', label: 'JR WOMEN' },
  { value: 'OPEN', label: '体験用' },
]

const pcsOptions: {
  key: PcsComponent
  code: string
  label: string
  subLabel: string
  accentText: string
  plusBg: string
}[] = [
  {
    key: 'co',
    code: 'CO',
    label: '構成',
    subLabel: 'Composition',
    accentText: 'text-brandCyan',
    plusBg: 'bg-sky-100 hover:bg-sky-200 text-brandCyan',
  },
  {
    key: 'pr',
    code: 'PR',
    label: 'プレゼンテーション',
    subLabel: 'Presentation',
    accentText: 'text-brandOrange',
    plusBg: 'bg-orange-100 hover:bg-orange-200 text-brandOrange',
  },
  {
    key: 'ss',
    code: 'SK',
    label: 'スケーティング技術',
    subLabel: 'Skating Skills',
    accentText: 'text-brandMagenta',
    plusBg: 'bg-rose-100 hover:bg-rose-200 text-brandMagenta',
  },
]

const jumpRotations = [0, 1, 2, 3, 4, 5]
const jumpTypes: Exclude<JumpType, 'Eu'>[] = ['T', 'S', 'Lo', 'F', 'Lz', 'A']
const spinStepLevels = ['B', '1', '2', '3', '4']
const goeGrades = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5]

const COUNTRY_FLAGS: Record<string, string> = {
  JPN: '🇯🇵',
  USA: '🇺🇸',
  KOR: '🇰🇷',
  CHN: '🇨🇳',
  FRA: '🇫🇷',
  ITA: '🇮🇹',
  CAN: '🇨🇦',
  GEO: '🇬🇪',
  KAZ: '🇰🇿',
  BEL: '🇧🇪',
  SUI: '🇨🇭',
  NZL: '🇳🇿',
  THA: '🇹🇭',
  EST: '🇪🇪',
}

function getCountryFlag(countryCode: string): string {
  return COUNTRY_FLAGS[countryCode] ?? '⛸️'
}

function formatScore(value: number): string {
  return value.toFixed(2)
}

function formatGoe(value: number): string {
  return value > 0 ? `+${value}` : `${value}`
}

function formatJumpPartCode(jump: JumpPart): string {
  if (jump.type === 'Eu') return 'Eu'
  return `${jump.rotations}${jump.type}${jump.calls?.edge ?? ''}${jump.calls?.rotation ?? ''}`
}

function formatScoredElementCode(
  element: ScoredElement,
  repeatReducedJumpIndexes: ReadonlySet<number> = new Set(),
): string {
  const code = element.category === 'JUMP' && element.code !== '0'
    ? element.jumps.map((jump, index) =>
        `${formatJumpPartCode(jump)}${repeatReducedJumpIndexes.has(index) ? '+REP' : ''}`,
      ).join('+')
    : element.code
  return element.isComboBonus ? `${code}+COMBO` : code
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

function getInitialJumpIndex(element: ScoredElement | undefined): number {
  if (!element || element.category !== 'JUMP') return 0
  return 0
}

function getGoeButtonClass(grade: number, isSelected: boolean): string {
  if (!isSelected) {
    return 'bg-slate-100 hover:bg-slate-200 text-slate-600'
  }
  if (grade === 5) {
    return 'bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-400 text-slate-900 shadow-btn-yellow ring-2 ring-amber-300'
  }
  if (grade >= 1) {
    return 'bg-emerald-500 text-white shadow-sm'
  }
  if (grade === 0) {
    return 'bg-brandCyan text-white shadow-btn-cyan'
  }
  if (grade <= -4) {
    return 'bg-brandMagenta text-white shadow-btn-magenta'
  }
  return 'bg-brandOrange text-white shadow-btn-orange'
}

const initialEntry =
  competitionData.entries.find((entry) => entry.category === 'MEN' && entry.segment === 'FS') ??
  competitionData.entries[0]

const initialElements = createScoredElements(initialEntry)
const initialJumpIndex = getInitialJumpIndex(initialElements[0])
const initialJump = initialElements[0]?.jumps[initialJumpIndex]

type SavedScoreLoadState =
  | { status: 'idle' | 'loading' | 'saved' | 'not-saved' }
  | { status: 'load-error' | 'incompatible'; message: string }

export function App() {
  // 画面遷移: 'lobby' (選手一覧) | 'judge' (採点) | 'result' (結果・統計)
  const [screen, setScreen] = useState<'lobby' | 'judge' | 'result'>('lobby')
  const [activeSection, setActiveSection] = useState<'TES' | 'PCS'>('TES')
  const [isCreatingResultImage, setIsCreatingResultImage] = useState(false)
  const [resultImageError, setResultImageError] = useState<string | null>(null)

  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const resultImageRootRef = useRef<HTMLDivElement | null>(null)
  const resultImageGenerationLockRef = useRef(false)
  const judgeHeaderRef = useRef<HTMLElement | null>(null)
  const tesSectionRef = useRef<HTMLDivElement | null>(null)
  const pcsSectionRef = useRef<HTMLDivElement | null>(null)
  const programmaticSectionScrollRef = useRef<{ section: 'TES' | 'PCS'; targetTop: number } | null>(null)
  const programmaticElementScrollRef = useRef<{ elementId: string; targetTop: number } | null>(null)
  const elementCardRefs = useRef(new Map<string, HTMLDivElement>())

  const [category, setCategory] = useState<CompetitionCategory>(initialEntry.category)
  const [segment, setSegment] = useState<Segment>(initialEntry.segment)
  const [selectedEntry, setSelectedEntry] = useState<CompetitionEntry>(initialEntry)
  const [elements, setElements] = useState<ScoredElement[]>(initialElements)
  const [enteredGoeElementIds, setEnteredGoeElementIds] = useState<Set<string>>(() => new Set())
  const [selectedElementId, setSelectedElementId] = useState<string>(initialElements[0]?.id ?? '')
  const [selectedJumpIndex, setSelectedJumpIndex] = useState<number>(initialJumpIndex)
  const [pendingEulerAfterJumpCount, setPendingEulerAfterJumpCount] = useState<number | null>(null)
  const [editorRotation, setEditorRotation] = useState<number | null>(
    initialJump?.rotations ?? null,
  )
  const [editorType, setEditorType] = useState<JumpType | null>(initialJump?.type ?? null)
  const [editorError, setEditorError] = useState('')
  const [isLevelDrawerOpen, setIsLevelDrawerOpen] = useState(false)
  const [pcs, setPcs] = useState<PcsValues>(() => getDefaultPcs(initialEntry.division))
  const [pcsWasConfirmedOrEdited, setPcsWasConfirmedOrEdited] = useState(false)
  const [deductionExtra, setDeductionExtra] = useState(0)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [savedPrograms, setSavedPrograms] = useState<Record<string, SavedProgramScore>>({})
  const [savedScoreLoadState, setSavedScoreLoadState] = useState<SavedScoreLoadState>({ status: 'idle' })
  const [submissionWarning, setSubmissionWarning] = useState<string | null>(null)
  const submissionLockRef = useRef(false)
  const savedLoadRequestRef = useRef(0)
  const scoreEditRevisionRef = useRef(0)

  const visibleEntries = useMemo(
    () =>
      competitionData.entries
        .filter((entry) => entry.category === category && entry.segment === segment)
        .sort((left, right) => left.starting_order - right.starting_order),
    [category, segment],
  )
  const hasSpEntries = competitionData.entries.some(
    (entry) => entry.category === category && entry.segment === 'SP',
  )
  const hasFsEntries = competitionData.entries.some(
    (entry) => entry.category === category && entry.segment === 'FS',
  )
  const nextSkater = visibleEntries.find(
    (entry) => entry.starting_order > selectedEntry.starting_order,
  )

  const selectedElement =
    elements.find((element) => element.id === selectedElementId) ?? elements[0] ?? null
  const selectedJump = selectedElement?.category === 'JUMP'
    ? selectedElement.jumps[selectedJumpIndex] ?? null
    : null
  const isAddingJump = selectedElement?.category === 'JUMP'
    && selectedJumpIndex === selectedElement.jumps.length
  const canEditJump = selectedElement?.category === 'JUMP'
    && selectedJumpIndex >= 0
    && selectedJumpIndex <= selectedElement.jumps.length
    && selectedJumpIndex < MAX_JUMP_PARTS
  const selectedListedJumpCount = selectedElement?.category === 'JUMP'
    ? selectedElement.jumps.filter((jump) => jump.type !== 'Eu' && jump.rotations !== 0).length
    : 0
  const pendingEulerRequiredJumpCount = pendingEulerAfterJumpCount === null
    ? 0
    : Math.max(1, pendingEulerAfterJumpCount + 1 - selectedListedJumpCount)
  const savedScore = savedPrograms[selectedEntry.id] ?? null
  const inputBaselineScore = savedScoreLoadState.status === 'saved' ? savedScore : null
  const plannedBaselineElements = useMemo(
    () => createScoredElements(selectedEntry),
    [selectedEntry.id],
  )
  const initialPcs = useMemo(
    () => getDefaultPcs(selectedEntry.division),
    [selectedEntry.division],
  )
  const inputBaselineKey = inputBaselineScore
    ? getScoreRevisionKey(
        inputBaselineScore.elements,
        inputBaselineScore.pcsValues,
        inputBaselineScore.deductionExtra,
      )
    : getScoreRevisionKey(plannedBaselineElements, initialPcs, 0)
  const hasInputChanges = pendingEulerAfterJumpCount !== null || getScoreRevisionKey(
    elements,
    pcs,
    deductionExtra,
  ) !== inputBaselineKey
  const isLoadingSavedScore = savedScoreLoadState.status === 'loading'
  const savedLoadError = savedScoreLoadState.status === 'load-error'
    ? savedScoreLoadState.message
    : null
  const savedLoadIncompatible = savedScoreLoadState.status === 'incompatible'
    ? savedScoreLoadState.message
    : null
  const isDirty = pendingEulerAfterJumpCount !== null || !savedScore || savedScore.needsResave === true || getScoreRevisionKey(
    elements,
    pcs,
    deductionExtra,
  ) !== getScoreRevisionKey(
    savedScore.elements,
    savedScore.pcsValues,
    savedScore.deductionExtra,
  )

  const fallCount = elements.filter((element) => element.isFall).length
  const deductions = calculateFallDeduction(selectedEntry.division, fallCount) + deductionExtra

  const score = useMemo(
    () => calculateProgramScore(selectedEntry, elements, pcs, deductions, sovByCode),
    [selectedEntry, elements, pcs, deductions],
  )

  const unenteredGoeElementIds = useMemo(
    () => getUnenteredGoeElementIds(elements, enteredGoeElementIds),
    [elements, enteredGoeElementIds],
  )

  const repeatReducedJumpIndexes = useMemo(
    () => getRepeatReducedJumpIndexes(elements),
    [selectedEntry, elements],
  )

  const {
    stats,
    loading: statsLoading,
    error: statsError,
    refresh: refreshStats,
  } = useAggregatedStats(selectedEntry.id)

  function showToast(msg: string) {
    setToastMessage(msg)
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev))
    }, 2400)
  }

  function applySavedProgramScore(
    saved: SavedProgramScore,
    requestId: number,
  ) {
    if (requestId !== savedLoadRequestRef.current) return
    setSavedPrograms((current) => ({ ...current, [saved.entryId]: saved }))
    if (scoreEditRevisionRef.current !== 0) return

    setElements(saved.elements)
    setEnteredGoeElementIds(new Set(saved.elements.map((element) => element.id)))
    setSelectedElementId(saved.elements[0]?.id ?? '')
    const jumpIndex = getInitialJumpIndex(saved.elements[0])
    setSelectedJumpIndex(jumpIndex)
    setEditorRotation(saved.elements[0]?.jumps[jumpIndex]?.rotations ?? null)
    setEditorType(saved.elements[0]?.jumps[jumpIndex]?.type ?? null)
    setPcs(saved.pcsValues)
    setPcsWasConfirmedOrEdited(true)
    setDeductionExtra(saved.deductionExtra)
  }

  async function restoreSavedProgramScore(
    entry: CompetitionEntry,
    requestId: number,
  ) {
    setSavedScoreLoadState({ status: 'loading' })
    setSubmissionWarning(null)
    try {
      let uid = 'local'
      if (isFirebaseConfigured) {
        uid = (await ensureAnonymousAuth()).uid
      }
      if (requestId !== savedLoadRequestRef.current) return

      const localResult = readSavedProgramScoreFromLocal(uid, entry)

      if (isFirebaseConfigured) {
        const remoteResult = await getSavedProgramScore(entry, uid)
        if (requestId !== savedLoadRequestRef.current) return

        if (remoteResult.status === 'saved') {
          applySavedProgramScore(remoteResult.score, requestId)
          setSavedScoreLoadState({ status: 'saved' })
          try {
            writeSavedProgramScoreToLocal(remoteResult.score)
          } catch (cause) {
            setSubmissionWarning(
              `Firestoreの保存内容は復元しましたが、端末への保存に失敗しました: ${
                cause instanceof Error ? cause.message : String(cause)
              }`,
            )
          }
          return
        }

        if (remoteResult.status === 'incompatible') {
          setSavedPrograms((current) => {
            const next = { ...current }
            delete next[entry.id]
            return next
          })
          setSavedScoreLoadState({
            status: 'incompatible',
            message: 'Firestoreの保存済み採点は現在の予定要素と合わないため復元できません。再確認では直りません。',
          })
          return
        }

        if (remoteResult.status === 'load-error') {
          setSavedScoreLoadState({
            status: 'load-error',
            message: `Firestoreの保存済み採点を読み込めませんでした。再確認してください。(${remoteResult.error.message})`,
          })
          return
        }
      }

      if (localResult.status === 'saved') {
        applySavedProgramScore(localResult.score, requestId)
        setSavedScoreLoadState({ status: 'saved' })
      } else if (localResult.status === 'incompatible') {
        setSavedPrograms((current) => {
          const next = { ...current }
          delete next[entry.id]
          return next
        })
        setSavedScoreLoadState({
          status: 'incompatible',
          message: '端末内の保存済み採点は現在の予定要素と合わないため復元できません。再確認では直りません。',
        })
      } else if (localResult.status === 'load-error') {
        setSavedScoreLoadState({
          status: 'load-error',
          message: `端末内の保存済み採点を読み込めませんでした。再確認してください。(${localResult.error.message})`,
        })
      } else {
        setSavedPrograms((current) => {
          const next = { ...current }
          delete next[entry.id]
          return next
        })
        setSavedScoreLoadState({ status: 'not-saved' })
      }
    } catch (cause) {
      if (requestId === savedLoadRequestRef.current) {
        setSavedScoreLoadState({
          status: 'load-error',
          message: `保存済み採点を読み込めませんでした。再確認してください。(${cause instanceof Error ? cause.message : String(cause)})`,
        })
      }
    }
  }

  function retrySavedScoreLoad() {
    const requestId = ++savedLoadRequestRef.current
    void restoreSavedProgramScore(selectedEntry, requestId)
  }

  function startNewScoreAfterIncompatibleLoad() {
    if (savedScoreLoadState.status !== 'incompatible') return
    savedLoadRequestRef.current += 1
    scoreEditRevisionRef.current = 0
    cancelProgrammaticScroll()
    setPendingEulerAfterJumpCount(null)
    const plannedElements = createScoredElements(selectedEntry)
    setElements(plannedElements)
    setEnteredGoeElementIds(new Set())
    setSelectedElementId(plannedElements[0]?.id ?? '')
    const jumpIndex = getInitialJumpIndex(plannedElements[0])
    setSelectedJumpIndex(jumpIndex)
    setEditorRotation(plannedElements[0]?.jumps[jumpIndex]?.rotations ?? null)
    setEditorType(plannedElements[0]?.jumps[jumpIndex]?.type ?? null)
    setEditorError('')
    setIsLevelDrawerOpen(false)
    setPcs(getDefaultPcs(selectedEntry.division))
    setPcsWasConfirmedOrEdited(false)
    setDeductionExtra(0)
    setSavedPrograms((current) => {
      const next = { ...current }
      delete next[selectedEntry.id]
      return next
    })
    setSavedScoreLoadState({ status: 'not-saved' })
    setSubmissionWarning('新しい採点として進めます。内容を確認し、確定すると既存の採点を上書きします。')
    setSubmitError(null)
  }

  function scrollToSection(section: 'TES' | 'PCS') {
    const target = section === 'TES' ? tesSectionRef.current : pcsSectionRef.current
    const header = judgeHeaderRef.current
    if (!target || !header) return

    programmaticSectionScrollRef.current = null
    programmaticElementScrollRef.current = null
    setActiveSection(section)
    const isDesktop = window.matchMedia('(min-width: 1024px)').matches
    const container = isDesktop ? null : scrollContainerRef.current
    if (!isDesktop && !container) return

    requestAnimationFrame(() => {
      const headerRect = header.getBoundingClientRect()
      const targetRect = target.getBoundingClientRect()
      if (isDesktop) {
        const headerOffset = Math.max(0, headerRect.height)
        const targetTop = Math.max(0, window.scrollY + targetRect.top - headerOffset - 8)
        window.scrollTo({ top: targetTop, behavior: 'smooth' })
        return
      }

      if (!container) return
      const containerRect = container.getBoundingClientRect()
      const headerOverlap = Math.max(0, headerRect.bottom - containerRect.top)
      const targetTop = Math.max(
        0,
        Math.min(
          container.scrollHeight - container.clientHeight,
          container.scrollTop + targetRect.top - containerRect.top - headerOverlap - 8,
        ),
      )
      if (Math.abs(container.scrollTop - targetTop) <= 1) {
        return
      }
      programmaticSectionScrollRef.current = { section, targetTop }
      container.scrollTo({ top: targetTop, behavior: 'smooth' })
    })
  }

  function scrollToTes() {
    scrollToSection('TES')
  }

  function scrollToPcs() {
    scrollToSection('PCS')
  }

  function scrollToElementCard(elementId: string) {
    const card = elementCardRefs.current.get(elementId)
    if (!card) return
    cancelProgrammaticScroll()
    if (window.matchMedia('(min-width: 1024px)').matches) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    const container = scrollContainerRef.current
    if (!container) return
    const containerRect = container.getBoundingClientRect()
    const cardRect = card.getBoundingClientRect()
    const isVisible = cardRect.top >= containerRect.top
      && cardRect.bottom <= containerRect.bottom
    if (isVisible) return

    const targetTop = Math.max(
      0,
      Math.min(
        container.scrollHeight - container.clientHeight,
        container.scrollTop + cardRect.top - containerRect.top - 8,
      ),
    )
    if (Math.abs(container.scrollTop - targetTop) <= 1) return
    programmaticElementScrollRef.current = { elementId, targetTop }
    container.scrollTo({ top: targetTop, behavior: 'smooth' })
  }

  function cancelProgrammaticScroll() {
    programmaticSectionScrollRef.current = null
    programmaticElementScrollRef.current = null
  }

  function handleJudgeScroll() {
    const container = scrollContainerRef.current
    const pcsEl = pcsSectionRef.current
    if (!container || !pcsEl) return
    const programmaticSection = programmaticSectionScrollRef.current
    if (programmaticSection) {
      if (Math.abs(container.scrollTop - programmaticSection.targetTop) <= 2) {
        programmaticSectionScrollRef.current = null
        setActiveSection(programmaticSection.section)
      }
      return
    }
    const programmaticElementScroll = programmaticElementScrollRef.current
    if (programmaticElementScroll) {
      const targetCard = elementCardRefs.current.get(programmaticElementScroll.elementId)
      if (!targetCard) {
        programmaticElementScrollRef.current = null
      } else {
        if (Math.abs(container.scrollTop - programmaticElementScroll.targetTop) <= 2) {
          programmaticElementScrollRef.current = null
        }
      }
      return
    }
    const isAtBottom =
      container.scrollTop + container.clientHeight >= container.scrollHeight - 16
    const threshold = pcsEl.offsetTop - container.offsetTop - 40
    const nextSection = isAtBottom || container.scrollTop >= threshold ? 'PCS' : 'TES'
    if (nextSection !== activeSection) {
      setActiveSection(nextSection)
    }
  }

  function toggleNv() {
    if (!selectedElement) return
    updateElement({
      ...selectedElement,
      isNv: !selectedElement.isNv,
    })
  }
  
  function startJudging(entry: CompetitionEntry) {
    const requestId = ++savedLoadRequestRef.current
    scoreEditRevisionRef.current = 0
    setPendingEulerAfterJumpCount(null)
    const plannedElements = createScoredElements(entry)
    setSelectedEntry(entry)
    setElements(plannedElements)
    setEnteredGoeElementIds(new Set())
    setSelectedElementId(plannedElements[0]?.id ?? '')
    const jumpIndex = getInitialJumpIndex(plannedElements[0])
    setSelectedJumpIndex(jumpIndex)
    setEditorRotation(plannedElements[0]?.jumps[jumpIndex]?.rotations ?? null)
    setEditorType(plannedElements[0]?.jumps[jumpIndex]?.type ?? null)
    setEditorError('')
    setIsLevelDrawerOpen(false)
    setPcs(getDefaultPcs(entry.division))
    setPcsWasConfirmedOrEdited(false)
    setDeductionExtra(0)
    setSubmitError(null)
    setSavedScoreLoadState({ status: 'idle' })
    setSubmissionWarning(null)
    cancelProgrammaticScroll()
    setActiveSection('TES')
    setScreen('judge')
    void restoreSavedProgramScore(entry, requestId)
    requestAnimationFrame(() => {
      scrollContainerRef.current?.scrollTo({ top: 0 })
    })
  }

  function changeJudgeCategory(nextCategory: CompetitionCategory) {
    const nextSegment = competitionData.entries.some(
      (entry) => entry.category === nextCategory && entry.segment === segment,
    )
      ? segment
      : 'FS'
    const nextEntry = competitionData.entries
      .filter((entry) => entry.category === nextCategory && entry.segment === nextSegment)
      .sort((left, right) => left.starting_order - right.starting_order)[0]
    if (!nextEntry) return
    setCategory(nextCategory)
    setSegment(nextSegment)
    startJudging(nextEntry)
  }

  function changeJudgeSegment(nextSegment: Segment) {
    const nextEntry = competitionData.entries
      .filter((entry) => entry.category === category && entry.segment === nextSegment)
      .sort((left, right) => left.starting_order - right.starting_order)[0]
    if (!nextEntry) return
    setSegment(nextSegment)
    startJudging(nextEntry)
  }

  function resetCurrentScore() {
    if (hasInputChanges && !window.confirm('入力内容が破棄されます。よろしいですか？')) return
    startJudging(selectedEntry)
    showToast('予定構成・スコアを初期状態にリセットしました')
  }

  function handleReturnToLobby() {
    if (hasInputChanges && !window.confirm('入力内容が破棄されます。よろしいですか？')) return
    savedLoadRequestRef.current += 1
    setPendingEulerAfterJumpCount(null)
    setIsLevelDrawerOpen(false)
    setScreen('lobby')
  }

  function handleNextSkater() {
    if (nextSkater) {
      startJudging(nextSkater)
    } else {
      handleReturnToLobby()
    }
  }

  function selectElement(element: ScoredElement) {
    setPendingEulerAfterJumpCount(null)
    setSelectedElementId(element.id)
    const jumpIndex = getInitialJumpIndex(element)
    setSelectedJumpIndex(jumpIndex)
    setEditorRotation(element.jumps[jumpIndex]?.rotations ?? null)
    setEditorType(element.jumps[jumpIndex]?.type ?? null)
    setEditorError('')
    setIsLevelDrawerOpen(false)
  }

  function confirmLevelDrawer(code: string) {
    if (!selectedElement || (selectedElement.category !== 'STEP' && selectedElement.category !== 'SPIN')) {
      return
    }

    try {
      const updated = createScoredElement(code, selectedElement.order, {
        id: selectedElement.id,
        isSecondHalf: selectedElement.isSecondHalf,
        plannedCode: selectedElement.plannedCode,
      })
      updateElement({
        ...updated,
        goeGrade: selectedElement.goeGrade,
        isNv: selectedElement.isNv,
        isFall: selectedElement.isFall,
      })
      setIsLevelDrawerOpen(false)
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'レベルを反映できませんでした。')
    }
  }

  function selectJumpIndex(index: number) {
    if (
      !selectedElement ||
      index < 0 ||
      index > selectedElement.jumps.length ||
      index >= MAX_JUMP_PARTS
    ) {
      return
    }
    if (index === selectedElement.jumps.length && selectedElement.isComboBonus) {
      updateElement(setJumpComboBonus(selectedElement, false))
    }
    setSelectedJumpIndex(index)
    const jump = selectedElement.jumps[index]
    setEditorRotation(jump?.rotations ?? null)
    setEditorType(jump?.type ?? null)
    setEditorError('')
  }

  function updateElement(updated: ScoredElement) {
    scoreEditRevisionRef.current += 1
    setElements((current) =>
      current.map((element) => (element.id === updated.id ? updated : element)),
    )
  }

  function commitJumpEdit(jump: ReturnType<typeof createEulerJump>) {
    if (!selectedElement || selectedElement.category !== 'JUMP') return
    try {
      const replacingBlank =
        selectedElement.jumps.length === 1 &&
        selectedElement.jumps[0].rotations === 0 &&
        selectedJumpIndex === 0
      const isExistingJump = selectedJumpIndex < selectedElement.jumps.length
      const listedJumpCount = selectedElement.jumps.filter(
        (part) => part.type !== 'Eu' && part.rotations !== 0,
      ).length
      const addsListedJump = jump.type !== 'Eu' && jump.rotations !== 0
      let updated: ScoredElement
      let completesPendingEuler = false
      if (replacingBlank || isExistingJump) {
        updated = replaceJumpAt(selectedElement, selectedJumpIndex, jump)
      } else if (
        pendingEulerAfterJumpCount !== null
        && listedJumpCount + (addsListedJump ? 1 : 0) > pendingEulerAfterJumpCount
      ) {
        updated = completePendingEulerInsertion(
          selectedElement,
          pendingEulerAfterJumpCount,
          jump,
        )
        completesPendingEuler = true
      } else {
        updated = addJumpToCombination(selectedElement, jump)
      }

      updateElement(updated)
      if (completesPendingEuler) setPendingEulerAfterJumpCount(null)

      if (replacingBlank) {
        setSelectedJumpIndex(0)
        setEditorRotation(jump.rotations)
        setEditorType(jump.type)
      } else if (!isExistingJump) {
        const insertedJumpIndex = completesPendingEuler
          ? Math.min((pendingEulerAfterJumpCount ?? 0) + 1, updated.jumps.length - 1)
          : updated.jumps.length - 1
        setSelectedJumpIndex(insertedJumpIndex)
        setEditorRotation(updated.jumps[insertedJumpIndex].rotations)
        setEditorType(updated.jumps[insertedJumpIndex].type)
      }
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'ジャンプを反映できませんでした。')
    }
  }

  function getCompatibleJumpCalls(
    type: Exclude<JumpType, 'Eu'>,
    calls: ScoredElement['jumps'][number]['calls'],
  ): ScoredElement['jumps'][number]['calls'] {
    const compatible = {
      ...(calls?.rotation ? { rotation: calls.rotation } : {}),
      ...(calls?.edge && (type === 'Lz' || type === 'F') ? { edge: calls.edge } : {}),
    }
    return Object.keys(compatible).length > 0 ? compatible : undefined
  }

  function selectRotation(rotation: number) {
    if (!selectedElement || selectedElement.category !== 'JUMP' || !canEditJump) return
    setEditorError('')
    if (rotation === 0) {
      if (isAddingJump) return
      setPendingEulerAfterJumpCount(null)
      updateElement(setJumpElementAsZero(selectedElement))
      setSelectedJumpIndex(0)
      setEditorRotation(null)
      setEditorType(null)
      return
    }
    setEditorRotation(rotation)
    if (editorType && editorType !== 'Eu') {
      commitJumpEdit(createJumpPart(
        rotation,
        editorType,
        getCompatibleJumpCalls(editorType, selectedElement.jumps[selectedJumpIndex]?.calls),
      ))
    } else {
      setEditorType(null)
    }
  }

  function selectJumpType(type: Exclude<JumpType, 'Eu'>) {
    if (!selectedElement || selectedElement.category !== 'JUMP' || !canEditJump) return
    setEditorError('')
    setEditorType(type)
    if (editorRotation !== null) {
      commitJumpEdit(createJumpPart(
        editorRotation,
        type,
        getCompatibleJumpCalls(type, selectedElement.jumps[selectedJumpIndex]?.calls),
      ))
    }
  }

  function toggleJumpCall(
    action:
      | { group: 'edge'; call: JumpEdgeCall }
      | { group: 'rotation'; call: JumpRotationCall },
  ) {
    if (
      !selectedElement
      || selectedElement.category !== 'JUMP'
      || !selectedJump
      || selectedJump.type === 'Eu'
      || selectedJump.rotations === null
    ) {
      return
    }
    try {
      const currentCalls = selectedJump.calls
      const edge = action.group === 'edge'
        ? currentCalls?.edge === action.call ? undefined : action.call
        : currentCalls?.edge
      const rotation = action.group === 'rotation'
        ? currentCalls?.rotation === action.call ? undefined : action.call
        : currentCalls?.rotation
      const calls = {
        ...(edge ? { edge } : {}),
        ...(rotation ? { rotation } : {}),
      }
      updateElement(replaceJumpAt(
        selectedElement,
        selectedJumpIndex,
        createJumpPart(
          selectedJump.rotations,
          selectedJump.type,
          Object.keys(calls).length > 0 ? calls : undefined,
        ),
      ))
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'コールを反映できませんでした。')
    }
  }

  function selectEuler() {
    if (!selectedElement || selectedElement.category !== 'JUMP') return
    if (pendingEulerAfterJumpCount !== null) {
      setPendingEulerAfterJumpCount(null)
      setEditorError('')
      return
    }

    try {
      const currentJump = selectedElement.jumps[selectedJumpIndex]
      if (currentJump?.type !== 'Eu') {
        const listedJumpCount = selectedElement.jumps.filter(
          (jump) => jump.type !== 'Eu' && jump.rotations !== 0,
        ).length
        if (listedJumpCount < 2) {
          setPendingEulerAfterJumpCount(Math.max(1, listedJumpCount))
          setSelectedJumpIndex(
            listedJumpCount === 0 && selectedElement.jumps[0]?.rotations === 0
              ? 0
              : selectedElement.jumps.length,
          )
          setEditorRotation(null)
          setEditorType(null)
          setEditorError('')
          return
        }
      }

      const eulerIndex = currentJump?.type === 'Eu'
        ? selectedJumpIndex
        : Math.min(Math.max(selectedJumpIndex, 1), selectedElement.jumps.length - 1)
      const updated = currentJump?.type === 'Eu'
        ? replaceJumpAt(selectedElement, eulerIndex, createEulerJump())
        : insertJumpAt(selectedElement, eulerIndex, createEulerJump())
      updateElement(updated)
      setSelectedJumpIndex(eulerIndex)
      setEditorRotation(null)
      setEditorType('Eu')
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'オイラーを反映できませんでした。')
    }
  }

  function resetSelectedElement() {
    if (!selectedElement) return
    try {
      setPendingEulerAfterJumpCount(null)
      const restored = createScoredElement(selectedElement.plannedCode, selectedElement.order, {
        id: selectedElement.id,
        isSecondHalf: selectedElement.isSecondHalf,
        plannedCode: selectedElement.plannedCode,
      })
      updateElement({
        ...restored,
        goeGrade: selectedElement.goeGrade,
        isNv: false,
        isFall: selectedElement.isFall,
      })
      const jumpIndex = getInitialJumpIndex(restored)
      setSelectedJumpIndex(jumpIndex)
      setEditorRotation(restored.jumps[jumpIndex]?.rotations ?? null)
      setEditorType(restored.jumps[jumpIndex]?.type ?? null)
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : '予定要素に戻せませんでした。')
    }
  }

  function deleteLastJump() {
    if (!selectedElement || selectedElement.category !== 'JUMP' || selectedElement.jumps.length === 0)
      return
    try {
      setPendingEulerAfterJumpCount(null)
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

  function changeElementLevel(nextLevel: string) {
    if (!selectedElement || !isLevelEditableCategory(selectedElement.category)) return
    try {
      const basePrefix = selectedElement.code.replace(/[B1-4]V?$/, '')
      const vSuffix = selectedElement.code.endsWith('V') ? 'V' : ''
      const nextCode = `${basePrefix}${nextLevel}${vSuffix}`
      const updated = createScoredElement(nextCode, selectedElement.order, {
        id: selectedElement.id,
        isSecondHalf: selectedElement.isSecondHalf,
        plannedCode: selectedElement.plannedCode,
      })
      updateElement({
        ...updated,
        goeGrade: selectedElement.goeGrade,
        isNv: selectedElement.isNv,
        isFall: selectedElement.isFall,
      })
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'レベルを変更できませんでした。')
    }
  }

  function changeSpinType(next: Partial<ReturnType<typeof getSpinTypeSelection>>) {
    if (!selectedElement || selectedElement.category !== 'SPIN') return
    try {
      updateElement(setSpinType(selectedElement, {
        ...getSpinTypeSelection(selectedElement),
        ...next,
      }, sovByCode))
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'スピン種類を変更できませんでした。')
    }
  }

  function toggleSecondHalf() {
    if (!selectedElement || selectedElement.category !== 'JUMP') return
    updateElement({
      ...selectedElement,
      isSecondHalf: !selectedElement.isSecondHalf,
    })
  }

  function toggleComboBonus() {
    if (!selectedElement || selectedElement.category !== 'JUMP') return
    try {
      updateElement(setJumpComboBonus(selectedElement))
      setEditorError('')
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : '+COMBOを反映できませんでした。')
    }
  }

  function updateGoe(elementId: string, goeGrade: number) {
    scoreEditRevisionRef.current += 1
    const wasAlreadyEntered = enteredGoeElementIds.has(elementId)
    setElements((current) =>
      current.map((element) => (element.id === elementId ? { ...element, goeGrade } : element)),
    )
    const nextEnteredIds = new Set(enteredGoeElementIds)
    nextEnteredIds.add(elementId)
    setEnteredGoeElementIds(nextEnteredIds)
    if (wasAlreadyEntered) return

    const nextElementId = getNextUnenteredGoeElementId(elements, nextEnteredIds, elementId)
    if (nextElementId) {
      const nextElement = elements.find((element) => element.id === nextElementId)
      if (nextElement) {
        selectElement(nextElement)
        requestAnimationFrame(() => scrollToElementCard(nextElementId))
        return
      }
    }
    scrollToPcs()
  }

  function toggleFall(elementId: string) {
    scoreEditRevisionRef.current += 1
    setElements((current) =>
      current.map((element) =>
        element.id === elementId
          ? {
              ...element,
              isFall: !element.isFall,
              goeGrade: element.isFall ? element.goeGrade : -5,
            }
          : element,
      ),
    )
  }

  function adjustPcs(component: PcsComponent, delta: number) {
    scoreEditRevisionRef.current += 1
    setPcsWasConfirmedOrEdited(true)
    setPcs((current) => {
      const next = Math.min(10, Math.max(0.25, +(current[component] + delta).toFixed(2)))
      return { ...current, [component]: next }
    })
  }

  function setPcsValue(component: PcsComponent, value: number) {
    scoreEditRevisionRef.current += 1
    setPcsWasConfirmedOrEdited(true)
    setPcs((current) => ({ ...current, [component]: value }))
  }

  function setExtraDeduction(value: number) {
    scoreEditRevisionRef.current += 1
    setDeductionExtra(value)
  }

  function downloadResultImage(blob: Blob, fileName: string) {
    const objectUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = fileName
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }

  async function handleShareResultImage() {
    if (resultImageGenerationLockRef.current) return
    const root = resultImageRootRef.current
    if (!root) {
      setResultImageError('画像にする結果を読み取れませんでした。')
      return
    }

    resultImageGenerationLockRef.current = true
    setIsCreatingResultImage(true)
    setResultImageError(null)
    try {
      const blob = await createResultPngBlob(root)
      const fileName = createResultImageFileName(selectedEntry.id, selectedEntry.segment)
      const file = typeof File === 'undefined'
        ? null
        : new File([blob], fileName, { type: 'image/png' })
      let canShareFile = false
      if (file && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
        try {
          canShareFile = navigator.canShare({ files: [file] })
        } catch {
          canShareFile = false
        }
      }

      if (file && canShareFile && typeof navigator.share === 'function') {
        try {
          await navigator.share({ files: [file], title: `${selectedEntry.skater_name}の採点結果` })
          return
        } catch (cause) {
          if (cause instanceof Error && cause.name === 'AbortError') return
          downloadResultImage(blob, fileName)
          showToast('共有を開けなかったため画像をダウンロードしました')
          return
        }
      }

      downloadResultImage(blob, fileName)
    } catch {
      setResultImageError('画像を作成できませんでした。もう一度お試しください。')
    } finally {
      resultImageGenerationLockRef.current = false
      setIsCreatingResultImage(false)
    }
  }

  async function handleSubmitScore() {
    if (
      isLoadingSavedScore
      || savedLoadError
      || savedLoadIncompatible
      || pendingEulerAfterJumpCount !== null
    ) {
      return
    }
    if (savedScore && !isDirty) {
      refreshStats()
      setScreen('result')
      return
    }
    if (shouldConfirmIncompleteScore(elements, enteredGoeElementIds, pcsWasConfirmedOrEdited)) {
      const incompleteMessages = []
      if (unenteredGoeElementIds.length > 0) {
        incompleteMessages.push('GOEが未入力の要素があります')
      }
      if (!pcsWasConfirmedOrEdited) {
        incompleteMessages.push('PCSが初期値のままです')
      }
      if (!window.confirm(`${incompleteMessages.join('。')}。このまま確定しますか？`)) return
    }
    if (submissionLockRef.current) return
    submissionLockRef.current = true
    setIsSubmitting(true)
    setSubmitError(null)
    setSubmissionWarning(null)

    try {
      const uid = isFirebaseConfigured
        ? (await ensureAnonymousAuth()).uid
        : 'local'
      const input = {
        uid,
        entry: selectedEntry,
        score,
        elements,
        pcsValues: pcs,
        deductionExtra,
      }
      const saved = isFirebaseConfigured
        ? await submitScoreWithStats(input)
        : createSavedProgramScore(input)

      setSavedPrograms((current) => ({ ...current, [selectedEntry.id]: saved }))
      if (isFirebaseConfigured) {
        try {
          writeSavedProgramScoreToLocal(saved)
        } catch (cause) {
          setSubmissionWarning(
            `Firestoreへの保存は完了しましたが、端末への保存に失敗しました: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
          )
        }
        refreshStats()
      } else {
        writeSavedProgramScoreToLocal(saved)
      }
      setScreen('result')
    } catch (cause) {
      setSubmitError(
        cause instanceof Error
          ? `採点を保存できませんでした: ${cause.message}`
          : `採点を保存できませんでした: ${String(cause)}`,
      )
    } finally {
      submissionLockRef.current = false
      setIsSubmitting(false)
    }
  }

  const selectedElementScore = selectedElement
    ? calculateElementScore(
        selectedElement,
        sovByCode,
        repeatReducedJumpIndexes.get(selectedElement.id),
      )
    : null
  const selectedSpinType = selectedElement?.category === 'SPIN'
    ? getSpinTypeSelection(selectedElement)
    : null
  const selectedSpinVAllowed = selectedSpinType ? isSpinVAllowed(selectedSpinType) : false

  return (
    <div
      id="app-shell"
      className="mx-auto w-full max-w-none min-h-dvh h-[100dvh] md:max-w-2xl md:px-6 lg:max-w-6xl lg:h-auto lg:min-h-dvh bg-iceBg sm:rounded-[36px] sm:border-[6px] sm:border-slate-800 shadow-2xl flex flex-col overflow-hidden lg:overflow-visible relative"
    >
      {/* =====================================================================
          SCREEN 1: 大会・選手選択画面（ロビー）
      ====================================================================== */}
      {screen === 'lobby' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <header className="bg-gradient-to-r from-brandCyan to-sky-500 text-white px-5 pt-5 pb-4 rounded-b-[28px] shadow-md shrink-0 relative overflow-hidden">
            <div className="absolute -right-4 -top-4 w-24 h-24 bg-white/10 rounded-full" />
            <div className="flex items-center justify-between">
              <div>
                <span className="inline-block bg-brandYellow text-slate-900 text-[10px] font-extrabold px-2.5 py-0.5 rounded-full tracking-wider uppercase mb-1 shadow-sm">
                  FAN JUDGE SIMULATOR
                </span>
                <h1 className="font-display text-2xl font-bold tracking-tight flex items-center gap-2">
                  <i className="fa-solid fa-person-skating text-brandYellow" />
                  SKATE JUDGE!
                </h1>
              </div>
              <div className="text-right">
                <div className="text-[11px] font-bold bg-white/20 px-2.5 py-1 rounded-xl backdrop-blur-sm">
                  GPファイナル 2026
                </div>
              </div>
            </div>
          </header>

          {/* カテゴリ＆セグメント選択バー */}
          <div className="px-4 pt-3 pb-2 shrink-0 space-y-2">
            <div className="grid grid-cols-5 gap-1.5 bg-white p-1.5 rounded-2xl shadow-sm border border-sky-100">
              {categoryOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-label={opt.value === 'OPEN' ? 'OPEN（架空の体験用カテゴリー）' : opt.label}
                  onClick={() => {
                    setCategory(opt.value)
                    if (!competitionData.entries.some(
                      (entry) => entry.category === opt.value && entry.segment === segment,
                    )) {
                      setSegment('FS')
                    }
                  }}
                  className={`py-1.5 rounded-xl text-[10px] font-extrabold transition ${
                    category === opt.value
                      ? 'bg-brandCyan text-white shadow-sm'
                      : 'text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex bg-white p-1 rounded-xl shadow-sm border border-sky-100 flex-1">
                <button
                  type="button"
                  onClick={() => setSegment('SP')}
                  disabled={!hasSpEntries}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-extrabold transition ${
                    segment === 'SP'
                      ? 'bg-brandOrange text-white shadow-sm'
                      : 'text-slate-500 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40'
                  }`}
                >
                  SHORT (SP)
                </button>
                <button
                  type="button"
                  onClick={() => setSegment('FS')}
                  disabled={!hasFsEntries}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-extrabold transition ${
                    segment === 'FS'
                      ? 'bg-brandOrange text-white shadow-sm'
                      : 'text-slate-500 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40'
                  }`}
                >
                  FREE (FS)
                </button>
              </div>
              <div className="text-[11px] font-bold text-slate-500 bg-white px-3 py-2 rounded-xl border border-sky-100">
                <i className="fa-solid fa-users text-brandCyan mr-1" />
                {visibleEntries.length}名
              </div>
            </div>
          </div>

          {/* 滑走順リスト */}<div className="flex-1 overflow-y-auto phone-scroll px-4 pb-6 space-y-3">
            {visibleEntries.map((entry) => {
              const plannedPreview =
                entry.planned_elements
                  .slice(0, 4)
                  .map((el) => el.default_code)
                  .join(' / ') + ' ...'

              return (
                <div
                  key={entry.id}
                  onClick={() => startJudging(entry)}
                  className="game-btn cursor-pointer bg-white rounded-3xl p-4 shadow-game border-2 border-sky-100 hover:border-brandCyan transition flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-brandCyan to-sky-500 text-white font-display font-bold text-lg flex items-center justify-center shrink-0 shadow-sm">
                      #{entry.starting_order}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-base">{getCountryFlag(entry.country)}</span>
                        <h3 className="font-extrabold text-sm text-slate-800 truncate">
                          {entry.skater_name}
                        </h3>
                      </div>
                      <p className="text-[11px] font-bold text-slate-400 truncate mt-0.5">
                        {entry.category === 'OPEN' ? '架空の体験データ' : formatScheduleDate(entry)}
                        {' ・ '}{plannedPreview}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 bg-brandYellow text-slate-900 font-extrabold text-xs px-3 py-2 rounded-2xl shadow-btn-yellow shrink-0">
                    採点 <i className="fa-solid fa-play text-[10px]" />
                  </span>
                </div>
              )
            })}
          </div>

          <footer className="bg-white/90 border-t border-sky-100 px-4 py-2 text-[10px] text-slate-500 text-center shrink-0">
            ※本アプリはISU及び大会公式とは無関係の非公式ファン体験アプリです。
          </footer>
        </div>
      )}

      {/* =====================================================================
          SCREEN 2: メイン採点画面（上部固定要素変更パッド ＋ 下部GOE採点リスト）
      ====================================================================== */}
      {screen === 'judge' && (
        <div className="flex-1 flex flex-col overflow-hidden lg:grid lg:grid-cols-12 lg:grid-rows-[auto_auto_auto] lg:content-start lg:gap-6 lg:overflow-visible lg:px-8 lg:py-6">
          {/* 上部固定ダークヘッダー */}
          <header ref={judgeHeaderRef} className="bg-slate-900 text-white px-3 pt-2.5 pb-2.5 rounded-b-[24px] shadow-xl shrink-0 z-20 space-y-2 lg:col-start-1 lg:col-span-5 lg:row-start-1 lg:sticky lg:top-4 lg:self-start lg:rounded-3xl lg:p-5 lg:shadow-game-lg">
            {/* 1段目：戻る・選手名・リアルタイム合計スコア */}
            <div className="flex items-center justify-between gap-1.5">
              <button
                type="button"
                onClick={handleReturnToLobby}
                className="text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-sky-300 px-2.5 py-1.5 rounded-xl flex items-center gap-1 shrink-0"
              >
                <i className="fa-solid fa-chevron-left" /> 一覧
              </button>

              <div className="min-w-0 flex-1 text-center">
                <div className="flex min-w-0 items-center justify-center gap-1 font-extrabold text-xs">
                  <span>{getCountryFlag(selectedEntry.country)}</span>{' '}
                  <span className="min-w-0 truncate">{selectedEntry.skater_name}</span>
                  <span className="shrink-0 text-[8px] bg-slate-700 text-sky-100 px-1 py-0.5 rounded-full">
                    {selectedEntry.category === 'JUNIOR_MEN'
                      ? 'JR MEN'
                      : selectedEntry.category === 'JUNIOR_WOMEN'
                        ? 'JR WOMEN'
                        : selectedEntry.category === 'OPEN'
                          ? 'OPEN'
                          : selectedEntry.category}
                  </span>
                  <span className="shrink-0 text-[9px] bg-brandOrange text-white px-1.5 py-0.5 rounded-full">
                    {selectedEntry.segment}
                  </span>
                  {savedScore && (
                    <span className="shrink-0 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[8px] font-black text-white">
                      採点済
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-center gap-1 text-[9px] font-bold text-slate-300 mt-0.5 sm:gap-2 sm:text-[10px]">
                  <span>
                    TES{' '}
                    <strong className="text-brandCyan font-display text-[11px] sm:text-xs">
                      {formatScore(score.tes)}
                    </strong>
                  </span>
                  <span className="text-slate-500">/</span>
                  <span>
                    PCS{' '}
                    <strong className="text-brandYellow font-display text-[11px] sm:text-xs">
                      {formatScore(score.pcs)}
                    </strong>
                  </span>
                  <span className="text-slate-500">/</span>
                  <span>
                    DED{' '}
                    <strong className="text-rose-300 font-display text-[11px] sm:text-xs">
                      -{formatScore(score.deductions)}
                    </strong>
                  </span>
                  <span className="text-white bg-brandMagenta px-1.5 py-0.5 rounded">
                    TOT <strong className="font-display text-[11px] sm:text-xs">{formatScore(score.total)}</strong>
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={resetCurrentScore}
                title="全リセット"
                className="text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 px-2.5 py-1.5 rounded-xl shrink-0"
              >
                <i className="fa-solid fa-rotate-right" />
              </button>
            </div>

            {isLoadingSavedScore && (
              <p className="rounded-xl bg-slate-800 px-3 py-1.5 text-center text-[10px] font-bold text-sky-200">
                保存済みの採点内容を確認中…
              </p>
            )}
            {savedLoadError && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-rose-950 px-3 py-2 text-[10px] font-bold text-rose-200" role="alert">
                <span className="min-w-0">{savedLoadError}</span>
                <button
                  type="button"
                  onClick={retrySavedScoreLoad}
                  className="shrink-0 rounded-lg bg-rose-800 px-2 py-1 text-white"
                >
                  再確認
                </button>
              </div>
            )}
            {savedLoadIncompatible && (
              <div className="space-y-2 rounded-xl bg-amber-950 px-3 py-2 text-[10px] font-bold text-amber-100" role="alert">
                <p>{savedLoadIncompatible} 新たに採点して上書きする場合は、下の操作を選んでください。</p>
                <button
                  type="button"
                  onClick={startNewScoreAfterIncompatibleLoad}
                  className="rounded-lg bg-amber-400 px-3 py-2 font-extrabold text-slate-950"
                >
                  新たに採点して上書き
                </button>
              </div>
            )}
            {submissionWarning && (
              <p className="rounded-xl bg-amber-950 px-3 py-1.5 text-[10px] font-bold text-amber-200" role="status">
                {submissionWarning}
              </p>
            )}

            <div className="hidden lg:grid lg:grid-cols-2 lg:gap-2">
              <div className="col-span-2 rounded-xl bg-slate-800 px-3 py-2">
                <div className="text-[9px] font-bold text-slate-400">大会</div>
                <div className="text-xs font-extrabold text-white">GPファイナル 2026</div>
              </div>
              <label className="space-y-1 text-[9px] font-bold text-slate-400">
                カテゴリ
                <select
                  value={category}
                  onChange={(event) => changeJudgeCategory(event.target.value as CompetitionCategory)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 px-2 py-2 text-xs font-extrabold text-white"
                >
                  {categoryOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-[9px] font-bold text-slate-400">
                セグメント
                <select
                  value={segment}
                  onChange={(event) => changeJudgeSegment(event.target.value as Segment)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 px-2 py-2 text-xs font-extrabold text-white"
                >
                  <option value="SP">SHORT (SP)</option>
                  <option value="FS">FREE (FS)</option>
                </select>
              </label>
              <label className="col-span-2 space-y-1 text-[9px] font-bold text-slate-400">
                選手
                <select
                  value={selectedEntry.id}
                  onChange={(event) => {
                    const entry = visibleEntries.find((item) => item.id === event.target.value)
                    if (entry) startJudging(entry)
                  }}
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 px-2 py-2 text-xs font-extrabold text-white"
                >
                  {visibleEntries.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.starting_order}. {entry.skater_name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* 2段目：TES / PCS クイックスクロールナビ */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={scrollToTes}
                className={`py-1.5 rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1.5 ${
                  activeSection === 'TES'
                    ? 'bg-brandCyan text-white shadow-btn-cyan'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <i className="fa-solid fa-bolt" /> 技術要素 (TES)
              </button>
              <button
                type="button"
                onClick={scrollToPcs}
                className={`py-1.5 rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-1.5 ${
                  activeSection === 'PCS'
                    ? 'bg-brandYellow text-slate-900 shadow-btn-yellow'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <i className="fa-solid fa-sliders" /> PCS・減点へ移動 ↓
              </button>
            </div>

            {/* 3段目：【常設・要素変更コマンドパッド】（TESエリア表示中のみ展開） */}
            {activeSection === 'TES' && selectedElement && selectedElementScore && (
              <div className="bg-slate-800/95 rounded-2xl p-2.5 border-2 border-brandCyan/60 space-y-2 lg:mt-4 lg:p-4">
                {/* 1行目：選択中要素のステータス表示のみ */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="bg-brandYellow text-slate-900 font-display font-black text-xs px-2 py-0.5 rounded-lg shrink-0">
                      #{selectedElement.order}
                    </span>

                    {selectedElement.category === 'JUMP' ? (
                      <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
                        {selectedElement.jumps.map((jump, index) => (
                          <Fragment key={`${selectedElement.id}-slot-${index}`}>
                            {index > 0 && <span className="text-slate-400 text-xs font-bold">+</span>}
                            <button
                              type="button"
                              onClick={() => selectJumpIndex(index)}
                              className={`font-display font-bold text-sm px-2 py-0.5 rounded-md ${
                                selectedJumpIndex === index
                                  ? 'bg-brandCyan text-slate-950'
                                  : 'bg-slate-700 text-white'
                              }`}
                            >
                              {formatJumpPartCode(jump)}
                            </button>
                            {pendingEulerAfterJumpCount !== null
                              && index === selectedElement.jumps.length - 1 && (
                                <button
                                  type="button"
                                  aria-label="仮置きしたEuを取り消す"
                                  onClick={selectEuler}
                                  className="shrink-0 rounded-md bg-brandMagenta px-2 py-0.5 text-[10px] font-bold text-white"
                                >
                                  Eu（仮）
                                </button>
                              )}
                          </Fragment>
                        ))}
                        {pendingEulerAfterJumpCount !== null
                          && selectedElement.jumps.length === 0 && (
                            <button
                              type="button"
                              aria-label="仮置きしたEuを取り消す"
                              onClick={selectEuler}
                              className="shrink-0 rounded-md bg-brandMagenta px-2 py-0.5 text-[10px] font-bold text-white"
                            >
                              Eu（仮）
                            </button>
                          )}
                        {selectedElement.jumps.length < MAX_JUMP_PARTS &&
                          selectedElement.jumps[0]?.rotations !== 0 && (
                            <button
                              type="button"
                              onClick={() => selectJumpIndex(selectedElement.jumps.length)}
                              className={`font-display font-bold text-sm px-2 py-0.5 rounded-md ${
                                selectedJumpIndex === selectedElement.jumps.length
                                  ? 'bg-brandCyan text-slate-950'
                                  : 'bg-slate-700 text-white'
                              }`}
                            >
                              +追加
                            </button>
                          )}
                        {selectedElement.jumps.filter(
                          (jump) => jump.type !== 'Eu' && jump.rotations !== 0,
                        ).length === 1 && (
                          <button
                            type="button"
                            aria-pressed={selectedElement.isComboBonus}
                            onClick={toggleComboBonus}
                            className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-extrabold ${
                              selectedElement.isComboBonus
                                ? 'border-amber-300 bg-brandYellow text-slate-950'
                                : 'border-slate-600 bg-slate-700 text-slate-300'
                            }`}
                            title="基礎点を20%減らす"
                          >
                            +COMBO
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="font-display font-bold text-base text-white truncate">
                        {selectedElement.code}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {selectedElement.isNv && selectedElement.category !== 'CHOREO' && (
                      <span className="text-[10px] font-black bg-brandMagenta text-white px-1.5 py-0.5 rounded">
                        NV
                      </span>
                    )}
                    <span className="text-[11px] font-bold text-brandCyan bg-slate-900 px-2 py-0.5 rounded-md">
                      BV {formatScore(selectedElementScore.baseValue)}
                    </span>
                  </div>
                </div>

                {/* パターンA：ジャンプ要素用コマンドボタン */}
                {selectedElement.category === 'JUMP' && (
                  <div className="space-y-1.5">
                    {/* 1行目：回転数 0〜5 ＋ 削除 / 予定に戻す */}
                    <div className="flex items-center gap-1">
                      <div className="grid grid-cols-6 gap-1 flex-1">
                        {jumpRotations.map((rot) => {
                          const isActive = editorRotation === rot && !isAddingJump
                          return (
                            <button
                              key={rot}
                              type="button"
                              disabled={!canEditJump || (rot === 0 && isAddingJump)}
                              onClick={() => selectRotation(rot)}
                              className={`game-btn min-w-0 py-2 sm:py-2.5 lg:py-2 rounded-lg font-display font-bold text-xs disabled:cursor-not-allowed disabled:opacity-40 ${isActive
                                ? 'bg-brandYellow text-slate-900 shadow-btn-yellow'
                                : 'bg-slate-700 hover:bg-slate-600 text-white'
                              }`}
                            >
                              {rot === 0 ? '0' : `${rot}`}
                            </button>
                          )
                        })}
                      </div>

                      <div className="grid shrink-0 grid-cols-[40px_auto] items-stretch gap-1 pl-1 border-l border-slate-700">
                        <button
                          type="button"
                          onClick={deleteLastJump}
                          className="game-btn min-w-0 text-[11px] font-extrabold px-2 py-1.5 rounded-lg bg-brandOrange text-white shadow-btn-orange flex items-center justify-center"
                          title="末尾のジャンプを1つ削除"
                        >
                          <i className="fa-solid fa-delete-left" />
                        </button>
                        <button
                          type="button"
                          onClick={resetSelectedElement}
                          className="game-btn min-w-[68px] text-[10px] font-extrabold px-1 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-sky-300 border border-slate-600"
                          title="予定要素に戻す"
                        >
                          予定に戻す
                        </button>
                      </div>
                    </div>

                    {/* 3行目：ジャンプ種類（T, S, Lo, F, Lz, A, Eu） */}
                    <div className="grid grid-cols-7 gap-1">
                      {jumpTypes.map((type) => {
                        const isActive = editorType === type
                        return (
                          <button
                            key={type}
                            type="button"
                            disabled={!canEditJump || isLoadingSavedScore}
                            onClick={() => selectJumpType(type)}
                            className={`game-btn py-2 sm:py-2.5 lg:py-2 rounded-lg font-display font-bold text-xs disabled:cursor-not-allowed disabled:opacity-40 ${
                              isActive
                                ? 'bg-brandCyan text-slate-950 shadow-btn-cyan'
                                : 'bg-slate-700 hover:bg-slate-600 text-sky-200'
                            }`}
                          >
                            {type}
                          </button>
                        )
                      })}
                      <button
                        type="button"
                        onClick={selectEuler}
                        aria-pressed={editorType === 'Eu'}
                        disabled={!canEditJump || isLoadingSavedScore}
                        className={`game-btn py-1.5 rounded-lg font-display font-bold text-xs ${
                          editorType === 'Eu'
                            ? 'bg-brandMagenta text-white shadow-btn-magenta'
                            : 'bg-slate-700 hover:bg-slate-600 text-amber-300'
                        } disabled:cursor-wait disabled:opacity-40`}
                      >
                        Eu
                      </button>
                    </div>

                    {pendingEulerAfterJumpCount !== null && (
                      <p className="rounded-lg bg-brandMagenta/15 px-2 py-1.5 text-[10px] font-bold text-rose-100" role="status">
                        Euを仮置き中です。あと{pendingEulerRequiredJumpCount}本のジャンプを追加すると、2本の間に確定します。
                      </p>
                    )}

                    <div className="grid grid-cols-5 items-stretch gap-1">
                      {selectedJump && selectedJump.type !== 'Eu' && selectedJump.rotations !== 0 && (
                        <>
                        <div className="col-span-2 min-w-0 rounded-xl bg-slate-900/70 p-1.5">
                          <div className="grid grid-cols-3 gap-1">
                            {(['q', '<', '<<'] as const).map((call) => (
                              <button
                                key={call}
                                type="button"
                                aria-pressed={selectedJump.calls?.rotation === call}
                                onClick={() => toggleJumpCall({ group: 'rotation', call })}
                                className={`game-btn min-w-0 rounded-lg py-1.5 text-xs font-extrabold ${
                                  selectedJump.calls?.rotation === call
                                    ? 'bg-brandOrange text-white shadow-btn-orange'
                                    : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                                }`}
                              >
                                {call}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="min-w-0 rounded-xl bg-slate-900/70 p-1.5">
                          <div className="grid grid-cols-2 gap-1">
                            {(['!', 'e'] as const).map((call) => {
                              const disabled = selectedJump.type !== 'Lz' && selectedJump.type !== 'F'
                              return (
                                <button
                                  key={call}
                                  type="button"
                                  aria-pressed={selectedJump.calls?.edge === call}
                                  disabled={disabled}
                                  onClick={() => toggleJumpCall({ group: 'edge', call })}
                                  className={`game-btn min-w-0 rounded-lg py-1.5 text-xs font-extrabold disabled:cursor-not-allowed disabled:opacity-35 ${
                                    selectedJump.calls?.edge === call
                                      ? 'bg-brandMagenta text-white shadow-btn-magenta'
                                      : 'bg-slate-700 text-slate-200 hover:bg-slate-600'
                                  }`}
                                >
                                  {call}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={toggleNv}
                        className={`game-btn min-w-0 text-[10px] font-black px-1.5 py-1.5 rounded-lg border ${
                          selectedElement.isNv
                            ? 'bg-brandMagenta text-white border-rose-400 shadow-btn-magenta'
                            : 'bg-slate-700 text-slate-300 border-slate-600 hover:bg-slate-600'
                        } ${selectedJump && selectedJump.type !== 'Eu' && selectedJump.rotations !== 0 ? '' : 'col-start-4'}`}
                        title="No Value (無効要素 0点)"
                      >
                        NV
                      </button>
                      <button
                        type="button"
                        onClick={toggleSecondHalf}
                        className={`game-btn min-w-0 text-[10px] font-extrabold px-1 py-1.5 rounded-lg border ${
                          selectedElement.isSecondHalf
                            ? 'bg-brandYellow text-slate-900 border-amber-400'
                            : 'bg-slate-700 text-slate-300 border-slate-600'
                        } ${selectedJump && selectedJump.type !== 'Eu' && selectedJump.rotations !== 0 ? '' : 'col-start-5'}`}
                        title="後半1.1倍ボーナス切替"
                      >
                        x1.1
                      </button>
                    </div>
                  </div>
                )}

                {/* パターンB：スピン・ステップ要素用レベル変更ボタン */}
                {isLevelEditableCategory(selectedElement.category) && (
                  <div className="space-y-1.5">
                    {selectedElement.category === 'SPIN' && selectedSpinType && (
                      <>
                        <div className="flex items-center gap-1">
                          <div className="grid min-w-0 flex-1 grid-cols-5 gap-1">
                            {SPIN_POSTURES.map((posture) => (
                              <button
                                key={posture}
                                type="button"
                                aria-pressed={selectedSpinType.posture === posture}
                                onClick={() => changeSpinType({ posture })}
                                className={`game-btn min-w-0 rounded-lg py-1.5 font-display text-xs font-bold ${
                                  selectedSpinType.posture === posture
                                    ? 'bg-brandCyan text-slate-950 shadow-btn-cyan'
                                    : 'bg-slate-700 text-white hover:bg-slate-600'
                                }`}
                              >
                                {posture}
                              </button>
                            ))}
                          </div>
                          <div className="shrink-0 border-l border-slate-700 pl-1">
                            <button
                              type="button"
                              onClick={resetSelectedElement}
                              className="game-btn min-w-[76px] rounded-lg border border-slate-600 bg-slate-700 px-1 py-1.5 text-[10px] font-extrabold text-sky-300 hover:bg-slate-600"
                            >
                              予定に戻す
                            </button>
                          </div>
                        </div>
                        <div>
                          <div className="grid grid-cols-4 gap-1">
                            <div className="col-span-2 grid grid-cols-2 gap-1">
                            {([
                              ['changeFoot', '足替え'],
                              ['flying', 'フライング'],
                            ] as const).map(([key, label]) => {
                              const isActive = selectedSpinType[key]
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  aria-pressed={isActive}
                                  onClick={() => changeSpinType({ [key]: !isActive })}
                                  className={`game-btn rounded-lg border px-2 py-1.5 text-[10px] font-extrabold ${
                                    isActive
                                      ? 'border-brandCyan bg-brandCyan text-slate-950 shadow-btn-cyan'
                                      : 'border-slate-600 bg-slate-700 text-slate-300'
                                  }`}
                                >
                                  {label}
                                </button>
                              )
                            })}
                            </div>
                            <div className="col-span-2 grid grid-cols-2 gap-1 border-l border-slate-600 pl-1">
                            <button
                              type="button"
                              onClick={toggleNv}
                              className={`game-btn rounded-lg border px-1.5 py-1.5 text-[10px] font-black ${
                                selectedElement.isNv
                                  ? 'border-rose-400 bg-brandMagenta text-white shadow-btn-magenta'
                                  : 'border-slate-600 bg-slate-700 text-slate-300 hover:bg-slate-600'
                              }`}
                              title="No Value (無効要素 0点)"
                            >
                              NV
                            </button>
                            <button
                              type="button"
                              aria-pressed={selectedElement.vMark}
                              disabled={!selectedSpinVAllowed}
                              onClick={() => updateElement(toggleSpinVMark(selectedElement))}
                              className={`game-btn min-w-0 rounded-lg border px-1 py-1.5 text-[10px] font-extrabold disabled:cursor-not-allowed disabled:opacity-35 ${
                                selectedElement.vMark
                                  ? 'border-orange-400 bg-brandOrange text-white'
                                  : 'border-slate-600 bg-slate-700 text-slate-300'
                              }`}
                            >
                              V
                            </button>
                            </div>
                          </div>
                        </div>
                      </>
                    )}

                    {selectedElement.category === 'STEP' && (
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={toggleNv}
                          className={`game-btn min-w-[44px] rounded-lg border px-1 py-1.5 text-[10px] font-black ${
                            selectedElement.isNv
                              ? 'border-rose-400 bg-brandMagenta text-white shadow-btn-magenta'
                              : 'border-slate-600 bg-slate-700 text-slate-300 hover:bg-slate-600'
                          }`}
                          title="No Value (無効要素 0点)"
                        >
                          NV
                        </button>
                        <button
                          type="button"
                          onClick={resetSelectedElement}
                          className="game-btn min-w-[76px] rounded-lg border border-slate-600 bg-slate-700 px-1 py-1.5 text-[10px] font-extrabold text-sky-300 hover:bg-slate-600"
                        >
                          予定に戻す
                        </button>
                      </div>
                    )}

                    <div className="flex items-center gap-1">
                      <div className="grid grid-cols-5 gap-1 flex-1">
                        {spinStepLevels.map((lvl) => {
                          const currentLevelMatch = selectedElement.code.match(/([B1-4])V?$/)?.[1]
                          const isActive = currentLevelMatch === lvl
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => changeElementLevel(lvl)}
                              className={`game-btn py-1.5 rounded-lg font-display font-bold text-xs ${
                                isActive
                                  ? 'bg-brandCyan text-slate-950 shadow-btn-cyan'
                                  : 'bg-slate-700 hover:bg-slate-600 text-white'
                              }`}
                            >
                              Lv.{lvl}
                            </button>
                          )
                        })}
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsLevelDrawerOpen(true)}
                        className="game-btn shrink-0 rounded-lg border border-slate-600 bg-slate-700 px-2 py-1.5 text-[10px] font-extrabold text-white hover:bg-slate-600"
                      >
                        レベル判定
                      </button>
                    </div>
                  </div>
                )}

                {selectedElement.category === 'CHOREO' && (
                  <p className="rounded-lg bg-slate-900/70 px-2 py-1.5 text-[10px] font-bold text-slate-300">
                    この要素は変更できません（レベル1固定）
                  </p>
                )}

                {editorError && (
                  <p className="text-[10px] font-bold text-rose-300 bg-rose-950/80 px-2 py-1 rounded-lg">
                    {editorError}
                  </p>
                )}
              </div>
            )}
          </header>

          {/* 1画面統合スクロールエリア：TES要素リスト ＋ PCS ＆ 減点 */}
          <div
            ref={scrollContainerRef}
            onScroll={handleJudgeScroll}
            onWheel={cancelProgrammaticScroll}
            onTouchStart={cancelProgrammaticScroll}
            onPointerDown={cancelProgrammaticScroll}
            className="flex-1 overflow-y-auto phone-scroll px-3 py-2.5 space-y-4 lg:contents"
          >
            {/* セクション1：技術要素（TES）カード一覧 */}
            <div ref={tesSectionRef} className="space-y-2.5 lg:col-start-6 lg:col-span-7 lg:row-start-1 lg:row-span-3 lg:min-w-0 lg:min-h-0 lg:scroll-mt-4">
              {elements.map((element) => {
                const isSelected = element.id === selectedElement?.id
                const repeatIndexes = repeatReducedJumpIndexes.get(element.id)
                const elScore = calculateElementScore(element, sovByCode, repeatIndexes)
                const isModified = element.code !== element.plannedCode || element.isComboBonus

                return (
                  <div
                    key={element.id}
                    ref={(node) => {
                      if (node) elementCardRefs.current.set(element.id, node)
                      else elementCardRefs.current.delete(element.id)
                    }}
                    onClick={() => selectElement(element)}
                    className={`cursor-pointer rounded-3xl p-3.5 transition border-2 ${
                      isSelected
                        ? 'bg-white border-brandCyan shadow-game-lg ring-2 ring-brandCyan/20'
                        : 'bg-white/95 border-sky-100 shadow-game hover:border-sky-300'
                    }`}
                  >
                    {/* 上段：要素番号・コード・バッジ・得点 */}
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-xl font-display font-bold text-xs flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-brandCyan text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {element.order}
                        </span>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`font-display font-bold text-base ${
                                element.isNv ? 'text-slate-400 line-through' : 'text-slate-900'
                              }`}
                            >
                              {formatScoredElementCode(element, repeatIndexes)}
                            </span>
                            {element.isNv && (
                              <span className="text-[10px] font-black bg-brandMagenta text-white px-1.5 py-0.5 rounded-md">
                                NV (無効)
                              </span>
                            )}
                            {element.category === 'JUMP' && element.isSecondHalf && !element.isNv && (
                              <span className="text-[10px] font-extrabold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-md">
                                x1.1
                              </span>
                            )}
                            {isModified && (
                              <span className="text-[10px] font-bold text-slate-400 line-through">
                                予定: {element.plannedCode}
                              </span>
                            )}
                            {unenteredGoeElementIds.includes(element.id) && (
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800">
                                GOE未入力
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            toggleFall(element.id)
                          }}
                          className={`text-[10px] font-extrabold px-2 py-1 rounded-lg border transition ${
                            element.isFall
                              ? 'bg-brandMagenta text-white border-rose-700'
                              : 'bg-slate-50 text-slate-400 border-slate-200 hover:text-brandMagenta'
                          }`}
                        >
                          Fall
                        </button>

                        <div className="shrink-0 text-right">
                          <div className="font-display font-bold text-base text-slate-900 leading-none">
                            {formatScore(elScore.score)}
                          </div>
                          <div className="text-[10px] font-bold text-slate-400 mt-0.5">
                            BV {formatScore(elScore.baseValue)} (
                            {elScore.goeValue >= 0
                              ? `+${formatScore(elScore.goeValue)}`
                              : formatScore(elScore.goeValue)}
                            )
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 下段：GOE -5 〜 +5 ボタン */}
                    <div
                      className={`grid grid-cols-11 gap-1 sm:gap-1.5 lg:gap-1 ${
                        element.isNv ? 'opacity-40 pointer-events-none' : ''
                      }`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {goeGrades.map((grade) => {
                        const active = enteredGoeElementIds.has(element.id)
                          && element.goeGrade === grade
                        return (
                          <button
                            key={grade}
                            type="button"
                            aria-pressed={active}
                            onClick={() => updateGoe(element.id, grade)}
                            className={`game-btn min-h-[44px] py-2 sm:py-2.5 lg:py-2 rounded-lg font-display font-bold text-[10px] sm:text-[11px] transition ${getGoeButtonClass(
                              grade,
                              active,
                            )}`}
                          >
                            {formatGoe(grade)}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* セクション2：PCS ＆ 追加ディダクション（下部配置・スクロール移動先） */}
            <div ref={pcsSectionRef} className="pt-2 pb-24 space-y-4 scroll-mt-2 lg:col-start-1 lg:col-span-5 lg:row-start-2 lg:min-w-0 lg:pb-2">
              <div className="flex items-center gap-2 px-1">
                <div className="h-px bg-sky-200 flex-1" />
                <span className="text-[11px] font-extrabold text-brandCyan tracking-wider uppercase">
                  PCS & DEDUCTIONS
                </span>
                <div className="h-px bg-sky-200 flex-1" />
              </div>

              {/* PCSカード（既存の JSX をそのまま配置） */}
              <div className="bg-white rounded-3xl p-4 shadow-game border-2 border-sky-100 space-y-5">
                <div className="space-y-4 px-1 py-1">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h3 className="font-extrabold text-sm text-slate-800 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-brandYellow text-slate-900 flex items-center justify-center text-xs font-black">
                      PCS
                    </span>
                    演技構成点 (0.25刻み)
                  </h3>
                  <span className="text-xs font-extrabold text-brandCyan bg-sky-50 px-2.5 py-1 rounded-lg">
                    係数: ×{selectedEntry.pcs_factor}
                  </span>
                </div>

                {pcsOptions.map((item, idx) => (
                  <div
                    key={item.key}
                    className={`space-y-2 ${idx > 0 ? 'pt-2 border-t border-slate-100' : ''}`}
                  >
                    <div className="flex justify-between items-center">
                      <div>
                        <span className="font-extrabold text-sm text-slate-800">
                          {item.code} {item.label}
                        </span>
                        <span className="text-[11px] text-slate-400 block">{item.subLabel}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => adjustPcs(item.key, -0.25)}
                          className="game-btn w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 font-black text-slate-700"
                        >
                          -
                        </button>
                        <span
                          className={`font-display text-xl font-bold w-14 text-center ${item.accentText}`}
                        >
                          {pcs[item.key].toFixed(2)}
                        </span>
                        <button
                          type="button"
                          onClick={() => adjustPcs(item.key, 0.25)}
                          className={`game-btn w-8 h-8 rounded-xl font-black ${item.plusBg}`}
                        >
                          +
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0.25}
                      max={10}
                      step={0.25}
                      value={pcs[item.key]}
                      onChange={(e) => setPcsValue(item.key, parseFloat(e.target.value))}
                      className="game-slider w-full"
                    />
                  </div>
                ))}
                </div>
              </div>

              {/* 減点（Deductions）カード */}
              <div className="bg-white rounded-3xl p-4 shadow-game border-2 border-rose-100 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-extrabold text-sm text-slate-800 flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-brandMagenta text-white flex items-center justify-center text-xs font-black">
                      DED
                    </span>
                    減点（要素転倒 {fallCount}回 ＋ 追加減点）
                  </h3>
                  <span className="font-display text-lg font-bold text-brandMagenta">
                    -{formatScore(deductions)}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[0, 1, 2, 3].map((extra) => (
                    <button
                      key={extra}
                      type="button"
                      onClick={() => setExtraDeduction(extra)}
                      className={`game-btn py-2.5 rounded-xl font-extrabold text-xs ${
                        deductionExtra === extra
                          ? 'bg-slate-800 text-white shadow-sm'
                          : 'bg-rose-50 text-brandMagenta border border-rose-200'
                      }`}
                    >
                      {extra === 0 ? '追加なし' : `追加 -${extra}.0`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
          

          {/* 下部固定アクションバー */}
          <div className="bg-white border-t border-sky-100 px-3.5 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] shrink-0 lg:col-start-1 lg:col-span-5 lg:row-start-3 lg:rounded-3xl lg:border lg:shadow-game">
            {submitError && (
              <p className="mb-2 rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-700" role="alert">
                {submitError}
              </p>
            )}
            <button
              type="button"
              onClick={handleSubmitScore}
              disabled={
                isSubmitting
                || isLoadingSavedScore
                || Boolean(savedLoadError)
                || Boolean(savedLoadIncompatible)
                || pendingEulerAfterJumpCount !== null
              }
              className="game-btn w-full py-3 rounded-2xl bg-gradient-to-r from-brandMagenta to-brandOrange text-white font-extrabold text-sm shadow-btn-magenta flex items-center justify-center gap-2 tracking-wide disabled:cursor-wait disabled:opacity-70"
            >
              <i className={`fa-solid ${isSubmitting || isLoadingSavedScore ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`} />
              {isSubmitting
                ? '採点を保存中…'
                : isLoadingSavedScore
                  ? '保存内容を確認中…'
                  : pendingEulerAfterJumpCount !== null
                    ? `あと${pendingEulerRequiredJumpCount}本のジャンプを追加してください`
                  : savedLoadError
                    ? '保存内容を再確認してください'
                    : savedLoadIncompatible
                      ? '保存済み採点の確認が必要です'
                    : savedScore && !isDirty
                      ? '採点結果・統計を見る'
                      : savedScore
                        ? '採点内容を更新して再送信！'
                        : '採点を確定して結果・統計を見る！'}
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          SCREEN 3: リザルト＆みんなとの統計比較画面
      ====================================================================== */}
      {screen === 'result' && (
        <div
          ref={resultImageRootRef}
          className="flex-1 flex flex-col overflow-hidden lg:overflow-visible"
        >
          <header className="bg-gradient-to-r from-brandMagenta via-brandOrange to-amber-500 text-white px-5 pt-4 pb-3.5 rounded-b-[28px] shadow-md shrink-0 text-center">
            <span className="inline-block whitespace-nowrap bg-white text-brandMagenta text-[10px] font-black px-3 py-0.5 rounded-full uppercase tracking-wider mb-1">
              JUDGING COMPLETE!
            </span>
            <h2 className="font-extrabold text-base">
              {getCountryFlag(selectedEntry.country)} {selectedEntry.skater_name} (
              {selectedEntry.segment})
            </h2>
          </header>

          <div
            data-result-image-scroll
            className="flex-1 overflow-y-auto phone-scroll px-4 py-3.5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] space-y-3.5 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:overflow-visible lg:px-8 lg:py-6 lg:max-w-6xl lg:mx-auto lg:w-full"
          >
            {submissionWarning && (
              <p className="rounded-2xl bg-amber-50 p-3 text-xs font-bold text-amber-800 lg:col-span-2" role="status">
                {submissionWarning}
              </p>
            )}
            {/* スコアカード */}
            <div className="bg-white rounded-3xl p-4 shadow-game-lg border-2 border-amber-200 lg:h-fit">
              <div className="text-center pb-3 border-b border-dashed border-slate-200">
                <div className="text-[11px] font-extrabold text-slate-400">YOUR TOTAL SCORE</div>
                <div className="font-display text-4xl font-bold text-slate-900 my-0.5">
                  {formatScore(score.total)}
                </div>
                <div className="flex justify-center gap-2 text-xs font-bold mt-2">
                  <span className="bg-sky-50 text-brandCyan px-2.5 py-1 rounded-lg">
                    TES: <strong>{formatScore(score.tes)}</strong>
                  </span>
                  <span className="bg-amber-50 text-amber-600 px-2.5 py-1 rounded-lg">
                    PCS: <strong>{formatScore(score.pcs)}</strong>
                  </span>
                  <span className="bg-rose-50 text-brandMagenta px-2.5 py-1 rounded-lg">
                    DED: <strong>-{formatScore(score.deductions)}</strong>
                  </span>
                </div>
              </div>

              {/* みんなの統計比較 */}
              <div className="pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                    <i data-result-image-icon className="fa-solid fa-chart-simple text-brandCyan" /> みんなの平均との比較
                  </span>
                  <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">
                    {statsLoading
                      ? '集計読込中...'
                      : `有効投票: ${stats?.sampleCount ?? 0}人`}
                  </span>
                </div>

                {statsError ? (
                  <p className="rounded-2xl bg-rose-50 p-3 text-center text-xs font-bold text-rose-700" role="alert">
                    統計を読み込めませんでした: {statsError.message}
                  </p>
                ) : stats && stats.sampleCount > 0 ? (
                  <div className="bg-slate-50 rounded-2xl p-3 flex items-center justify-between">
                    <div className="min-w-0">
                      <div className="whitespace-nowrap text-[10px] font-bold text-slate-400">全ユーザー平均 TOTAL</div>
                      <div className="whitespace-nowrap font-display text-xl font-bold text-slate-700">
                        {formatScore(stats.averageTotal)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="whitespace-nowrap text-[10px] font-bold text-slate-400">あなたとの差</div>
                      {(() => {
                        const diff = +(score.total - stats.averageTotal).toFixed(2)
                        const isHigher = diff >= 0
                        return (
                          <div
                            className={`inline-block whitespace-nowrap font-display text-xs font-bold px-2.5 py-1 rounded-xl ${
                              isHigher
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-rose-100 text-brandMagenta'
                            }`}
                          >
                            {isHigher ? `+${formatScore(diff)} (甘口ジャッジ!)` : `${formatScore(diff)} (辛口ジャッジ!)`}
                          </div>
                        )
                      })()}
                    </div>
                  </div>
                ) : statsLoading ? (
                  <p className="rounded-2xl bg-slate-50 p-3 text-center text-xs font-bold text-slate-400">
                    集計を読み込んでいます…
                  </p>
                ) : (
                  <div className="bg-slate-50 rounded-2xl p-3 text-center text-xs font-bold text-slate-400">
                    {isFirebaseConfigured
                      ? 'まだ集計データがありません。最初の採点を送信してください。'
                      : 'ローカルモック統計を表示しています。Firebase未設定のため採点は保存されません。'}
                  </div>
                )}

              </div>
            </div>{/* 要素ごとの判定一覧 */}
            <div className="bg-white rounded-3xl p-4 shadow-game border border-sky-100 space-y-2.5 lg:h-fit">
              <h3 className="font-extrabold text-xs text-slate-800 flex items-center gap-1.5">
                <i data-result-image-icon className="fa-solid fa-ranking-star text-brandOrange" />
                あなたの採点プロトコル一覧
              </h3>
              <div className="space-y-2">
                {elements.map((el) => {
                  const elScore = calculateElementScore(
                    el,
                    sovByCode,
                    repeatReducedJumpIndexes.get(el.id),
                  )
                  return (
                    <div
                      key={el.id}
                      className="flex items-center justify-between bg-slate-50 px-3 py-2 rounded-2xl text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-display font-bold text-slate-400">#{el.order}</span>
                        <span className="font-display font-bold text-slate-800">
                          {formatScoredElementCode(el, repeatReducedJumpIndexes.get(el.id))}
                        </span>
                        <span
                          className={`shrink-0 whitespace-nowrap text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                            el.goeGrade > 0
                              ? 'bg-emerald-100 text-emerald-700'
                              : el.goeGrade < 0
                                ? 'bg-rose-100 text-brandMagenta'
                                : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          GOE {formatGoe(el.goeGrade)}
                        </span>
                      </div>
                      <span className="font-display font-bold text-slate-900">
                        {formatScore(elScore.score)}
                      </span>
                    </div>
                  )
                })}
              </div>
              <div className="border-t border-sky-100 pt-3 space-y-2">
                <h4 className="px-1 text-[11px] font-extrabold text-slate-700">PCS内訳</h4>
                {pcsOptions.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between bg-slate-50 px-3 py-2 rounded-2xl text-xs"
                  >
                    <span className="min-w-0">
                      <strong className="font-extrabold text-slate-700">{item.code}</strong>
                      <span className="ml-1 text-[10px] font-medium text-slate-500">
                        ({item.subLabel})
                      </span>
                    </span>
                    <span className="font-display font-bold text-slate-900">
                      {formatScore(pcs[item.key])}
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between rounded-2xl bg-sky-50 px-3 py-2 text-xs">
                  <span className="font-extrabold text-slate-700">
                    PCS合計 <span className="font-bold text-[10px]">（係数 ×{selectedEntry.pcs_factor}）</span>
                  </span>
                  <span className="font-display font-bold text-slate-900">
                    {formatScore(score.pcs)}
                  </span>
                </div>
              </div>
              {score.deductions > 0 && (
                <div className="border-t border-sky-100 pt-2">
                  <div className="flex items-center justify-between rounded-2xl bg-rose-50 px-3 py-2 text-xs">
                    <span className="font-extrabold text-brandMagenta">
                      減点 <span className="font-bold text-[10px]">（転倒 {fallCount}回）</span>
                    </span>
                    <span className="font-display font-bold text-brandMagenta">
                      -{formatScore(score.deductions)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* アクションボタン */}
            <div data-result-image-exclude className="space-y-2 pb-4 lg:col-span-2">
              {resultImageError && (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-center text-xs font-bold text-rose-700" role="alert">
                  {resultImageError}
                </p>
              )}
              <button
                type="button"
                onClick={handleShareResultImage}
                disabled={isCreatingResultImage}
                aria-busy={isCreatingResultImage}
                className="game-btn w-full py-3 rounded-2xl bg-slate-900 text-white font-extrabold text-xs shadow-game flex items-center justify-center gap-2 disabled:cursor-wait disabled:opacity-70"
              >
                <i className={`fa-solid ${isCreatingResultImage ? 'fa-spinner fa-spin' : 'fa-share-nodes'}`} />
                {isCreatingResultImage ? '画像を作成中…' : '結果を共有'}
              </button>
              <button
                type="button"
                onClick={() => setScreen('judge')}
                className="game-btn w-full py-3 rounded-2xl bg-white border-2 border-slate-200 text-slate-700 font-extrabold text-xs flex items-center justify-center gap-2"
              >
                <i className="fa-solid fa-pen" /> この選手の採点画面に戻る
              </button>
              <button
                type="button"
                onClick={handleNextSkater}
                className="game-btn w-full py-3 rounded-2xl bg-brandCyan text-white font-extrabold text-xs shadow-btn-cyan flex items-center justify-center gap-2"
              >
                <i className={`fa-solid ${nextSkater ? 'fa-forward' : 'fa-list-ol'}`} />
                {nextSkater
                  ? '次の選手を採点する'
                  : '選手一覧へ戻る'}
              </button>
            </div>
          </div>
        </div>
      )}

      <LevelChecklistDrawer
        element={selectedElement}
        isOpen={isLevelDrawerOpen}
        sov={sovByCode}
        onClose={() => setIsLevelDrawerOpen(false)}
        onConfirm={confirmLevelDrawer}
      />

      {/* トースト通知 */}
      {toastMessage && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 bg-slate-900/95 text-white text-xs font-bold px-4 py-2 rounded-full shadow-xl z-50 whitespace-nowrap border border-slate-700">
          {toastMessage}
        </div>
      )}
    </div>
  )
}

export default App
