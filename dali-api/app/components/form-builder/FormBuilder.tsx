import { ToggleChip } from "~/components/ui/ToggleChip";
import { useIsMobile } from '~/hooks/useIsMobile'
import { termChoices } from "~/lib/terms.shared";
import { buttonClasses } from "~/components/ui/Button";
import { Fragment, useState, useEffect, useRef, type CSSProperties, type MutableRefObject, useId, type ReactNode } from 'react'
import { Menu, MenuItem, MenuSeparator, MultiSelect, Select, InfoTip } from "~/components/ui/floating";
import { extractPlaceholders, placeholder } from "~/lib/template-variables";
import { lintFormText } from "~/forms/lib/form-variables";
import {
  GripVertical,
  Trash2,
  Undo2,
  Redo2,
  Plus,
} from 'lucide-react'
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Question } from '~/types'
import { DocEditor } from '~/components/doc'
import {
  normalizeExcludedIds,
  referenceSourceAllowsExclusions,
  referenceSourceChoices,
  referenceSourceNeedsTerm,
} from '~/forms/lib/reference-sources.shared'
import { isPrefillFieldKey, prefillFieldFits, type FillerKind } from '~/forms/lib/prefill-fields'
import { PrefillPicker } from './PrefillPicker'
import { QUESTION_CARD, QuestionCard, QuestionIndent } from './QuestionCard'
import { COMPONENT_GROUPS, COMPONENTS, OPTION_TYPES, OTHER_TYPES, type QuestionType } from './question-types'
import { Button } from '~/components/ui/Button'
import { Checkbox } from '~/components/ui/Checkbox'
import { Segmented } from '~/components/ui/Segmented'
import {
  conditionalKeys,
  questionNumbers,
  ruleDepths,
  showIfProblems,
  showIfSentence,
  type ShowIf,
} from '~/forms/lib/form-logic'
import { ShowIfEditor } from './ShowIfEditor'
import { MAX_FILES_PER_QUESTION, isLayoutOnly } from '~/forms/lib/form-answers'
import { useSharedArray } from '~/components/collab/useSharedCollection'
import { formDraftName } from '~/collab/roomName'
import { useUndoKeys } from '~/hooks/useUndoKeys'
import { SearchInput } from '~/components/ui/SearchInput'
import { Spinner } from '~/components/ui/Spinner'
import { useOsChrome } from '~/components/os-chrome'
import { TextInput } from "~/components/ui/TextInput";
import { TextArea } from "~/components/ui/TextArea";
import { IconButton } from "~/components/ui/IconButton";

const PALETTE_PREFIX = 'palette:'
const CANVAS_ID = 'canvas'
const LOADING_LINE_DELAY_MS = 1500

export const ACCEPT_PRESETS = [
  { label: 'PDF', value: 'application/pdf' },
  { label: 'Images', value: 'image/*' },
  { label: 'Video', value: 'video/*' },
  { label: 'Audio', value: 'audio/*' },
  { label: 'Docs', value: '.doc,.docx,.odt,.rtf,.txt' },
  { label: 'Slides', value: '.ppt,.pptx,.key,.odp' },
  { label: 'Sheets', value: '.xls,.xlsx,.csv,.numbers,.ods' },
  { label: 'ZIP', value: '.zip' },
  { label: 'CAD / 3D', value: '.f3z,.f3d' },
] as const

export function fileCountHint(max: number, exact: boolean, required: boolean): string {
  const n = (k: number) => (k === 1 ? '1 file' : `${k} files`)
  if (max === 1) return required ? 'People add 1 file.' : 'People can add 1 file or none.'
  if (exact) return required ? `People add exactly ${n(max)}.` : `People add exactly ${n(max)}, or none.`
  return required ? `People add 1 to ${max} files.` : `People can add up to ${n(max)}, or none.`
}

export function buildAcceptFromPresets(presets: Set<string>, custom: string): string {
  const parts: string[] = []
  for (const { value } of ACCEPT_PRESETS) {
    if (presets.has(value)) parts.push(...value.split(',').map((s) => s.trim()))
  }
  if (custom.trim()) {
    parts.push(...custom.split(',').map((s) => s.trim()).filter(Boolean))
  }
  return [...new Set(parts)].join(', ')
}

export function parseAcceptIntoPresets(accept: string): { presets: Set<string>; custom: string } {
  const tokens = new Set(accept.split(',').map((s) => s.trim()).filter(Boolean))
  const selected = new Set<string>()
  const remaining = new Set(tokens)
  for (const { value } of ACCEPT_PRESETS) {
    const pts = value.split(',').map((s) => s.trim())
    if (pts.every((t) => tokens.has(t))) {
      selected.add(value)
      pts.forEach((t) => remaining.delete(t))
    }
  }
  return { presets: selected, custom: [...remaining].join(', ') }
}

export interface BuildQuestionInput {
  key: string
  type: Question['type']
  required: boolean
  label: string
  description?: string
  optionsText?: string
  allowOther?: boolean
  scaleLow?: string
  scaleHigh?: string
  minValue?: number | string
  maxValue?: number | string
  accept?: string
  maxFiles?: number
  exactFiles?: boolean
  afterDomains?: boolean
  isGeneralForm?: boolean
  maxWordsEnabled?: boolean
  maxWordsValue?: number | string
  referenceSource?: string
  referenceTermId?: string
  referenceExcludedProjectIds?: string[]
  prefill?: string
  body?: unknown
  showIf?: ShowIf
}

export function excludableProjectOptions(
  projects: { id: string; name: string }[],
  excludedIds: string[],
): { value: string; label: string }[] {
  const known = new Set(projects.map((p) => p.id))
  return [
    ...projects.map((p) => ({ value: p.id, label: p.name })),
    ...excludedIds
      .filter((id) => !known.has(id))
      .map((id) => ({ value: id, label: 'Removed project' })),
  ]
}

