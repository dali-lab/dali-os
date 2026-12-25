import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Bell, Home, Menu, PanelLeft, Search, Settings, X } from 'lucide-react'
import { Tooltip } from '~/components/ui/floating'
import { userInitials } from '~/lib/display'
import { useAttentionFeed } from '~/components/NotificationBell'
import { TasksDrawer, attentionTotal } from '~/components/AttentionPanel'
import { CommandPalette } from '~/components/CommandPalette'
import { useShellNav } from '~/components/shell-nav'
import { useCopyPageLink } from '~/components/shell/useCopyPageLink'
import { useOsShellRoot } from '~/lib/os-shell'
import { AccountAvatar } from '~/components/shell/AccountMenu'
import { PageBar } from '~/components/shell/PageBar'
import { PageBarSlotProvider } from '~/components/shell/page-bar-slot'
import { Rail } from '~/components/shell/Rail'
import { RailEdgeHandle } from '~/components/shell/RailEdgeHandle'
import { areaInk, areaTint, areaToneVars, type NavArea } from '~/lib/nav-areas'
import { PORTAL_NAV, isPortalNavActive, type PortalNavItem } from '~/lib/portal-nav'
import { ImpersonationBanner } from '~/components/ImpersonationBanner'
import { cn } from '~/lib/cn'
import { useHandleTrail } from '~/components/Breadcrumbs'
import { readStorage, writeStorage } from '~/lib/safe-storage'
import { TOGGLE_SIDEBAR_SHORTCUT } from '~/lib/shortcuts'
import { useToggleSidebarShortcut } from '~/components/shell/useToggleSidebarShortcut'
import { Z } from '~/components/ui/z'

/* The shell for people outside the lab: applicants and partners. It is the
   member shell's own rail and page bar with one flat list of rows. */

const PORTAL_AREA = 'projects'
const SIDEBAR_COLLAPSED_KEY = 'dali:sidebar:collapsed'

interface LayoutPortalOSProps {
  user: { email: string; firstName?: string; lastName?: string }
  photoUrl?: string | null
  /** The routed page fills the shell's main column rather than growing past
   *  it (see `handle.fitViewport` — the calendar's hour grid). */
  fitViewport?: boolean
  /** An admin is impersonating this account — show the exit banner so they are
   *  never stranded in a non-member shell. */
  impersonating?: boolean
  impersonationAllowsWrites?: boolean
  /** The rail's rows. Defaults to the applicant portal's four surfaces; the
   *  partner shell passes its own (Home + one row per project). */
  nav?: PortalNavItem[]
  /** Where the wordmark buttons and the home row point. */
  homeHref?: string
  /** Where the account menu's Settings row points. */
  settingsHref?: string
  /** A second identity line under the user's name in the rail foot — the
   *  partner's org name. Applicant portal has none. */
  subtitle?: string | null
  /** What the bar says when no page names itself, such as an error. */
  fallbackTitle?: string
  children: React.ReactNode
}

