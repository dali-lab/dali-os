import type { ReactNode } from 'react'
import { CornerDownRight, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { InfoBody } from '~/components/form-builder/info-body'
import { OPTION_TYPES, questionKind } from '~/components/form-builder/question-types'
import { QuestionSourceNote } from '~/components/form-builder/QuestionSourceNote'
import { IconButton } from '~/components/ui/IconButton'
import { Menu, MenuItem } from '~/components/ui/floating'
import { cn } from '~/lib/cn'
import type { Question } from '~/types'

export const QUESTION_CARD = 'rounded-os-card border border-border bg-card p-4'

/** Steps a question in under the one that decides whether it shows. */
export function QuestionIndent({ depth, children }: { depth: number; children: ReactNode }) {
  if (depth === 0) return <div className="relative">{children}</div>
  return (
    <div className="relative" style={{ marginLeft: depth * 32 }}>
      <CornerDownRight aria-hidden className="absolute -left-7 top-4 size-icon-lg text-os-accent-ink" />
      {children}
    </div>
  )
}

function limits({ type, data }: Question): string | null {
  if (type === 'scale' && (data.scaleLow || data.scaleHigh)) return `1 to 5: ${[data.scaleLow, data.scaleHigh].filter(Boolean).join(' to ')}`
  if (type === 'number') return [data.min !== undefined && `Min ${data.min}`, data.max !== undefined && `Max ${data.max}`].filter(Boolean).join(', ') || null
  if (type === 'file' && data.accept) return `Accepts: ${data.accept}`
  return null
}

function Choices({ question }: { question: Question }) {
  const mark =
    question.type === 'radio' ? 'rounded-full' : question.type === 'checkbox' ? 'rounded-md' : null
  return (
    <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
      {[...(question.data.options ?? []), ...(question.data.allowOther ? ['Other'] : [])].map((option) => (
        <li key={option} className="flex items-center gap-2 text-sm text-foreground">
          {mark && <span aria-hidden className={cn('size-icon shrink-0 border border-os-muted', mark)} />}
          {option}
        </li>
      ))}
    </ul>
  )
}

/** One question as the form's author sees it, in the editor and in a saved version. */
export function QuestionCard({
  question,
  number,
  handle,
  showIf,
  problem,
  onEdit,
  onRemove,
}: {
  question: Question
  /** Left out for a text block or a page break. */
  number?: number
  /** The grip that moves it. */
  handle?: ReactNode
  /** "1 is Yes": when it shows. */
  showIf?: string | null
  problem?: string
  onEdit: () => void
  onRemove: () => void
}) {
  const layout = question.type === 'info' || question.type === 'pageBreak'
  const label = question.data.label || (question.type === 'pageBreak' ? 'Page break' : question.type === 'info' ? 'Text block' : 'Untitled question')
  const limit = limits(question)
  return (
    <div
      onClick={onEdit}
      className={cn(QUESTION_CARD, 'cursor-pointer transition-colors hover:border-os-container-hi', layout && 'border-dashed')}
    >
      <div className="flex flex-wrap items-start gap-x-2">
        {handle}
        {number !== undefined && <span className="min-w-4 py-1 text-sm tabular-nums text-os-muted">{number}</span>}
        <h4 className="flex min-w-0 flex-1">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onEdit()
            }}
            className={cn('py-0.5 text-left text-base font-bold', question.data.label ? 'text-foreground' : 'text-muted-foreground')}
          >
            {label}
          </button>
        </h4>
        {(number !== undefined || question.data.label) && (
          <span className="py-1 text-sm text-os-muted max-md:order-last max-md:basis-full">{questionKind(question)}</span>
        )}
        <span onClick={(e) => e.stopPropagation()}>
          <Menu ariaLabel={`Actions for ${label}`} trigger={<IconButton label={`Actions for ${label}`} tooltip="More" icon={MoreHorizontal} />}>
            <MenuItem icon={<Pencil className="size-icon" />} onSelect={onEdit}>
              Edit
            </MenuItem>
            <MenuItem icon={<Trash2 className="size-icon" />} destructive onSelect={onRemove}>
              Remove
            </MenuItem>
          </Menu>
        </span>
      </div>
      {question.type === 'info' && (
        <div className="text-sm text-muted-foreground">
          <InfoBody body={question.data.body} />
        </div>
      )}
      {question.data.description && <p className="mt-1 text-sm text-muted-foreground">{question.data.description}</p>}
      {showIf && <p className="mt-1 text-sm text-os-accent-ink">Shown when {showIf}</p>}
      <QuestionSourceNote question={question} />
      {problem && <p className="mt-1 text-sm text-os-amber">{problem}</p>}
      {OPTION_TYPES.includes(question.type) && question.data.options && <Choices question={question} />}
      {limit && <p className="mt-1 text-sm text-muted-foreground">{limit}</p>}
    </div>
  )
}