function parseBound(raw: number | string | undefined): number | undefined {
  if (raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return undefined
  const n = Number(raw)
  return Number.isFinite(n) ? n : undefined
}

export function buildQuestion(input: BuildQuestionInput): Question {
  const {
    key,
    type,
    required,
    label,
    description,
    optionsText,
    allowOther,
    scaleLow,
    scaleHigh,
    minValue,
    maxValue,
    accept,
    maxFiles,
    exactFiles,
    afterDomains,
    isGeneralForm,
    maxWordsEnabled,
    maxWordsValue,
    referenceSource,
    referenceTermId,
    referenceExcludedProjectIds,
    prefill,
    body,
    showIf,
  } = input
  const excludedIds =
    type === 'reference' && referenceSourceAllowsExclusions(referenceSource)
      ? normalizeExcludedIds(referenceExcludedProjectIds)
      : []

  let maxWords: number | undefined
  if (type === 'textarea' && maxWordsEnabled) {
    const raw =
      typeof maxWordsValue === 'number' ? maxWordsValue : String(maxWordsValue ?? '').trim()
    const parsed = raw === '' ? NaN : Number(raw)
    if (Number.isInteger(parsed) && parsed >= 1) {
      maxWords = parsed
    }
  }

  const question: Question = {
    key,
    type,
    required,
    data: {
      label,
      description: description || undefined,
      options: OPTION_TYPES.includes(type)
        ? (optionsText ?? '').split('\n').filter((o) => o.trim() !== '')
        : undefined,
      allowOther: OTHER_TYPES.includes(type) && allowOther ? true : undefined,
      scaleLow: type === 'scale' ? scaleLow?.trim() || undefined : undefined,
      scaleHigh: type === 'scale' ? scaleHigh?.trim() || undefined : undefined,
      min: type === 'number' ? parseBound(minValue) : undefined,
      max: type === 'number' ? parseBound(maxValue) : undefined,
      accept: type === 'file' ? accept || undefined : undefined,
      maxFiles: type === 'file' && maxFiles && maxFiles > 1 ? maxFiles : undefined,
      exactFiles: type === 'file' && maxFiles && maxFiles > 1 && exactFiles ? true : undefined,
      afterDomains: isGeneralForm && afterDomains ? true : undefined,
      maxWords,
      referenceSource:
        type === 'reference' ? referenceSource || undefined : undefined,
      referenceTermId:
        type === 'reference' && referenceSourceNeedsTerm(referenceSource)
          ? referenceTermId || undefined
          : undefined,
      referenceExcludedProjectIds: excludedIds.length > 0 ? excludedIds : undefined,
      prefill: undefined,
      body: type === 'info' ? body : undefined,
      showIf,
    },
  }
  question.data.prefill =
    isPrefillFieldKey(prefill) && prefillFieldFits(prefill, question) ? prefill : undefined
  return question
}

// Legacy `info` rows stored a plain string; the editor needs blocks.
function infoBodyToBlocks(body: unknown): unknown {
  if (typeof body === 'string') {
    return body.trim() ? [{ type: 'paragraph', content: body }] : undefined
  }
  return body ?? undefined
}

export type BuilderAction = { add: QuestionType } | { edit: string } | { remove: string }

interface FormBuilderTabProps {
  initialQuestions?: Question[]
  initialDescription?: unknown
  // Called with the current questions and description whenever they change.
  // Publishing (freezing them into a version) is the host's own control, read
  // via snapshotRef.
  onChange?: (payload: { questions: Question[]; description: unknown }) => void
  onDiscard?: () => void
  isGeneralForm?: boolean
  // Offer the checkbox (multi-select) question type. Only the Forms feature
  // passes true — the hiring application pipeline isn't array-answer-aware,
  // so hiring challenge builders don't get the option.
  allowCheckbox?: boolean
  // Terms offered for term-scoped reference sources (e.g. projects active in a
  // chosen term). Empty/omitted when no term picker is needed.
  terms?: { id: string; code: string }[]
  projects?: { id: string; name: string }[]
  // The staffing slot this form collects for, when it drives one. {{term}} in
  // question text resolves from it, so the editor can show an author what the
  // token reads as — and warn when the form is bound to nothing and the token
  // will reach members as written.
  termBinding?: { label: string; termCode?: string } | null
  // Filled with a reader of the live, unsaved builder state so the host's own
  // controls (the page's Preview button) can act on in-progress edits.
  snapshotRef?: MutableRefObject<(() => { questions: Question[]; description: unknown }) | null>
  /** Lets the page add, open or remove a question from its own controls. */
  runRef?: MutableRefObject<((action: BuilderAction) => void) | null>
  /** Done once, in order, as soon as the shared draft has loaded. */
  startWith?: BuilderAction[]
  // Collab substrate. When both are provided the question list is backed by a
  // Hocuspocus Y.Array room (`form:{formId}:draft`) instead of local state,
  // giving multiplayer + UndoManager support. Omitted by the hiring challenge
  // builder (no structured-collab room for that entity).
  formId?: string
  collabToken?: string | null
  // Question key -> the staffing feature that reads its answer. Those
  // questions are always shown, so they can't take a condition.
  mappedQuestions?: Record<string, string>
  // Who the form's sharing lets fill it, for the "Fill from" picker. Omitted
  // where the builder isn't a shared form (hiring challenges): no picker.
  fillers?: FillerKind[]
}
// A draft can hold malformed entries from earlier collab bugs: empty objects
// and repeated keys (dropped; answers are keyed by question, so a repeat is
// never a real second question) and questions without a key (given a fresh
// one; drafts have no answers keyed to it yet).
export function repairQuestions(questions: Question[]): Question[] {
  const seen = new Set<string>()
  return questions
    .filter((q) => !!q && !!q.data && typeof q.data === 'object')
    .filter((q) => {
      if (typeof q.key !== 'string' || !q.key) return true
      if (seen.has(q.key)) return false
      seen.add(q.key)
      return true
    })
    .map((q, i) => (typeof q.key === 'string' && q.key ? q : { ...q, key: `q-${Date.now()}-${i}` }))
}

export function FormBuilderTab({
  initialQuestions: rawInitialQuestions = [],
  initialDescription,
  onChange,
  onDiscard,
  isGeneralForm = false,
  allowCheckbox = false,
  terms = [],
  projects = [],
  snapshotRef,
  formId,
  collabToken,
  termBinding = null,
  mappedQuestions = {},
  fillers,
  runRef,
  startWith,
}: FormBuilderTabProps) {
  const [initialQuestions] = useState(() => repairQuestions(rawInitialQuestions))
  // Local state used when the collab room is unavailable (hiring challenge
  // builder, version-edit without formId/collabToken). Always declared so the
  // hook call count is stable. When collab is active we read/write through the
  // hook instead and this state is unused after mount.
  const [localQuestions, setLocalQuestions] = useState<Question[]>(initialQuestions)

  // Collab substrate: backed by a Hocuspocus Y.Array room (`form:{id}:draft`)
  // when formId + collabToken are provided. When the token is null the provider
  // is never created and `yarray` stays null, so we fall back to localQuestions
  // below. The hook is always called (stable call count) but only active when
  // `collabActive` is true.
  const collabActive = !!(formId && collabToken)
  const roomName = formId ? formDraftName(formId) : 'noop'
  const {
    items: collabQuestions,
    replace: collabReplace,
    push: collabPush,
    remove: collabRemove,
    move: collabMove,
    undo,
    redo,
    canUndo,
    canRedo,
    synced,
  } = useSharedArray<Question>(
    roomName,
    collabActive ? collabToken : null,
    'items',
    initialQuestions,
    'key',
  )
  useUndoKeys({ undo, redo, canUndo, canRedo })

  // Unified question list + mutators: route to the collab surface when active,
  // else to plain React state so the hiring challenge builder keeps working.
  const questions = collabActive ? collabQuestions : localQuestions
  const replaceQuestion = (key: string, next: (q: Question) => Question) => {
    const index = questions.findIndex((q) => q.key === key)
    if (index === -1) return
    if (collabActive) collabReplace(index, next(questions[index]))
    else setLocalQuestions((prev) => prev.map((q) => (q.key === key ? next(q) : q)))
  }
  const pushQuestion = (item: Question) => {
    if (collabActive) collabPush(item)
    else setLocalQuestions((prev) => [...prev, item])
  }
  const removeQuestion = (index: number) => {
    if (collabActive) {
      collabRemove(index)
    } else {
      setLocalQuestions((prev) => prev.filter((_, i) => i !== index))
    }
  }
  const moveQuestion = (from: number, to: number) => {
    if (collabActive) {
      collabMove(from, to)
    } else {
      setLocalQuestions((prev) => {
        const next = [...prev]
        const [item] = next.splice(from, 1)
        next.splice(to, 0, item)
        return next
      })
    }
  }

  const typeOffered = (type: QuestionType) =>
    type !== 'checkbox' || allowCheckbox || editForm.type === 'checkbox'
  const [description, setDescription] = useState<unknown>(initialDescription ?? null)
  if (snapshotRef) snapshotRef.current = () => ({ questions, description })
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const ready = !collabActive || synced
  useEffect(() => {
    if (ready) onChangeRef.current?.({ questions, description })
  }, [questions, description, ready])
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<Partial<Question>>({})
  const [optionsText, setOptionsText] = useState('')
  const [maxWordsEnabled, setMaxWordsEnabled] = useState(false)
  const [maxWordsValue, setMaxWordsValue] = useState<string>('')
  const [minText, setMinText] = useState('')
  const [maxText, setMaxText] = useState('')
  const [acceptPresets, setAcceptPresets] = useState<Set<string>>(new Set())
  const [acceptCustom, setAcceptCustom] = useState('')
  // Drag-to-reorder via dnd-kit (same idiom as EpicSprintManager / KanbanBoard).
  // The reorder commits once, on drop — no per-move state churn — and the live
  // move is a CSS transform, so long forms stay responsive while dragging.
  // `activeId` only tints sibling borders for the duration of a drag.
  const [activeId, setActiveId] = useState<string | null>(null)
  const dndId = useId()
  const dragSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  )
  // Where a dragged library component would land: before/after a row, or at
  // the end of the canvas. Drives the insertion line while dragging.
  const [dropTarget, setDropTarget] = useState<{ key: string; after: boolean } | 'end' | null>(null)
  // Explicit null/'end' checks: `typeof null` is 'object', and a question
  // saved without a key would otherwise match a null target's `?.key`.
  const dropsAt = (key: string, after: boolean) =>
    dropTarget !== null &&
    dropTarget !== 'end' &&
    dropTarget.key === key &&
    dropTarget.after === after
  const draggingComponent = activeId?.startsWith(PALETTE_PREFIX)
    ? (activeId.slice(PALETTE_PREFIX.length) as QuestionType)
    : null
  // Library drags hit-test by pointer (so the canvas itself is a target when
  // it's empty or below the last row); row reorders ignore the canvas zone.
  const collisionDetection: CollisionDetection = (args) => {
    if (String(args.active.id).startsWith(PALETTE_PREFIX)) {
      const hits = pointerWithin(args)
      const row = hits.find((h) => h.id !== CANVAS_ID)
      return row ? [row] : hits
    }
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((c) => c.id !== CANVAS_ID),
    })
  }
  const resolveDropTarget = ({ active, over }: DragOverEvent | DragEndEvent) => {
    if (!over) return null
    if (over.id === CANVAS_ID) return 'end' as const
    const top = active.rect.current.translated?.top ?? 0
    return { key: String(over.id), after: top > over.rect.top + over.rect.height / 2 }
  }
  const handleDragOver = (event: DragOverEvent) => {
    if (String(event.active.id).startsWith(PALETTE_PREFIX)) {
      setDropTarget(resolveDropTarget(event))
    }
  }
  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null)
    setDropTarget(null)
    const { active, over } = event
    if (String(active.id).startsWith(PALETTE_PREFIX)) {
      const target = resolveDropTarget(event)
      if (!target) return
      const type = String(active.id).slice(PALETTE_PREFIX.length) as QuestionType
      if (target === 'end') {
        addComponent(type)
        return
      }
      const idx = questions.findIndex((q) => q.key === target.key)
      addComponent(type, idx === -1 ? undefined : idx + (target.after ? 1 : 0))
      return
    }
    if (!over || active.id === over.id) return
    const from = questions.findIndex((q) => q.key === active.id)
    const to = questions.findIndex((q) => q.key === over.id)
    if (from === -1 || to === -1) return
    // moveQuestion commits to the Y.Array (undo-able) instead of arrayMove on
    // local state; the hook's observer propagates the result back as `items`.
    moveQuestion(from, to)
  }
  const resetEditState = () => {
    setEditingKey(null)
    setEditForm({})
    setOptionsText('')
    setMaxWordsEnabled(false)
    setMaxWordsValue('')
    setMinText('')
    setMaxText('')
    setAcceptPresets(new Set())
    setAcceptCustom('')
  }
  const handleEdit = (q: Question) => {
    setEditingKey(q.key)
    setEditForm(q)
    setOptionsText(q.data.options?.join('\n') || '')
    setMaxWordsEnabled(q.data.maxWords !== undefined)
    setMaxWordsValue(q.data.maxWords !== undefined ? String(q.data.maxWords) : '')
    setMinText(q.data.min !== undefined ? String(q.data.min) : '')
    setMaxText(q.data.max !== undefined ? String(q.data.max) : '')
    if (q.type === 'file' && q.data.accept) {
      const { presets, custom } = parseAcceptIntoPresets(q.data.accept)
      setAcceptPresets(presets)
      setAcceptCustom(custom)
    } else {
      setAcceptPresets(new Set())
      setAcceptCustom('')
    }
  }
  const handleDelete = (key: string) => {
    const idx = questions.findIndex((q) => q.key === key)
    if (idx !== -1) removeQuestion(idx)
    if (editingKey === key) resetEditState()
  }

  // Page breaks are ordinary array items (so dnd reorder + delete already work)
  // but layout-only: edited inline via their own title/subtitle inputs rather
  // than the question edit buffer.
  const updatePageBreak = (key: string, patch: { label?: string; description?: string; showIf?: ShowIf }) => {
    replaceQuestion(key, (q) => ({ ...q, data: { ...q.data, ...patch } }))
  }
  // Text blocks edit inline too; their body is the whole row.
  const updateInfoBody = (key: string, body: unknown) => {
    replaceQuestion(key, (q) => ({ ...q, data: { ...q.data, body } }))
  }

  // Auto-commit: edits to the inline form flow straight into the question list,
  // so there's no separate "Save Question" step — the question is part of the
  // form the moment it's added, and the top-level Save / Save as version is the
  // only thing that persists. The buffer (editForm + per-type field state) is
  // rebuilt into its list entry whenever any of it changes.
  useEffect(() => {
    if (!editingKey || !editForm.key) return
    const rebuilt = buildQuestion({
      key: editForm.key,
      type: editForm.type || 'text',
      required: editForm.required || false,
      label: editForm.data?.label || '',
      description: editForm.data?.description,
      optionsText,
      allowOther: editForm.data?.allowOther,
      scaleLow: editForm.data?.scaleLow,
      scaleHigh: editForm.data?.scaleHigh,
      minValue: minText,
      maxValue: maxText,
      accept: buildAcceptFromPresets(acceptPresets, acceptCustom),
      maxFiles: editForm.data?.maxFiles,
      exactFiles: editForm.data?.exactFiles,
      afterDomains: editForm.data?.afterDomains,
      isGeneralForm,
      maxWordsEnabled,
      maxWordsValue,
      referenceSource: editForm.data?.referenceSource,
      referenceTermId: editForm.data?.referenceTermId,
      referenceExcludedProjectIds: editForm.data?.referenceExcludedProjectIds,
      prefill: editForm.data?.prefill,
      body: editForm.data?.body,
      showIf: editForm.data?.showIf,
    })
    replaceQuestion(editForm.key, () => rebuilt)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editForm, optionsText, acceptPresets, acceptCustom, maxWordsEnabled, maxWordsValue, minText, maxText])

  // Collapse the inline editor. The data is already in the list (auto-commit),
  // so this just closes the form — no save needed.
  const handleDoneEditing = () => {
    resetEditState()
  }

  // Add a component from the library — appended, or inserted at `index` when
  // dropped between rows. Questions open for inline editing straight away.
  const addComponent = (type: QuestionType, index?: number) => {
    const key = `q-${crypto.randomUUID()}`
    const item: Question =
      type === 'pageBreak'
        ? { key, type, required: false, data: { label: '', description: '' } }
        : type === 'info'
          ? { key, type, required: false, data: { label: '' } }
          : buildQuestion({ key, type, required: true, label: '', isGeneralForm })
    const end = questions.length
    pushQuestion(item)
    if (index !== undefined && index < end) moveQuestion(end, index)
    if (isLayoutOnly(type)) return
    setEditingKey(key)
    setEditForm({ key, type, required: true, data: { label: '' } })
    setOptionsText('')
    setMaxWordsEnabled(false)
    setMaxWordsValue('')
    setMinText('')
    setMaxText('')
    setAcceptPresets(new Set())
    setAcceptCustom('')
  }
  const perform = (action: BuilderAction) => {
    if ('add' in action) return addComponent(action.add)
    if ('remove' in action) return handleDelete(action.remove)
    const q = questions.find((x) => x.key === action.edit)
    if (q && !isLayoutOnly(q.type)) handleEdit(q)
  }
  // Changing the room before it has loaded would leave the saved questions out of it.
  const [queue, setQueue] = useState<BuilderAction[]>(startWith ?? [])
  const run = (action: BuilderAction) => {
    if (ready && queue.length === 0) perform(action)
    else setQueue((prev) => [...prev, action])
  }
  if (runRef) runRef.current = run
  const played = useRef<BuilderAction[] | null>(null)
  useEffect(() => {
    if (!ready || queue.length === 0 || played.current === queue) return
    played.current = queue
    perform(queue[0])
    setQueue((prev) => prev.slice(1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, queue])
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (ready) return
    const timer = setTimeout(() => setSlow(true), LOADING_LINE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [ready])
  const phone = useIsMobile()
  const editorRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (editingKey) editorRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [editingKey])
  const numbers = questionNumbers(questions)
  const depths = ruleDepths(questions)
  const problemByKey = new Map(
    showIfProblems(questions, new Map(Object.entries(mappedQuestions))).map((p) => [p.key, p.message]),
  )
  const mappedOnPage = (breakKey: string) => {
    const start = questions.findIndex((q) => q.key === breakKey)
    for (const q of questions.slice(start + 1)) {
      if (q.type === 'pageBreak') return undefined
      if (mappedQuestions[q.key]) return mappedQuestions[q.key]
    }
    return undefined
  }
  const renderEditForm = () => {
    // Soft lint, shared with the email and signing editors: a token this
    // surface doesn't offer stays literal text, so say so rather than letting
    // an author believe it resolves.
    const labelUnknownVars = lintFormText(editForm.data?.label || "").unknown;
    // {{term}} only resolves through a staffing slot binding. Written on a
    // form that drives no slot, it reaches members verbatim — so say which it
    // is, rather than leaving the author to find out from a filled form.
    const usesTermToken = extractPlaceholders(
      `${editForm.data?.label || ""} ${editForm.data?.description || ""}`,
    ).includes("term");

    return (
      <div ref={editorRef} className="scroll-mt-20 space-y-4 rounded-os-card border border-os-accent-ink bg-card p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="col-span-2">
            <label className="block text-sm font-medium text-foreground/80 mb-1">
              Question label <span className="os-required-mark">*</span>
            </label>
            <TextInput
              value={editForm.data?.label || ''}
              onChange={(e) =>
                setEditForm({
                  ...editForm,
                  data: {
                    ...editForm.data!,
                    label: e.target.value,
                  },
                })
              }
              placeholder="e.g. What is your major?"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              On a form bound to a staffing slot,{" "}
              <span className="font-mono">{placeholder("term")}</span> fills in
              that cycle's term, so one form can serve every round. Anywhere
              else it stays as written.
            </p>
            {labelUnknownVars.length > 0 && (
              <p className="mt-1 text-xs text-os-amber">
                Not a variable:{" "}
                {labelUnknownVars.map((v) => `{{${v}}}`).join(", ")}. It will
                show to members as written.
              </p>
            )}
            {usesTermToken &&
              (termBinding ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="font-mono">{placeholder("term")}</span> reads
                  as{" "}
                  <span className="font-medium text-foreground">
                    {termBinding.termCode ?? termBinding.label}
                  </span>{" "}
                  while this form is on {termBinding.label}.
                </p>
              ) : (
                <p className="mt-1 text-xs text-os-amber">
                  This form isn't bound to a staffing slot, so{" "}
                  <span className="font-mono">{placeholder("term")}</span> has
                  no term to fill in and members will see it as written. Bind it
                  on the slot's board, or write the term out.
                </p>
              ))}
          </div>

          <div>
            <label className="block text-sm font-medium text-foreground/80 mb-1">
              Question type
            </label>
            <Select
              value={editForm.type || 'text'}
              onChange={(v) =>
                setEditForm({
                  ...editForm,
                  type: v as any,
                })
              }
              options={COMPONENTS.filter(
                (c) => !isLayoutOnly(c.type) && typeOffered(c.type),
              ).map((c) => ({ value: c.type, label: c.label }))}
              buttonClassName="w-full"
            />
          </div>

          <div className="flex items-center gap-6 mt-6">
            <span className="flex items-center gap-1">
              <Checkbox
                checked={editForm.required || false}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    required: e.target.checked,
                  })
                }
                label={editForm.key && conditionalKeys(questions).has(editForm.key) ? 'Required when shown' : 'Required field'}
              />
              <InfoTip content="Respondents must answer this question before they can submit. Shown as * in the fill view." />
            </span>
            {isGeneralForm && (
              <Checkbox
                checked={editForm.data?.afterDomains || false}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    data: {
                      ...editForm.data!,
                      afterDomains: e.target.checked,
                    },
                  })
                }
                label="Show after domain questions"
              />
            )}
          </div>

          <div className="col-span-2">
            <label className="block text-sm font-medium text-foreground/80 mb-1">
              Description (optional)
            </label>
            <TextInput
              value={editForm.data?.description || ''}
              onChange={(e) =>
                setEditForm({
                  ...editForm,
                  data: {
                    ...editForm.data!,
                    description: e.target.value,
                  },
                })
              }
              placeholder="e.g. Keep it under 200 words."
            />
          </div>

          {editForm.type === 'textarea' && (
            <div className="col-span-2 flex flex-wrap items-center gap-3">
              <Checkbox
                checked={maxWordsEnabled}
                onChange={(e) => setMaxWordsEnabled(e.target.checked)}
                label="Limit word count"
              />
              <TextInput
                type="number"
                min={1}
                step={1}
                disabled={!maxWordsEnabled}
                value={maxWordsValue}
                onChange={(e) => setMaxWordsValue(e.target.value)}
                placeholder="e.g. 200"
                className="w-28"
              />
              <span className="text-xs text-muted-foreground">words</span>
            </div>
          )}

          {(editForm.type === 'select' || editForm.type === 'radio' || editForm.type === 'checkbox') && (
            <div className="col-span-2">
              <label className="block text-sm font-medium text-foreground/80 mb-1">
                Options (One per line)
              </label>
              <TextArea
                rows={4}
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
                placeholder="Option 1&#10;Option 2&#10;Option 3"
              />
              {editForm.type === 'radio' && (
                <p className="mt-1 text-xs text-muted-foreground">Add at least two options.</p>
              )}
            </div>
          )}

          {editForm.type !== undefined &&
            OTHER_TYPES.includes(editForm.type) && (
            <div className="col-span-2">
              <Checkbox
                checked={editForm.data?.allowOther || false}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    data: { ...editForm.data!, allowOther: e.target.checked },
                  })
                }
                label="Add an Other option"
              />
            </div>
          )}

          {editForm.type === 'scale' && (
            <>
              <div>
                <label className="block text-sm font-medium text-foreground/80 mb-1">
                  1 means (optional)
                </label>
                <TextInput
                  value={editForm.data?.scaleLow || ''}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      data: { ...editForm.data!, scaleLow: e.target.value },
                    })
                  }
                  placeholder="e.g. Not at all"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground/80 mb-1">
                  5 means (optional)
                </label>
                <TextInput
                  value={editForm.data?.scaleHigh || ''}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      data: { ...editForm.data!, scaleHigh: e.target.value },
                    })
                  }
                  placeholder="e.g. Very much"
                />
              </div>
            </>
          )}

          {editForm.type === 'number' && (
            <>
              <div>
                <label className="block text-sm font-medium text-foreground/80 mb-1">
                  Minimum (optional)
                </label>
                <TextInput
                  inputMode="decimal"
                  value={minText}
                  onChange={(e) => setMinText(e.target.value)}
                  placeholder="e.g. 0"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground/80 mb-1">
                  Maximum (optional)
                </label>
                <TextInput
                  inputMode="decimal"
                  value={maxText}
                  onChange={(e) => setMaxText(e.target.value)}
                  placeholder="e.g. 100"
                />
              </div>
            </>
          )}

          {editForm.type === 'skills_rating' && (
            <div className="col-span-2">
              <label className="block text-sm font-medium text-foreground/80 mb-1">
                Skills (One per line)
              </label>
              <TextArea
                rows={4}
                value={optionsText}
                onChange={(e) => setOptionsText(e.target.value)}
                placeholder="JavaScript&#10;Python&#10;React.js&#10;Figma"
              />
            </div>
          )}

          {editForm.type === 'reference' && (
            <div className="col-span-2">
              <label className="block text-sm font-medium text-foreground/80 mb-1">
                Data source
              </label>
              <Select
                value={editForm.data?.referenceSource || ''}
                onChange={(v) =>
                  setEditForm({
                    ...editForm,
                    data: {
                      ...editForm.data!,
                      referenceSource: v,
                    },
                  })
                }
                placeholder="Select a source…"
                options={referenceSourceChoices().map((s) => ({ value: s.key, label: s.label }))}
                buttonClassName="w-full"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Choices are pulled live when the form is filled, e.g. projects
                open for staffing this term.
              </p>

              {referenceSourceNeedsTerm(editForm.data?.referenceSource) && (
                <div className="mt-3">
                  <label className="block text-sm font-medium text-foreground/80 mb-1">
                    Term
                  </label>
                  <Select
                    value={editForm.data?.referenceTermId || ''}
                    onChange={(v) =>
                      setEditForm({
                        ...editForm,
                        data: {
                          ...editForm.data!,
                          referenceTermId: v || undefined,
                        },
                      })
                    }
                    placeholder="Select a term…"
                    options={termChoices(terms, { includeAll: false })}
                    buttonClassName="w-full"
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    Projects whose term set includes this term will be listed.
                  </p>
                </div>
              )}

              {referenceSourceAllowsExclusions(editForm.data?.referenceSource) && (
                <div className="mt-3">
                  <label className="block text-sm font-medium text-foreground/80 mb-1">
                    Leave out projects
                  </label>
                  <MultiSelect
                    ariaLabel="Leave out projects"
                    values={editForm.data?.referenceExcludedProjectIds ?? []}
                    options={excludableProjectOptions(
                      projects,
                      editForm.data?.referenceExcludedProjectIds ?? [],
                    )}
                    onChange={(next) =>
                      setEditForm({
                        ...editForm,
                        data: {
                          ...editForm.data!,
                          referenceExcludedProjectIds: next.length > 0 ? next : undefined,
                        },
                      })
                    }
                    searchable
                    searchPlaceholder="Search projects"
                    placeholder="None"
                    emptyLabel="No projects"
                    buttonClassName="w-full"
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    These projects won't show up as choices for this question.
                  </p>
                </div>
              )}
            </div>
          )}

          {editForm.type === 'file' && (
            <div className="col-span-2">
              <label className="block text-sm font-medium text-foreground/80 mb-1">
                Files per answer
              </label>
              <div className="flex items-center gap-3">
                <Segmented
                  ariaLabel="Files per answer"
                  value={editForm.data?.exactFiles ? 'exactly' : 'upTo'}
                  onChange={(next) =>
                    setEditForm({
                      ...editForm,
                      data: { ...editForm.data!, exactFiles: next === 'exactly' },
                    })
                  }
                  options={[
                    { value: 'upTo', label: 'Up to' },
                    { value: 'exactly', label: 'Exactly' },
                  ]}
                />
                <div className="flex-1">
                  <Select
                    value={String(editForm.data?.maxFiles ?? 1)}
                    onChange={(v) =>
                      setEditForm({
                        ...editForm,
                        data: { ...editForm.data!, maxFiles: Number(v) },
                      })
                    }
                    options={Array.from({ length: MAX_FILES_PER_QUESTION }, (_, i) => ({
                      value: String(i + 1),
                      label: i === 0 ? '1 file' : `${i + 1} files`,
                    }))}
                    buttonClassName="w-full"
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {fileCountHint(editForm.data?.maxFiles ?? 1, !!editForm.data?.exactFiles, !!editForm.required)}
              </p>
            </div>
          )}

          {editForm.type === 'file' && (
            <div className="col-span-2">
              <label className="block text-sm font-medium text-foreground/80 mb-2">
                Accepted file types
              </label>
              <div className="flex flex-wrap gap-2 mb-3">
                {ACCEPT_PRESETS.map(({ label, value }) => (
                  <ToggleChip
                    key={value}
                    on={acceptPresets.has(value)}
                    onToggle={() =>
                      setAcceptPresets((prev) => {
                        const next = new Set(prev)
                        if (next.has(value)) next.delete(value)
                        else next.add(value)
                        return next
                      })
                    }
                  >
                    {label}
                  </ToggleChip>
                ))}
              </div>
              <TextInput
                value={acceptCustom}
                onChange={(e) => setAcceptCustom(e.target.value)}
                placeholder="Additional types, e.g. .f3z, text/plain"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Leave all of these empty to accept any file type. Add other types as extensions or MIME types, separated by commas.
              </p>
            </div>
          )}
        </div>

        {fillers && editForm.type !== undefined && editForm.data && (
          <PrefillPicker
            question={{ type: editForm.type, data: editForm.data }}
            fillers={fillers}
            onChange={(prefill) => setEditForm({ ...editForm, data: { ...editForm.data!, prefill } })}
          />
        )}

        {editForm.type !== undefined && editForm.key && (
          <ShowIfEditor
            subject="question"
            questions={questions}
            ownKey={editForm.key}
            showIf={editForm.data?.showIf}
            onChange={(showIf) => setEditForm({ ...editForm, data: { ...editForm.data!, showIf } })}
            numbers={numbers}
            lockedBy={mappedQuestions[editForm.key]}
            problem={problemByKey.get(editForm.key)}
            formId={formId}
          />
        )}

        <div className="flex justify-between items-center gap-3 pt-2">
          <IconButton
            label="Remove question"
            icon={Trash2}
            tone="destructive"
            onClick={() => editForm.key && handleDelete(editForm.key)}
          />
          <Button variant="primary" onClick={handleDoneEditing}>
            Done
          </Button>
        </div>
      </div>
    )
  }
  const insertionLine = <div className="h-0.5 rounded-full bg-os-accent" />
  return (
    <DndContext
      id={dndId}
      sensors={dragSensors}
      collisionDetection={collisionDetection}
      onDragStart={(e) => setActiveId(String(e.active.id))}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={() => {
        setActiveId(null)
        setDropTarget(null)
      }}
    >
      <div className="flex items-start gap-8">

        <CanvasDropZone>
          {/* Block JSON from here on: onChange hands back the BlockNote block
              tree, and that's what drafts/versions persist. Callers pass
              loader-normalized blocks as initialDescription. */}
          <DocEditor
            features="notes"
            density="compact"
            aiEnabled
            initialContent={initialDescription ?? undefined}
            onChange={setDescription}
            placeholder="Describe this form…"
            className="rounded-os-card border border-border bg-card py-2"
          />
          <div className="space-y-3">
            <SortableContext
              items={questions.map((q) => q.key)}
              strategy={verticalListSortingStrategy}
            >
              {questions.map((q, index) => (
                <SortableQuestionRow key={q.key} id={q.key} disabled={!ready || editingKey === q.key}>
                  {(dragHandleProps, isDragging) => (
                    <QuestionIndent depth={depths.get(q.key) ?? 0}>
                    <div className={`space-y-2 ${isDragging ? 'opacity-40' : ''}`}>
                      {dropsAt(q.key, false) && insertionLine}
                      {q.type === 'info' ? (
                        <div
                          data-testid="info-row"
                          className={`${QUESTION_CARD} group flex items-start gap-2 border-dashed`}
                        >
                          <div
                            {...dragHandleProps}
                            aria-label="Reorder text block"
                            className="mt-1 cursor-grab active:cursor-grabbing text-os-muted hover:text-muted-foreground select-none touch-none dnd-touch-handle"
                          >
                            <GripVertical className="size-icon-lg" />
                          </div>
                          <div inert={!ready} className="flex-1 space-y-2">
                            <div className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                              Text block
                              <InfoTip content="Prose shown to respondents at this point in the form. Layout only. Not counted as a question or included in responses." />
                            </div>
                            <DocEditor
                              features="notes"
                              density="compact"
                              initialContent={infoBodyToBlocks(q.data.body)}
                              onChange={(blocks) => updateInfoBody(q.key, blocks)}
                              placeholder="Write something for respondents to read…"
                              className="rounded-os-item bg-popover py-2 border border-border"
                            />
                          </div>
                          <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 touch:opacity-100 focus-within:opacity-100 transition-opacity">
                            <IconButton
                              label="Remove text block"
                              icon={Trash2}
                              tone="destructive"
                              onClick={() => run({ remove: q.key })}
                            />
                          </div>
                        </div>
                      ) : q.type === 'pageBreak' ? (
                        <div
                          className={`${QUESTION_CARD} group flex items-start gap-2 border-dashed`}
                        >
                          <div
                            {...dragHandleProps}
                            aria-label="Reorder page break"
                            className="mt-1 cursor-grab active:cursor-grabbing text-os-muted hover:text-muted-foreground select-none touch-none dnd-touch-handle"
                          >
                            <GripVertical className="size-icon-lg" />
                          </div>
                          <div inert={!ready} className="flex-1 space-y-2">
                            <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                              <span className="flex-1 border-t border-dashed border-os-container-hi" />
                              <span className="flex items-center gap-1">
                                Page break
                                <InfoTip content="Splits the form into multiple pages at this point. Layout only. Not counted as a question or included in responses." />
                              </span>
                              <span className="flex-1 border-t border-dashed border-os-container-hi" />
                            </div>
                            <TextInput
                              value={q.data.label || ''}
                              onChange={(e) => updatePageBreak(q.key, { label: e.target.value })}
                              placeholder="Section title (optional)"
                            />
                            <TextInput
                              value={q.data.description || ''}
                              onChange={(e) => updatePageBreak(q.key, { description: e.target.value })}
                              placeholder="Subtitle (optional)"
                            />
                            <ShowIfEditor
                              subject="page"
                              questions={questions}
                              ownKey={q.key}
                              showIf={q.data.showIf}
                              onChange={(showIf) => updatePageBreak(q.key, { showIf })}
                              numbers={numbers}
                              lockedBy={q.data.showIf ? undefined : mappedOnPage(q.key)}
                              problem={problemByKey.get(q.key)}
                              formId={formId}
                            />
                          </div>
                          <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 touch:opacity-100 focus-within:opacity-100 transition-opacity">
                            <IconButton
                              label="Remove page break"
                              icon={Trash2}
                              tone="destructive"
                              onClick={() => run({ remove: q.key })}
                            />
                          </div>
                        </div>
                      ) : editingKey === q.key ? (
                        renderEditForm()
                      ) : (
                        <QuestionCard
                          question={q}
                          number={questions.slice(0, index + 1).filter((qq) => !isLayoutOnly(qq.type)).length}
                          showIf={q.data.showIf ? showIfSentence(q.data.showIf, numbers, questions) : null}
                          problem={problemByKey.get(q.key)}
                          onEdit={() => run({ edit: q.key })}
                          onRemove={() => run({ remove: q.key })}
                          handle={
                            <span
                              {...dragHandleProps}
                              onClick={(e) => e.stopPropagation()}
                              aria-label={`Reorder ${q.data.label || 'question'}`}
                              className="cursor-grab touch-none select-none py-1 text-os-muted hover:text-muted-foreground active:cursor-grabbing dnd-touch-handle"
                            >
                              <GripVertical className="size-icon-lg" aria-hidden />
                            </span>
                          }
                        />
                      )}
                      {dropsAt(q.key, true) && insertionLine}
                    </div>
                    </QuestionIndent>
                  )}
                </SortableQuestionRow>
              ))}
            </SortableContext>
            {dropTarget === 'end' && questions.length > 0 && insertionLine}
            {questions.length === 0 && (
              <div
                className={`py-12 rounded-os-item border-2 border-dashed text-center text-sm transition-colors ${
                  dropTarget === 'end'
                    ? 'border-os-accent-ink text-os-accent-ink bg-os-accent-ink/5'
                    : 'border-border text-muted-foreground'
                }`}
              >
                No questions yet. Add one to start.
              </div>
            )}
            {slow && !ready && <Spinner label="Loading the latest draft" />}
            {(!runRef || phone) && <AddComponentMenu allowCheckbox={allowCheckbox} onAdd={(type) => run({ add: type })} />}
          </div>

          <div className="flex items-center justify-end gap-3">
            {/* Undo / Redo — only shown when backed by the collab room (formId +
                collabToken), where the Y.UndoManager provides history. */}
            {formId && collabToken && (
              <div className="flex items-center gap-1 mr-auto">
                <IconButton label="Undo" tooltip="Undo (⌘Z)" icon={Undo2} onClick={undo} disabledReason={!canUndo && 'Nothing to undo'} />
                <IconButton label="Redo" tooltip="Redo (⌘⇧Z)" icon={Redo2} onClick={redo} disabledReason={!canRedo && 'Nothing to redo'} />
              </div>
            )}
            {onDiscard && (
              <button type="button" onClick={onDiscard} className={buttonClasses("ghost")}>
                Discard draft
              </button>
            )}
          </div>
        </CanvasDropZone>
        <ComponentLibrary draggable={ready} allowCheckbox={allowCheckbox} onAdd={(type) => run({ add: type })} />
      </div>

      <DragOverlay dropAnimation={null}>
        {draggingComponent && <ComponentTile type={draggingComponent} overlay />}
      </DragOverlay>
    </DndContext>
  )
}

