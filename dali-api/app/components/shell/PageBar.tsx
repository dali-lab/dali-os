import type { ReactNode } from 'react'
import { AppWindow, Link as LinkIcon, Star, StarOff, type LucideIcon } from 'lucide-react'
import { Tooltip } from '~/components/ui/floating'
import { AreaTile } from '~/components/shell/AreaTile'
import { OverflowMenu } from '~/components/shell/OverflowMenu'
import type { PageMenuItems } from '~/components/shell/page-menu'
import { cn } from '~/lib/cn'
import { COPY_LINK_SHORTCUT, FAVORITE_SHORTCUT } from '~/lib/shortcuts'
import { HelpButton } from '~/components/help/HelpButton'
import { type Crumb, PageBarTrail, useDocumentTitle, usePageTrail } from '~/components/Breadcrumbs'
import { TablessHistoryNav } from '~/components/TablessHistoryNav'
import { usePageBarTargetSetters, usePageBarTitle } from '~/components/shell/page-bar-slot'
import { renameItem } from '~/components/shell/PageBarTitleCrumb'
import { pageBarCrumbs } from '~/components/shell/page-bar-model'
import type { FeatureFlagMap } from '~/lib/feature-flags'
import type { RoleFlags } from '~/lib/nav-areas'
import { AskButton } from '~/ask/components/AskButton'
import { UNSAFE_DataRouterStateContext, UNSAFE_LocationContext, UNSAFE_RouteContext, useLocation } from 'react-router'
import { useDisplayedTab } from '~/components/shell/displayed-tab'
import { useIsBrowserDesktopCandidate } from '~/lib/desktop-candidate'
import { useOpenCurrentPageInDesktop } from '~/components/shell/useOpenCurrentPageInDesktop'
import { RecordingPill } from '~/components/meeting-recorder/RecordingPill'
import { useIsMobile } from '~/hooks/useIsMobile'
import { iconButtonClass } from '~/components/ui/IconButton'

export const PAGE_BAR_BUTTON = iconButtonClass('md')

export type PageStar = {
  favorited: boolean
  inSidebar: boolean
  canToggle: boolean
  toggle: () => Promise<void>
}

export function starLabels(star: Pick<PageStar, 'favorited' | 'inSidebar'>) {
  const action = star.favorited ? 'Remove this page from favorites' : 'Add this page to favorites'
  return { tooltip: star.inSidebar ? 'Already in the sidebar' : action, aria: action }
}

/** Renders its children against the kept tab on screen while the router is still loading that tab's location. */
function DisplayedPage({ children }: { children: ReactNode }) {
  const displayed = useDisplayedTab()
  if (!displayed) return <>{children}</>
  return (
    <UNSAFE_DataRouterStateContext.Provider value={displayed.data}>
      <UNSAFE_LocationContext.Provider value={displayed.location}>
        <UNSAFE_RouteContext.Provider value={displayed.route}>{children}</UNSAFE_RouteContext.Provider>
      </UNSAFE_LocationContext.Provider>
    </UNSAFE_DataRouterStateContext.Provider>
  )
}

/** Whose nav the trail follows: the shell's resolved flags and roles. */
export type PageBarNav = {
  flags: Partial<FeatureFlagMap>
  roles: Pick<RoleFlags, 'hasAlumniView' | 'isNewMember'>
}

function PageBarCrumbs({ nav }: { nav?: PageBarNav }) {
  const displayed = useDisplayedTab()
  const trail = usePageTrail()
  const documentTitle = useDocumentTitle()
  const { pathname, search } = useLocation()
  const crumbs = pageBarCrumbs({
    path: pathname + search,
    trail: trail?.crumbs ?? [],
    title: displayed ? displayed.label : documentTitle,
    flags: nav?.flags,
    roles: nav?.roles,
  })
  return <PageBarTrail crumbs={crumbs} />
}

function PageBarTrailAction() {
  return <>{usePageTrail()?.action}</>
}