export function LayoutPortalOS({
  user,
  photoUrl,
  fitViewport = false,
  impersonating = false,
  impersonationAllowsWrites = false,
  nav = PORTAL_NAV,
  homeHref = '/portal',
  settingsHref = '/portal/settings',
  subtitle = null,
  fallbackTitle,
  children,
}: LayoutPortalOSProps) {
  const location = useLocation()
  const path = location.pathname + location.search
  useOsShellRoot(true)

  const { paletteOpen, setPaletteOpen, openInWorkspace, openFromPalette, tabClickProps } =
    useShellNav()

  const [railHidden, setRailHidden] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  useEffect(() => {
    setRailHidden(readStorage(SIDEBAR_COLLAPSED_KEY) === '1')
  }, [])

  useEffect(() => setMobileNavOpen(false), [path])

  const toggleRail = () => {
    setRailHidden((prev) => {
      const next = !prev
      writeStorage(SIDEBAR_COLLAPSED_KEY, next ? '1' : null)
      return next
    })
  }
  useToggleSidebarShortcut(true, toggleRail)
  const copyPageLink = useCopyPageLink()

  const initials = userInitials(user)
  const paletteNav = useMemo(
    () => [...nav, { label: 'Settings', href: settingsHref, icon: Settings }],
    [nav, settingsHref],
  )
  const { tasks: openTasks, items: feedItems, projectTasks, totals: feedTotals } = useAttentionFeed()
  const handleTrail = useHandleTrail()
  const taskCount = attentionTotal(openTasks, feedItems, projectTasks, feedTotals)

  /* ---------------- Tasks drawer (bell, top bar) ---------------- */
  const [bellOpen, setBellOpen] = useState(false)
  const closeBellPanel = useCallback(() => setBellOpen(false), [])

  const activeItem = nav.find((item) => isPortalNavActive(path, item, homeHref))
  const pageLabel = fallbackTitle ?? activeItem?.label ?? (location.pathname === settingsHref ? 'Settings' : null)
  const crumbTrail = handleTrail ?? (pageLabel ? [{ label: pageLabel }] : [])
  const area: NavArea = { key: PORTAL_AREA, label: 'Portal', icon: Home, hubPath: homeHref, subtabs: [] }

  const renderRail = (hideable: boolean) => (
    <Rail
      userName={[user.firstName, user.lastName].filter(Boolean).join(' ') || user.email}
      subtitle={subtitle}
      initials={initials}
      photoUrl={photoUrl}
      path={path}
      navFlags={{}}
      hasAlumniView
      home={{ label: 'Home', href: homeHref, icon: Home }}
      pinned={[]}
      tabClickProps={tabClickProps}
      emailUnread={0}
      taskCount={taskCount}
      bellOpen={bellOpen}
      onToggleBell={() => setBellOpen((o) => !o)}
      onOpenSearch={() => setPaletteOpen(true)}
      onHideRail={hideable ? toggleRail : undefined}
      animated={hideable}
      favorites={[]}
      favoritesActiveHref={null}
      areas={[area]}
      activeArea={area}
      activeSubtabs={nav}
      activeHref={activeItem?.href}
      onSelectArea={() => {}}
      userMenuItems={[{ url: settingsHref, label: 'Settings', icon: Settings }]}
      topInset
    />
  )

  const railToggle = (
    <Tooltip content={`Show sidebar · ${TOGGLE_SIDEBAR_SHORTCUT}`}>
      <button
        type="button"
        onClick={toggleRail}
        aria-label="Show sidebar"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-os-hover hover:text-foreground"
      >
        <PanelLeft className="size-icon-lg" aria-hidden />
      </button>
    </Tooltip>
  )

  return (
    <div
      style={
        {
          '--area-tint': areaTint(PORTAL_AREA),
          '--area-ink': areaInk(PORTAL_AREA),
          ...areaToneVars(PORTAL_AREA),
        } as React.CSSProperties
      }
      className={cn(
        'os-shell flex min-h-screen min-h-dvh flex-col bg-background pt-os-topbar text-foreground md:flex-row md:pt-0',
        // A *definite* height, not just a floor, so a `fitViewport` page's own
        // scrollports do the scrolling instead of the window. Desktop only —
        // below `md` the shell goes mobile and those pages fall back to page
        // scroll, where capping would clip them.
        fitViewport && 'md:h-dvh md:overflow-hidden',
      )}
    >
      {!railHidden && (
        <aside className={`fixed inset-y-0 left-0 ${Z.shell} hidden w-[264px] flex-col border-r border-border bg-os-nav md:flex`}>
          <div className="os-rail-scale h-full">{renderRail(true)}</div>
          <RailEdgeHandle onToggle={toggleRail} />
        </aside>
      )}

      {/* Mobile top bar */}
      <div className={`os-nav-edge-b fixed inset-x-0 top-0 ${Z.shell} flex h-os-topbar items-center justify-between bg-os-nav px-4 md:hidden`}>
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="-ml-1.5 inline-flex items-center justify-center p-1.5 text-muted-foreground hover:text-foreground touch:min-h-[40px] touch:min-w-[40px]"
            aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileNavOpen}
            aria-controls="os-portal-mobile-nav"
            onClick={() => setMobileNavOpen((v) => !v)}
          >
            {mobileNavOpen ? <X className="size-icon-lg" /> : <Menu className="size-icon-lg" />}
          </button>
          <button
            type="button"
            {...tabClickProps({ url: homeHref, label: 'Home' })}
            className="font-os-logo text-lg font-semibold text-os-accent-ink"
          >
            dali.os
          </button>
        </div>
        <div className="flex items-center gap-3 touch:gap-1">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="inline-flex items-center justify-center p-1.5 text-muted-foreground hover:text-foreground touch:min-h-[40px] touch:min-w-[40px]"
            aria-label="Search"
            title="Search (⌘K)"
          >
            <Search className="size-icon-lg" />
          </button>
          <button
            type="button"
            onClick={() => setBellOpen((o) => !o)}
            aria-haspopup="dialog"
            aria-expanded={bellOpen}
            aria-label={`Notifications, ${taskCount} need${taskCount === 1 ? 's' : ''} your attention`}
            className="relative inline-flex items-center justify-center p-1.5 text-muted-foreground hover:text-foreground touch:min-h-[40px] touch:min-w-[40px]"
          >
            <Bell className="size-icon-lg" />
            {taskCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-os-accent px-1 text-[10px] font-bold text-os-on-accent">
                {taskCount > 9 ? '9+' : taskCount}
              </span>
            )}
          </button>
          <Link to={settingsHref} aria-label="Settings" className="flex items-center">
            <AccountAvatar photoUrl={photoUrl} initials={initials} />
          </Link>
        </div>
      </div>

      {mobileNavOpen && (
        <>
          <div
            className={`fixed inset-0 ${Z.chrome} bg-os-overlay md:hidden`}
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside
            id="os-portal-mobile-nav"
            className={`os-nav-edge-r fixed inset-y-0 left-0 ${Z.chromeTop} flex w-[276px] flex-col bg-os-nav shadow-xl md:hidden`}
          >
            <div className="os-rail-scale h-full">{renderRail(false)}</div>
          </aside>
        </>
      )}

      <PageBarSlotProvider>
      <main
        className={cn(
          'flex min-w-0 flex-1 flex-col transition-[padding] duration-slide',
          fitViewport && 'min-h-0',
          !railHidden && 'md:pl-[264px]',
        )}
      >
        {impersonating && (
          <ImpersonationBanner allowsWrites={impersonationAllowsWrites}
            userName={`${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email}
          />
        )}
        <div className={`sticky top-os-topbar ${Z.shell} shrink-0 bg-background md:top-0`}>
          <PageBar
            tabs={false}
            leading={railHidden ? railToggle : undefined}
            areaKey={PORTAL_AREA}
            icon={activeItem?.icon ?? (location.pathname === settingsHref ? Settings : Home)}
            crumbs={crumbTrail}
            onCopyLink={() => void copyPageLink()}
          />
        </div>
        {/* No "See all": the full history lives at /notifications, a member route. */}
        <TasksDrawer
          open={bellOpen}
          onClose={closeBellPanel}
          tasks={openTasks}
          notifications={feedItems}
          projectTasks={projectTasks}
          totals={feedTotals}
          allTasksLink={false}
          singleFeed
          title="Notifications"
          onOpen={(url, label) => {
            closeBellPanel()
            openInWorkspace({ url, label })
          }}
        />
        {/* Portal pages pad themselves; a `fitViewport` page (the calendar) is
            written for the member shell, which supplies this gutter for it. */}
        <div
          className={cn(
            'flex flex-1 flex-col overflow-x-hidden',
            fitViewport && 'min-h-0 px-4 pb-3 pt-3 sm:px-5 lg:pt-4',
          )}
        >
          {children}
        </div>
      </main>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        focusMode={false}
        portalNav={paletteNav}
        searchEndpoint="/api/portal/search"
        onCopyLink={() => void copyPageLink()}
        onOpen={openFromPalette}
      />
      </PageBarSlotProvider>
    </div>
  )
}