export function offeredGroups(allowCheckbox: boolean, query = '') {
  return COMPONENT_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter(
      (c) =>
        (c.type !== 'checkbox' || allowCheckbox) &&
        (!query || c.label.toLowerCase().includes(query)),
    ),
  })).filter((g) => g.items.length > 0)
}

export function AddComponentMenu({
  allowCheckbox,
  onAdd,
}: {
  allowCheckbox: boolean
  onAdd: (type: QuestionType) => void
}) {
  const groups = offeredGroups(allowCheckbox)
  return (
    <Menu
      ariaLabel="Add a question"
      trigger={
        <Button variant="secondary">
          <Plus className="size-icon" aria-hidden />
          Add question
        </Button>
      }
    >
      {groups.map((g, i) => (
        <Fragment key={g.title}>
          {i > 0 && <MenuSeparator />}
          {g.items.map((c) => (
            <MenuItem key={c.type} onSelect={() => onAdd(c.type)} label={c.label}>
              <span className="flex items-center gap-2">
                <c.icon className="size-icon text-os-accent-ink" />
                {c.label}
              </span>
            </MenuItem>
          ))}
        </Fragment>
      ))}
    </Menu>
  )
}

// The left rail: a searchable library of components. Click a tile to append
// it, or drag it onto the canvas to drop it at a position.
function ComponentLibrary({
  allowCheckbox,
  onAdd,
  draggable,
}: {
  allowCheckbox: boolean
  onAdd: (type: QuestionType) => void
  draggable: boolean
}) {
  const { heading } = useOsChrome()
  const [query, setQuery] = useState('')
  const groups = offeredGroups(allowCheckbox, query.trim().toLowerCase())

  return (
    <aside aria-label="Question types" className="w-full max-w-72 shrink-0 max-lg:hidden lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto rounded-os-card bg-card p-4 space-y-5 border border-border">
      <SearchInput
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search questions"
        aria-label="Search questions"
        size="sm"
      />
      {groups.map((g) => (
        <div key={g.title} className="space-y-2">
          <span className={heading}>{g.title}</span>
          <div className="grid grid-cols-3 lg:grid-cols-2 gap-2">
            {g.items.map((c) => (
              <ComponentTile key={c.type} type={c.type} onAdd={onAdd} draggable={draggable} />
            ))}
          </div>
        </div>
      ))}
      {groups.length === 0 && (
        <p className="text-sm text-muted-foreground text-center py-4">No matching questions.</p>
      )}
    </aside>
  )
}