export function PageBar({
  tabs,
  leading,
  areaKey,
  icon,
  star,
  onCopyLink,
  nav,
  crumbs,
}: {
  tabs: boolean
  leading?: ReactNode
  /** The page's section, shown as its tile beside the breadcrumb. */
  areaKey?: string
  /** Overrides the area's glyph; with no areaKey the tile wears the default tone. */
  icon?: LucideIcon
  /** Left out for people outside the lab, who have no favorites, Help panel or Ask. */
  star?: PageStar
  onCopyLink?: () => void
  nav?: PageBarNav
  /** The trail itself, where the member nav doesn't apply. */
  crumbs?: Crumb[]
}) {
  const { statusRef, actionsRef, presenceRef } = usePageBarTargetSetters()
  const labels = star && starLabels(star)
  const browserDesktop = useIsBrowserDesktopCandidate()
  const openInApp = useOpenCurrentPageInDesktop()
  const narrow = useIsMobile()
  const title = usePageBarTitle()
  const shellItems: PageMenuItems = [
    renameItem(title),
    onCopyLink && { group: 'link', key: 'copy-link', label: 'Copy link', icon: LinkIcon, shortcut: COPY_LINK_SHORTCUT, onSelect: onCopyLink },
    star && browserDesktop && { group: 'link', key: 'open-in-app', label: 'Open in desktop app', icon: AppWindow, onSelect: openInApp },
    narrow && star?.canToggle && {
      group: 'link',
      key: 'favorite',
      label: star.favorited ? 'Remove from favorites' : 'Add to favorites',
      icon: star.favorited ? StarOff : Star,
      onSelect: () => void star.toggle(),
    },
  ]

  return (
    <div
      data-page-bar=""
      data-panel-avoid=""
      className={cn(
        // Without the tab strip the bar is taller for air at the window edge;
        // content stays centered so the divider gap matches the top gap.
        'flex shrink-0 items-center justify-between gap-3 border-b border-border bg-background pl-5 pr-3',
        tabs ? 'h-os-pagebar' : 'h-[54px]',
      )}
    >
      <div
        className={cn(
          'flex min-w-0 items-center gap-2.5 max-md:min-w-[40%] max-md:shrink-[999]',
          // An editor on a phone needs the room for Publish, so only the thing's name stays.
          'max-md:has-[[data-editor-bar]]:min-w-0 max-md:has-[[data-editor-bar]]:[&_[data-crumb=parent]]:hidden max-md:has-[[data-editor-bar]]:[&_[data-crumb-separator]]:hidden',
        )}
      >
        {leading}
        {/* Pull the ‹ › group toward the edge so its slack (the icons sit
            inset inside 32px hit areas) doesn't read as extra left padding;
            empty:ml-0 keeps the trail in place when the nav doesn't render. */}
        <div className="-ml-2 hidden empty:ml-0 md:block">
          <TablessHistoryNav tabs={tabs} />
        </div>
        {(areaKey || icon) && <AreaTile areaKey={areaKey ?? 'default'} size={22} icon={icon} />}
        <DisplayedPage>
          {crumbs ? <PageBarTrail crumbs={crumbs} /> : <PageBarCrumbs nav={nav} />}
        </DisplayedPage>
        <div ref={statusRef} className="flex shrink-0 items-center empty:hidden" />
      </div>
      <div className="flex shrink-0 items-center gap-0.5 max-md:min-w-0 max-md:shrink">
        <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto no-scrollbar md:contents">
          {star && <RecordingPill />}
          <div ref={actionsRef} className="flex items-center gap-1 empty:hidden" />
          <div ref={presenceRef} className="flex items-center empty:hidden" />
          {star && labels && (
            <>
          <DisplayedPage>
            <PageBarTrailAction />
            <HelpButton />
          </DisplayedPage>
          <AskButton />
          <Tooltip content={`${labels.tooltip} · ${FAVORITE_SHORTCUT}`}>
            <button
              type="button"
              disabled={!star.canToggle}
              onClick={() => void star.toggle()}
              aria-label={labels.aria}
              aria-pressed={star.favorited}
              className={cn(PAGE_BAR_BUTTON, 'max-md:hidden', star.favorited && 'text-os-accent-ink')}
            >
              <Star className={cn('size-icon-lg', star.favorited && 'fill-current')} />
            </button>
          </Tooltip>
            </>
          )}
        </div>
        <OverflowMenu shellItems={shellItems} />
      </div>
    </div>
  )
}
