import { useState } from 'react'
import { Link, useRevalidator } from 'react-router'
import type { DragEndEvent } from '@dnd-kit/core'
import { KanbanBoard, type KanbanColumn } from '~/components/board/KanbanBoard'
import { BOARD_CARD_CLASS } from '~/components/board/column'
import { cn } from '~/lib/cn'
import { Pill } from '~/components/ui/Pill'
import { RECOMMENDATION_TONES, REVIEW_STATUS_TONES } from '~/hiring/lib/labels'
import { CheckCircle } from 'lucide-react'
import { getReviewStatus, type ReviewStatus } from '~/hiring/lib/review-status'
import { buttonClasses } from '~/components/ui/Button'
import { ApplicantEngagementChip } from '~/hiring/components/ApplicantEmailPanel'
import type { EngagementSummary } from '~/hiring/lib/email-engagement.server'

// My work → Reviews: the reviewer's assigned written applications across every
// cycle they review on, bucketed by the shared status helper so this view and
// the domain-lead pills agree on what counts as "in progress" vs "not started".
export function ReviewsView({
  reviews,
  showCycle,
  emailEngagement,
}: {
  /** Every review the viewer is assigned, across cycles; each has `cycleName`. */
  reviews: any[]
  /** The viewer reviews on several cycles, so cards say which one. */
  showCycle: boolean
  emailEngagement: Record<string, EngagementSummary>
}) {
  const revalidator = useRevalidator()
  const [error, setError] = useState<string | null>(null)

  if (reviews.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        You don't have any assigned applications yet. You'll see them here
        once your Domain Lead assigns reviewers.
      </p>
    )
  }

  // Only a submitted review moves by drag: pulling it back out unsubmits it.
  // Submitting goes through the review page, which checks the review is
  // complete (the submit API doesn't), and Pending vs In Progress follows from
  // whether the review has any content, so neither is a drag.
  async function handleDragEnd(event: DragEndEvent) {
    const to = event.over?.id
    const from = (event.active.data.current as { status?: ReviewStatus } | undefined)?.status
    if (!to || to === from) return
    setError(null)
    if (from !== 'submitted') return
    const res = await fetch(`/api/hiring/reviews/${event.active.id}/unsubmit`, {
      method: 'POST',
      credentials: 'include',
    })
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string }
      setError(body.error ?? "Couldn't reopen that review.")
      return
    }
    revalidator.revalidate()
  }

  const columns: KanbanColumn<any>[] = COLUMNS.map((col) => {
    const cards = reviews.filter((r) => getReviewStatus(r) === col.status)
    return {
      id: col.status,
      title: col.label,
      meaning: REVIEW_STATUS_TONES[col.status],
      cards,
      className: 'w-full min-h-[300px] md:flex-1',
      listClassName: 'flex flex-1 flex-col gap-2 p-2',
      renderEmpty: () => <p className="py-6 text-center text-sm text-muted-foreground">{col.empty}</p>,
    }
  })

  return (
    <KanbanBoard
      id="my-reviews"
      columns={columns}
      getCardId={(r) => r.id}
      getCardData={(r) => ({ status: getReviewStatus(r) })}
      draggable
      onDragEnd={handleDragEnd}
      error={error}
      emptyLabel="No reviews here"
      renderCard={(r, { isDragging, dragHandleProps }) => {
        const status = getReviewStatus(r)
        return (
          <div {...(status === 'submitted' ? dragHandleProps : {})} className={isDragging ? 'opacity-40' : undefined}>
            <ReviewCard
              review={r}
              status={status}
              cycleName={showCycle ? r.cycleName : undefined}
              engagement={emailEngagement[r.domainApplication?.application?.userId]}
            />
          </div>
        )
      }}
    />
  )
}

const COLUMNS: { status: ReviewStatus; label: string; empty: string }[] = [
  { status: 'notStarted', label: 'Pending', empty: 'No pending reviews' },
  { status: 'inProgress', label: 'In progress', empty: 'None in progress' },
  { status: 'submitted', label: 'Submitted', empty: 'No submitted reviews' },
]

const ACTION_LABEL: Record<ReviewStatus, string> = {
  notStarted: 'Start review',
  inProgress: 'Continue review',
  submitted: 'View review',
}

function ReviewCard({
  review,
  status,
  cycleName,
  engagement,
}: {
  review: any
  status: ReviewStatus
  cycleName?: string
  engagement?: EngagementSummary
}) {
  const da = review.domainApplication
  const user = da?.application?.user
  const domain = da?.domain ?? da?.challengeVersion?.domain
  const appId = da?.applicationId ?? da?.application?.id

  return (
    <div className={cn(BOARD_CARD_CLASS, "flex flex-col gap-2 p-3")}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate font-medium text-foreground">
            {user?.firstName ?? '?'} {user?.lastName ?? ''}
          </h4>
          <p className="text-xs text-muted-foreground">
            {domain?.name ?? 'Unknown domain'}
            {cycleName && <> · {cycleName}</>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <ApplicantEngagementChip summary={engagement} />
          {status === 'submitted' && <CheckCircle className="size-icon text-muted-foreground" aria-hidden />}
        </div>
      </div>
      {status === 'submitted' && review.overallRecommendation && (
        <span className="self-start">
          <Pill dot={RECOMMENDATION_TONES[review.overallRecommendation] ?? 'unset'}>
            {review.overallRecommendation}
          </Pill>
        </span>
      )}
      {appId && (
        <Link
          to={`/hiring/reviewer/application/${appId}`}
          className={buttonClasses(status === 'submitted' ? 'secondary' : 'primary', 'md', 'w-full')}
        >
          {ACTION_LABEL[status]}
        </Link>
      )}
    </div>
  )
}