function ComponentTile({
  type,
  onAdd,
  overlay = false,
  draggable = !overlay,
}: {
  type: QuestionType
  onAdd?: (type: QuestionType) => void
  overlay?: boolean
  draggable?: boolean
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `${PALETTE_PREFIX}${type}`,
    disabled: overlay,
  })
  const item = COMPONENTS.find((c) => c.type === type)!
  const Icon = item.icon
  return (
    <button
      type="button"
      ref={overlay ? undefined : setNodeRef}
      {...(draggable ? { ...attributes, ...listeners } : {})}
      onClick={() => onAdd?.(type)}
      className={`flex flex-col items-center justify-center gap-2 px-2 py-3 rounded-os-item border text-center text-xs font-medium text-foreground transition-colors touch-none ${
        overlay
          ? 'bg-card border-os-accent-ink shadow-[0_12px_32px_var(--color-os-shadow)] cursor-grabbing'
          : `bg-os-well border-border hover:border-os-accent-ink/60 hover:bg-os-accent-ink/5 cursor-grab ${isDragging ? 'opacity-40' : ''}`
      }`}
    >
      <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-os-accent-ink/15 text-os-accent-ink">
        <Icon className="size-icon" />
      </span>
      {item.label}
    </button>
  )
}

// The canvas surface. Also a drop target, so a library component dropped
// below the last row (or onto an empty form) lands at the end.
function CanvasDropZone({ children }: { children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: CANVAS_ID })
  return (
    <div ref={setNodeRef} className="os-form w-full min-w-0 max-w-reading flex-1 space-y-3">
      {children}
    </div>
  )
}

// Sortable wrapper for a question row. Owns the dnd-kit node ref + transform;
// hands the drag-handle props to the grip via a render prop so the rest of the
// row (edit/delete buttons, links) stays non-draggable. Disabled while the row
// is being inline-edited.
function SortableQuestionRow({
  id,
  disabled,
  children,
}: {
  id: string
  disabled: boolean
  children: (dragHandleProps: Record<string, unknown>, isDragging: boolean) => ReactNode
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  })
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  }
  const dragHandleProps = disabled
    ? {}
    : ({ ...attributes, ...listeners } as Record<string, unknown>)

  return (
    <div ref={setNodeRef} style={style}>
      {children(dragHandleProps, isDragging)}
    </div>
  )
}
