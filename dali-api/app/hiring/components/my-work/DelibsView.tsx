import { useMemo } from 'react'
import { useRevalidator } from 'react-router'
import { EyeOff, ListOrdered } from 'lucide-react'
import { Section } from '~/hiring/components/Section'
import { BOARD_CARD_CLASS, BOARD_COLUMN_CLASS, BOARD_HEADER_CLASS, ColumnTitle } from '~/components/board/column'
import { DELIBS_COLUMN_MEANING } from '~/hiring/lib/labels'
import { delibColumnLabel } from "~/hiring/lib/cycle-timeline"
import { cn } from '~/lib/cn'
import { Pill } from '~/components/ui/Pill'
import { ApplicantPanel, delibsOrder } from '~/hiring/components/delibs/ApplicantPanel'
import { useRecordPanel } from '~/components/side-panel/use-side-panel'
import { ApplicantEngagementChip } from '~/hiring/components/ApplicantEmailPanel'
import type { EngagementSummary } from '~/hiring/lib/email-engagement.server'
import { useEventStream } from '~/hooks/useEventStream'

// My work → Delibs: a live, read-only mirror of the domain lead's delibs
// boards for the reviewer's domains. Only offered while a session is live.
export function DelibsView({
  delibsSessions,
  delibsApplications,
  showCycle,
  emailEngagement,
}: {
  delibsSessions: any[]
  delibsApplications: any[]
  emailEngagement: Record<string, EngagementSummary>
  /** Sessions come from several cycles, so each board names its cycle. */
  showCycle: boolean
}) {
  const revalidator = useRevalidator()
  useEventStream(
    delibsSessions.map((s) => `/api/hiring/cycles/${s.applicationCycleId}/delibs/events`),
    () => revalidator.revalidate(),
  )

  const applicantPanel = useRecordPanel('applicant')
  const order = useMemo(() => {
    const session = delibsSessions.find((s) =>
      delibsOrder(s.columns, s.columnOrder ?? {}).includes(applicantPanel.id ?? ''),
    )
    return session ? delibsOrder(session.columns, session.columnOrder ?? {}) : []
  }, [delibsSessions, applicantPanel.id])

  // Lookup table of every domainApplication referenced in an active delibs
  // session, so we can render per-column cards from columnOrder.
  const delibsAppMap = new Map<string, any>()
  for (const da of delibsApplications) {
    delibsAppMap.set(da.id, da)
  }

  return (
    <>
      <Section
        title="Delibs view"
        icon={<ListOrdered className="size-icon text-os-accent-ink" />}
        badge={
          (delibsSessions?.length ?? 0) > 0 ? (
            <Pill dot="active">
              <EyeOff className="size-icon-sm" aria-hidden />
              Live · Read-only
            </Pill>
          ) : null
        }
      >
        {(delibsSessions?.length ?? 0) === 0 ? (
          <p className="text-sm text-muted-foreground">
            No active deliberations. Once your Domain Lead opens a delibs
            session, you'll see a live, read-only view of the buckets here.
          </p>
        ) : (
          <div className="space-y-8">
            {(delibsSessions as any[]).map((session: any) => (
              <DelibsSessionView
                key={session.id}
                session={session}
                showCycle={showCycle}
                appMap={delibsAppMap}
                emailEngagement={emailEngagement}
                onSelect={applicantPanel.open}
              />
            ))}
          </div>
        )}
      </Section>
      <ApplicantPanel order={order} />
    </>
  )
}

function DelibsSessionView({
  session,
  showCycle,
  appMap,
  emailEngagement,
  onSelect,
}: {
  session: any
  showCycle: boolean
  appMap: Map<string, any>
  emailEngagement: Record<string, EngagementSummary>
  onSelect: (domainApplicationId: string) => void
}) {
  const columnOrder = (session.columnOrder ?? {}) as Record<string, string[]>
  const columns: string[] = session.columns

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-foreground">
          {session.domain?.name ?? 'Domain'} · {session.roundLabel}
          {showCycle && <span className="font-normal text-muted-foreground"> · {session.cycleName}</span>}
        </h3>
      </div>
      <div
        className={`grid grid-cols-1 gap-4 ${columns.length >= 4 ? 'md:grid-cols-4' : columns.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}
      >
        {columns.map((col) => {
          const ids = columnOrder[col] ?? []
          return (
            <div key={col} className={cn(BOARD_COLUMN_CLASS, 'min-h-[160px]')}>
              <h4 className={BOARD_HEADER_CLASS}>
                <ColumnTitle meaning={DELIBS_COLUMN_MEANING[col] ?? 'unset'} count={ids.length}>
                  {delibColumnLabel(col)}
                </ColumnTitle>
              </h4>
              <div className="flex flex-1 flex-col gap-2 p-2">
                {ids.map((id, i) => {
                  const da = appMap.get(id)
                  const user = da?.application?.user
                  const label = user ? `${user.firstName} ${user.lastName}` : 'Applicant'
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onSelect(id)}
                      className={cn(BOARD_CARD_CLASS, 'flex w-full cursor-pointer items-center gap-2 p-3 text-left transition-colors hover:bg-os-card-hover')}
                    >
                      {col === 'Waitlist' && (
                        <span className="w-4 text-xs font-semibold text-muted-foreground">{i + 1}.</span>
                      )}
                      <span className="text-sm font-medium text-foreground">{label}</span>
                      <span className="ml-auto">
                        <ApplicantEngagementChip summary={emailEngagement[da?.application?.id]} />
                      </span>
                    </button>
                  )
                })}
                {ids.length === 0 && (
                  <p className="py-6 text-center text-sm text-muted-foreground">Empty</p>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

