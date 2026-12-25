import { Fragment, useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { Z } from '~/components/ui/z'
import { Button } from '~/components/ui/Button'
import { autoUpdate, flip, FloatingPortal, offset, shift, useFloating } from '@floating-ui/react'
import { cn } from '~/lib/cn'
import { X } from 'lucide-react'
import type { Question } from '~/types'
import { DocEditor } from '~/components/doc'
import { useDialog } from '~/components/ui/dialog'
import { isEmptyBlocks } from '~/lib/blocks'
import { answerText, BLANK_ANSWER, isLayoutOnly } from '~/forms/lib/form-answers'
import { visibleQuestions } from '~/forms/lib/form-logic'
import { AnswerDisplay } from '~/hiring/components/ApplicationAnswers'
import { TextArea } from "~/components/ui/TextArea"
import { useMediaQuery } from '~/hooks/useIsMobile'
import {
  PANEL_CARD as CARD,
  PANEL_HEADER as CARD_HEADER,
  PANEL_TITLE as CARD_TITLE,
} from '~/components/ApplicantPanel'

const NON_ANNOTATABLE_TYPES: ReadonlyArray<Question['type']> = [
  'reference',
  'file',
  'github_url',
  'figma_url',
  'drive_url',
  'skills_rating',
]

type HighlightColor = 'yellow' | 'green' | 'red' | 'blue'

interface Annotation {
  id: string
  fieldKey: string
  start: number
  end: number
  comment: string
  color: HighlightColor
}

// The anchor's box relative to the field, so the popover follows it on scroll.
interface Popover {
  anchor: { left: number; top: number; width: number; height: number }
  start: number
  end: number
  fieldKey: string
  annotationId?: string
}

const VIEWPORT_MARGIN = 8
export const TOUCH_SELECTION_SETTLE_MS = 600

// Hover tooltip for existing annotations. Positioned with fixed viewport
// coordinates and clamped so highlights near a screen edge don't clip it.
const TOOLTIP_MAX_WIDTH = 288
const TOOLTIP_ESTIMATED_HEIGHT = 80

function relativeBox(rect: DOMRect, container: HTMLElement): Popover['anchor'] {
  const c = container.getBoundingClientRect()
  return { left: rect.left - c.left, top: rect.top - c.top, width: rect.width, height: rect.height }
}

const COLOR_CLASSES: Record<HighlightColor, string> = {
  yellow: 'bg-os-amber/15 border-b-2 border-os-amber',
  green: 'bg-os-green/15 border-b-2 border-os-green',
  red: 'bg-destructive/15 border-b-2 border-destructive',
  blue: 'bg-[var(--os-role-blue-fill)] border-b-2 border-[var(--os-role-blue-ink)]',
}

const COLOR_OPTIONS: HighlightColor[] = ['yellow', 'green', 'red', 'blue']

interface TooltipPosition {
  left: number
  top?: number
  bottom?: number
  below: boolean
}

function AnnotationMark({
  ann,
  highlighted,
  onAnnotationClick,
}: {
  ann: Annotation
  highlighted: string
  onAnnotationClick: (annotationId: string, rect: DOMRect) => void
}) {
  const [tooltip, setTooltip] = useState<TooltipPosition | null>(null)
  const ref = useRef<HTMLElement>(null)

  const showTooltip = useCallback(() => {
    if (!ref.current || !ann.comment || ann.id === '__pending__') return
    const rect = ref.current.getBoundingClientRect()
    // Center on the mark, then clamp the center so the bubble (up to
    // TOOLTIP_MAX_WIDTH wide, translated -50%) stays inside the viewport.
    const half = TOOLTIP_MAX_WIDTH / 2
    const left = Math.max(
      VIEWPORT_MARGIN + half,
      Math.min(rect.left + rect.width / 2, window.innerWidth - VIEWPORT_MARGIN - half),
    )
    // Prefer rendering above the mark; flip below when it sits too near the top.
    const fitsAbove = rect.top - VIEWPORT_MARGIN - TOOLTIP_ESTIMATED_HEIGHT >= VIEWPORT_MARGIN
    setTooltip(
      fitsAbove
        ? { left, bottom: window.innerHeight - rect.top + VIEWPORT_MARGIN, below: false }
        : { left, top: rect.bottom + VIEWPORT_MARGIN, below: true },
    )
  }, [ann.comment, ann.id])

  return (
    <span className="inline">
      <mark
        ref={ref}
        // <mark> defaults to black text, which vanishes on dark mode's dark fills.
        className={`cursor-pointer rounded-md text-inherit ${COLOR_CLASSES[ann.color]}`}
        onMouseEnter={showTooltip}
        onMouseLeave={() => setTooltip(null)}
        onClick={(e) => {
          e.stopPropagation()
          onAnnotationClick(ann.id, e.currentTarget.getBoundingClientRect())
        }}
      >
        {highlighted}
      </mark>
      {tooltip && (
        <FloatingPortal>
        <span
          className={cn('fixed pointer-events-none -translate-x-1/2', Z.modal)}
          style={{ left: tooltip.left, top: tooltip.top, bottom: tooltip.bottom, maxWidth: TOOLTIP_MAX_WIDTH }}
        >
          {tooltip.below && <span className="block w-2 h-2 bg-foreground rotate-45 mx-auto -mb-1" />}
          <span className="block bg-foreground text-background text-xs rounded-lg px-3 py-2 whitespace-pre-wrap shadow-lg">
            {ann.comment}
          </span>
          {!tooltip.below && <span className="block w-2 h-2 bg-foreground rotate-45 mx-auto -mt-1" />}
        </span>
        </FloatingPortal>
      )}
    </span>
  )
}

function renderAnnotatedText(
  text: string,
  fieldKey: string,
  annotations: Annotation[],
  onAnnotationClick: (annotationId: string, rect: DOMRect) => void,
  pendingRange?: { start: number; end: number; color: HighlightColor },
) {
  const pending: Annotation[] = pendingRange
    ? [{ id: '__pending__', fieldKey, ...pendingRange, comment: '' }]
    : []
  const relevant = [...annotations.filter((a) => a.fieldKey === fieldKey), ...pending].sort(
    (a, b) => a.start - b.start,
  )

  if (relevant.length === 0) return <span>{text}</span>

  const segments: React.ReactNode[] = []
  let cursor = 0

  for (const ann of relevant) {
    if (ann.start > cursor) {
      segments.push(<span key={`text-${cursor}`}>{text.slice(cursor, ann.start)}</span>)
    }
    segments.push(
      <AnnotationMark
        key={ann.id}
        ann={ann}
        highlighted={text.slice(ann.start, ann.end)}
        onAnnotationClick={onAnnotationClick}
      />,
    )
    cursor = ann.end
  }

  if (cursor < text.length) {
    segments.push(<span key={`text-${cursor}`}>{text.slice(cursor)}</span>)
  }

  return <>{segments}</>
}

interface AnnotatableFieldProps {
  fieldKey: string
  value: string
  annotations: Annotation[]
  onAddAnnotation: (ann: Omit<Annotation, 'id'>) => void
  onUpdateAnnotation: (id: string, updates: Partial<Annotation>) => void
  onDeleteAnnotation: (id: string) => void
  // When true, existing annotations render and are clickable to read the
  // comment, but no new annotation can be created and the popover has no
  // edit/delete controls. Used by the read-only review viewer.
  readOnly?: boolean
}

function AnnotatableField({
  fieldKey,
  value,
  annotations,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  readOnly = false,
}: AnnotatableFieldProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [popover, setPopover] = useState<Popover | null>(null)
  const dialog = useDialog()
  const [pendingComment, setPendingComment] = useState('')
  const [pendingColor, setPendingColor] = useState<HighlightColor>('yellow')

  const captureSelection = useCallback(() => {
    if (readOnly) return
    const sel = window.getSelection()
    if (!sel || sel.isCollapsed || !containerRef.current) return
    const range = sel.getRangeAt(0)
    const container = containerRef.current
    if (!container.contains(range.commonAncestorContainer)) return
    const preRange = document.createRange()
    preRange.setStart(container, 0)
    preRange.setEnd(range.startContainer, range.startOffset)
    const start = preRange.toString().length
    const end = start + range.toString().length
    if (start === end) return
    setPopover({
      anchor: relativeBox(range.getBoundingClientRect(), container),
      start,
      end,
      fieldKey,
    })
    setPendingComment('')
    setPendingColor('yellow')
    sel.removeAllRanges()
  }, [fieldKey, readOnly])

  const touchOnly = useMediaQuery('(hover: none)')
  const popoverOpen = popover !== null
  useEffect(() => {
    if (!touchOnly || readOnly || popoverOpen) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const onSelectionChange = () => {
      clearTimeout(timer)
      timer = setTimeout(captureSelection, TOUCH_SELECTION_SETTLE_MS)
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', onSelectionChange)
    }
  }, [touchOnly, readOnly, popoverOpen, captureSelection])

  const handleAnnotationClick = useCallback(
    (annotationId: string, rect: DOMRect) => {
      const ann = annotations.find((a) => a.id === annotationId)
      if (!ann || !containerRef.current) return
      setPopover({
        anchor: relativeBox(rect, containerRef.current),
        start: ann.start,
        end: ann.end,
        fieldKey,
        annotationId,
      })
      setPendingComment(ann.comment)
      setPendingColor(ann.color)
    },
    [annotations, fieldKey],
  )

  const anchor = popover?.anchor
  const reference = useMemo(
    () =>
      anchor && {
        contextElement: containerRef.current ?? undefined,
        getBoundingClientRect: () => {
          const c = containerRef.current?.getBoundingClientRect()
          return new DOMRect((c?.left ?? 0) + anchor.left, (c?.top ?? 0) + anchor.top, anchor.width, anchor.height)
        },
      },
    [anchor],
  )
  const { refs, floatingStyles } = useFloating({
    open: !!popover,
    placement: 'bottom',
    whileElementsMounted: autoUpdate,
    middleware: [offset(8), flip({ padding: VIEWPORT_MARGIN }), shift({ padding: VIEWPORT_MARGIN })],
  })
  useEffect(() => refs.setPositionReference(reference || null), [refs, reference])

  const handleSave = () => {
    if (!popover) return
    if (popover.annotationId) {
      onUpdateAnnotation(popover.annotationId, { comment: pendingComment, color: pendingColor })
    } else {
      onAddAnnotation({ fieldKey: popover.fieldKey, start: popover.start, end: popover.end, comment: pendingComment, color: pendingColor })
    }
    setPopover(null)
  }

  const handleDelete = async () => {
    const annotationId = popover?.annotationId
    if (!annotationId) return
    const ok = await dialog.confirm({
      title: 'Remove this highlight?',
      description: 'The note written on it goes too.',
      confirmLabel: 'Remove',
      tone: 'destructive',
    })
    if (!ok) return
    onDeleteAnnotation(annotationId)
    setPopover(null)
  }

  return (
    <div ref={containerRef} className="relative">
      <div onMouseUp={captureSelection}
        className="text-base text-foreground whitespace-pre-wrap leading-relaxed select-text cursor-text">
        {renderAnnotatedText(value, fieldKey, annotations, handleAnnotationClick,
          popover && !popover.annotationId ? { start: popover.start, end: popover.end, color: pendingColor } : undefined)}
      </div>

      {popover && (
        <FloatingPortal>
          <div className={cn('fixed inset-0', Z.chromeTop)} onClick={() => setPopover(null)} />
          <div
            ref={refs.setFloating}
            role="dialog"
            aria-label={readOnly ? 'Annotation' : popover.annotationId ? 'Edit annotation' : 'Add annotation'}
            className={cn(Z.modal, 'bg-popover rounded-xl shadow-xl border border-border p-3 w-64 max-w-[calc(100vw-2rem)]')}
            style={floatingStyles}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                {readOnly ? 'Annotation' : popover.annotationId ? 'Edit annotation' : 'Add annotation'}
              </span>
              <button type="button" aria-label="Close" onClick={() => setPopover(null)} className="text-muted-foreground/70 hover:text-muted-foreground">
                <X className="size-icon-sm" />
              </button>
            </div>
            {readOnly ? (
              pendingComment ? (
                <p className="text-sm text-foreground whitespace-pre-wrap">{pendingComment}</p>
              ) : (
                <p className="text-sm text-muted-foreground italic">Highlighted, no comment.</p>
              )
            ) : (
              <>
                <div className="flex gap-1.5 mb-2">
                  {COLOR_OPTIONS.map((c) => (
                    <button key={c} onClick={() => setPendingColor(c)}
                      className={`w-6 h-6 rounded-full border-2 transition-transform ${c === 'yellow' ? 'bg-os-amber/25' : c === 'green' ? 'bg-os-green/25' : c === 'red' ? 'bg-destructive/25' : 'bg-os-accent/30'} ${pendingColor === c ? 'border-muted-foreground scale-110' : 'border-transparent'}`} />
                  ))}
                </div>
                <TextArea size="sm" autoFocus rows={3} value={pendingComment}
                  onChange={(e) => setPendingComment(e.target.value)}
                  placeholder="Add a comment... (optional)"
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSave(); if (e.key === 'Escape') setPopover(null) }}
                />
                <div className="flex gap-2 mt-2">
                  <Button variant="primary" className="flex-1" onClick={handleSave}>
                    {popover.annotationId ? 'Update' : 'Highlight'}
                  </Button>
                  {popover.annotationId && (
                    <button onClick={() => void handleDelete()} className="text-xs font-medium text-destructive hover:text-destructive/80 px-2">Remove</button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground/70 mt-1.5 text-center">⌘↵ to save · Esc to cancel</p>
              </>
            )}
          </div>
        </FloatingPortal>
      )}
    </div>
  )
}

// Shape of the application as returned by the reviewer.application.$id loader.
// On Fellowship cycles, `challengeVersion` is null and the domain is loaded
// directly via the `domain` relation instead. `description` fields must be
// loader-normalized block JSON (ensureBlocks) — published ChallengeVersion
// rows are immutable, so hosts convert legacy ProseMirror on read.
export interface ApplicationViewerProps {
  application: {
    answers: unknown
    generalChallengeVersion: { id?: string; questions: unknown; description?: unknown } | null
    domainApplications: Array<{
      id: string
      answers: unknown
      challengeVersion?: {
        questions: unknown
        description?: unknown
        domain?: { name: string; displayName?: string }
        challenge?: { name: string }
      } | null
      domain?: { name: string; displayName?: string } | null
      // Set when this DA reuses a waitlisted application (loadContinuedInterestView).
      continuedInterest?: {
        fromCycleName: string
        questions: unknown
        answers: unknown
      } | null
    }>
  }
  questionLabels: Record<string, string>
  referenceLabels?: Record<string, string>
  initialAnnotations?: object[]
  onAnnotationsChange?: (annotations: object[]) => void
  // Read-only mode: render annotations but disallow creating / editing /
  // deleting them. Used to display another reviewer's review.
  readOnly?: boolean
}

export function answerShown(
  question: Question | undefined,
  value: unknown,
  referenceLabels?: Record<string, string>,
): string {
  if (question?.type !== 'reference') return answerText(value)
  const ids = Array.isArray(value) ? value.map(String) : [answerText(value)]
  return ids.map((id) => referenceLabels?.[id] ?? id).join(', ')
}

function buildQuestionMap(questions: Question[]): Record<string, Question> {
  const map: Record<string, Question> = {}
  for (const q of questions) map[q.key] = q
  return map
}

// Every question that was asked, in form order (so a draft shows the blanks
// too), then any saved answers whose question is no longer on the form.
export function answerEntries(
  questions: Question[],
  answers: Record<string, unknown>,
): Array<[string, unknown]> {
  const real = questions.filter((q) => !isLayoutOnly(q.type))
  const known = new Set(real.map((q) => q.key))
  const shown = new Set(visibleQuestions(real, answers).map((q) => q.key))
  return [
    ...real.filter((q) => shown.has(q.key)).map((q): [string, unknown] => [q.key, answers[q.key]]),
    ...Object.entries(answers).filter(([key]) => !known.has(key)),
  ]
}

export function ApplicationViewer({ application, questionLabels, referenceLabels, initialAnnotations, onAnnotationsChange, readOnly = false }: ApplicationViewerProps) {
  const [annotations, setAnnotations] = useState<Annotation[]>((initialAnnotations as Annotation[]) ?? [])

  // Re-sync when the parent swaps the annotation set (e.g. selecting a
  // different reviewer's review in the read-only viewer).
  useEffect(() => {
    setAnnotations((initialAnnotations as Annotation[]) ?? [])
  }, [initialAnnotations])

  const addAnnotation = (ann: Omit<Annotation, 'id'>) => {
    setAnnotations((prev) => {
      const next = [...prev, { ...ann, id: `ann-${Date.now()}` }]
      onAnnotationsChange?.(next)
      return next
    })
  }

  const updateAnnotation = (id: string, updates: Partial<Annotation>) => {
    setAnnotations((prev) => {
      const next = prev.map((a) => (a.id === id ? { ...a, ...updates } : a))
      onAnnotationsChange?.(next)
      return next
    })
  }

  const deleteAnnotation = (id: string) => {
    setAnnotations((prev) => {
      const next = prev.filter((a) => a.id !== id)
      onAnnotationsChange?.(next)
      return next
    })
  }

  const fieldProps = { annotations, onAddAnnotation: addAnnotation, onUpdateAnnotation: updateAnnotation, onDeleteAnnotation: deleteAnnotation, readOnly }

  const generalQuestions =
    (application.generalChallengeVersion?.questions as unknown as Question[] | undefined) ?? []
  const generalQuestionsByKey = buildQuestionMap(generalQuestions)

  return (
    <div className="space-y-6">
      {/* General answers */}
      <div className={CARD}>
        <div className={CARD_HEADER}>
          <h2 className={CARD_TITLE}>General information</h2>
        </div>
        <div className="px-6 pb-6 pt-3 space-y-6">
          {!isEmptyBlocks(application.generalChallengeVersion?.description) && (
            <div className="rounded-os-item bg-popover px-4 py-3 border border-border">
              <DocEditor
                key={application.generalChallengeVersion?.id ?? 'general'}
                features="notes"
                density="compact"
                editable={false}
                initialContent={application.generalChallengeVersion!.description}
              />
            </div>
          )}
          {answerEntries(generalQuestions, (application.answers ?? {}) as Record<string, unknown>).map(([key, value]) => {
            const question = generalQuestionsByKey[key]
            const label = question?.data.label ?? questionLabels[key] ?? key
            return (
              <div key={key}>
                <h3 className="text-sm font-medium text-muted-foreground mb-1.5">{label}</h3>
                {value == null || value === '' ? (
                  <span className="text-muted-foreground">{BLANK_ANSWER}</span>
                ) : question && NON_ANNOTATABLE_TYPES.includes(question.type) ? (
                  <AnswerDisplay question={question} answer={answerShown(question, value, referenceLabels)} />
                ) : (
                  <AnnotatableField fieldKey={key} value={answerShown(question, value, referenceLabels)} {...fieldProps} />
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Domain challenge answers */}
      {application.domainApplications.map((dapp) => {
        const cv = dapp.challengeVersion
        const directDomain = dapp.domain
        const domainName = cv?.domain?.displayName ?? cv?.domain?.name ?? directDomain?.displayName ?? directDomain?.name ?? 'Domain'
        const ci = dapp.continuedInterest
        const ciQuestions = (ci?.questions as unknown as Question[] | undefined) ?? []
        const ciQuestionsByKey = buildQuestionMap(ciQuestions)
        // Below the application it was filed on top of.
        const continuedInterestCard = ci && (
          <div key={`${dapp.id}:continued`} className={CARD}>
            <div className={CARD_HEADER}>
              <h2 className={CARD_TITLE}>{domainName} continued interest</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Reusing the application waitlisted in {ci.fromCycleName}.
              </p>
            </div>
            <div className="px-6 pb-6 pt-3 space-y-6">
              {answerEntries(ciQuestions, (ci.answers ?? {}) as Record<string, unknown>).map(([key, value]) => {
                const question = ciQuestionsByKey[key]
                return (
                  <div key={key}>
                    <h3 className="text-sm font-medium text-muted-foreground mb-1.5">{question?.data.label ?? key}</h3>
                    {value == null || value === '' ? (
                      <span className="text-muted-foreground">{BLANK_ANSWER}</span>
                    ) : question && NON_ANNOTATABLE_TYPES.includes(question.type) ? (
                      <AnswerDisplay question={question} answer={answerShown(question, value, referenceLabels)} />
                    ) : (
                      <AnnotatableField fieldKey={`${dapp.id}:continued:${key}`} value={answerShown(question, value, referenceLabels)} {...fieldProps} />
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )
        if (!cv) {
          // Fellowship domain selection — no challenge content to render.
          return (
            <Fragment key={dapp.id}>
              <div className={CARD}>
                <div className={cn(CARD_HEADER, 'pb-5')}>
                  <h2 className={CARD_TITLE}>{domainName}</h2>
                  <p className="text-sm text-muted-foreground mt-1">Target domain. This cycle has no challenge.</p>
                </div>
              </div>
              {continuedInterestCard}
            </Fragment>
          )
        }
        const challengeQuestions = (cv.questions as unknown as Question[] | undefined) ?? []
        const challengeQuestionsByKey = buildQuestionMap(challengeQuestions)
        return (
          <Fragment key={dapp.id}>
          <div className={CARD}>
            <div className={CARD_HEADER}>
              <h2 className={CARD_TITLE}>{domainName} challenge</h2>
            </div>
            <div className="px-6 pb-6 pt-3 space-y-6">
              {!isEmptyBlocks(cv.description) && (
                <div className="rounded-os-item bg-popover px-4 py-3 border border-border">
                  <DocEditor
                    key={dapp.id}
                    features="notes"
                    density="compact"
                    editable={false}
                    initialContent={cv.description}
                  />
                </div>
              )}
              {answerEntries(challengeQuestions, (dapp.answers ?? {}) as Record<string, unknown>).map(([key, value]) => {
                const question = challengeQuestionsByKey[key]
                const label = question?.data.label ?? questionLabels[key] ?? key
                return (
                  <div key={key}>
                    <h3 className="text-sm font-medium text-muted-foreground mb-1.5">{label}</h3>
                    {value == null || value === '' ? (
                      <span className="text-muted-foreground">{BLANK_ANSWER}</span>
                    ) : question && NON_ANNOTATABLE_TYPES.includes(question.type) ? (
                      <AnswerDisplay question={question} answer={answerShown(question, value, referenceLabels)} />
                    ) : (
                      <AnnotatableField fieldKey={`${dapp.id}:${key}`} value={answerShown(question, value, referenceLabels)} {...fieldProps} />
                    )}
                  </div>
                )
              })}
            </div>
          </div>
          {continuedInterestCard}
          </Fragment>
        )
      })}
    </div>
  )
}
