import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { Bell, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search, Settings, X } from 'lucide-react'
import { Tooltip } from '~/components/ui/floating'
import { userInitials } from '~/lib/display'
import { useAttentionFeed } from '~/components/NotificationBell'
import { TasksDrawer, attentionTotal } from '~/components/AttentionPanel'
import { CommandPalette } from '~/components/CommandPalette'
import { useShellNav } from '~/components/shell-nav'
import { useOsShellRoot } from '~/lib/os-shell'
import {
  osMenuClass,
  osMenuItemClass,
  railRowClass,
  useAccountMenuStyle,
} from '~/components/os-shell-chrome'
import { PORTAL_NAV, isPortalNavActive, type PortalNavItem } from '~/lib/portal-nav'
import { ImpersonationBanner } from '~/components/ImpersonationBanner'
import { cn } from '~/lib/cn'
import { PageBarTrail, useHandleTrail } from '~/components/Breadcrumbs'
import { readStorage, writeStorage } from '~/lib/safe-storage'
import { Z } from '~/components/ui/z'

/* ------------------------------------------------------------------ */
/* The dali.os shell for non-members. Same rail, same material and the  */
/* same ⌘K as the member shell — a student is in the same product, not  */
/* a cut-down copy of it — with the parts that describe lab membership  */
/* left out rather than shown empty: no area switcher (their four       */
/* surfaces are all direct rows), no Drive, no favourites strip. The    */
/* top bar keeps the task bell, which is how an offering reaches them.  */
/* ------------------------------------------------------------------ */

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
  /** Show the route's `handle.breadcrumbTrail` on the left of the top bar. */
  crumbs?: boolean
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
  crumbs = false,
  children,
}: LayoutPortalOSProps) {
  const location = useLocation()
  const path = location.pathname + location.search
  useOsShellRoot(true)

  const { paletteOpen, setPaletteOpen, openInWorkspace, openFromPalette, tabClickProps } =
    useShellNav()

  const [collapsed, setCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const userMenuRef = useRef<HTMLDivElement | null>(null)
  const userMenuStyle = useAccountMenuStyle(userMenuRef, userMenuOpen)

  useEffect(() => {
    setCollapsed(readStorage(SIDEBAR_COLLAPSED_KEY) === '1')
  }, [])

  useEffect(() => {
    setMobileNavOpen(false)
    setUserMenuOpen(false)
  }, [path])

  // The rail sits in a fixed `Z.shell` stacking context, so an overlay would cover
  // the account menu and swallow its clicks — document listeners instead,
  // matching the member shell.
  useEffect(() => {
    if (!userMenuOpen) return
    const onDown = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) setUserMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUserMenuOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [userMenuOpen])

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev
      writeStorage(SIDEBAR_COLLAPSED_KEY, next ? '1' : null)
      return next
    })
  }

  const initials = userInitials(user)
  const accountMenuLabel = `Account menu for ${user.firstName ?? user.email}`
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

  /* ---------------- Rail ---------------- */

  const avatar = (size: string) =>
    photoUrl ? (
      <img src={photoUrl} alt="" className={`${size} shrink-0 rounded-full object-cover`} />
    ) : (
      <span
        className={`${size} flex shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-foreground`}
      >
        {initials}
      </span>
    )

  // `collapsed` is passed as a parameter so the mobile drawer can render full
  // labels (force false) while the desktop rail keeps its own state.
  const renderSidebar = (collapsed: boolean) => (
    <div data-sidebar-scroll className="flex h-full flex-col justify-between overflow-y-auto px-5 py-6">
      <div className={cn('flex min-h-0 flex-col', collapsed ? 'gap-4' : 'gap-6')}>
        {/* Brand + collapse */}
        <div className={cn('flex shrink-0 items-center', collapsed ? 'justify-center' : 'justify-between')}>
          {!collapsed && (
            <button
              type="button"
              {...tabClickProps({ url: homeHref, label: 'Home' })}
              className="font-os-logo text-2xl font-semibold text-os-accent-ink focus:outline-none"
            >
              dali.os
            </button>
          )}
          <Tooltip content={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} placement="right">
            <button
              type="button"
              onClick={toggleCollapsed}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-os-hover hover:text-foreground"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? (
                <PanelLeftOpen className="size-icon-lg" />
              ) : (
                <PanelLeftClose className="size-icon-lg" />
              )}
            </button>
          </Tooltip>
        </div>

        {/* Search — the visible affordance for the ⌘K palette. */}
        <Tooltip content={collapsed ? 'Search (⌘K)' : ''} placement="right">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Search"
            className={cn(
              'flex shrink-0 items-center rounded-os-item bg-card text-base text-muted-foreground transition-colors hover:text-foreground',
              collapsed ? 'justify-center p-2.5' : 'gap-3 p-3',
            )}
          >
            <Search className="size-icon-lg flex-shrink-0 opacity-80" />
            {!collapsed && (
              <>
                <span>Search</span>
                <kbd className="ml-auto rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-os-muted">
                  ⌘K
                </kbd>
              </>
            )}
          </button>
        </Tooltip>

        {/* The four surfaces, as direct rows. */}
        <div className="flex shrink-0 flex-col gap-3">
          {nav.map((item) => {
            const Icon = item.icon
            return (
              <Tooltip key={item.href} content={collapsed ? item.label : ''} placement="right">
                <button
                  type="button"
                  {...tabClickProps({ url: item.href, label: item.label })}
                  className={railRowClass(isPortalNavActive(path, item, homeHref), collapsed)}
                >
                  {item.emoji ? (
                    <span aria-hidden className="flex h-5 w-5 flex-shrink-0 items-center justify-center text-base leading-none">
                      {item.emoji}
                    </span>
                  ) : (
                    <Icon className="size-icon-lg flex-shrink-0 opacity-85" />
                  )}
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </button>
              </Tooltip>
            )
          })}
        </div>
      </div>

      {/* User row — the foot of the rail, carrying the rows the design has no
          other home for (settings, log out). */}
      <div ref={userMenuRef} className="relative shrink-0 pt-6">
        {userMenuStyle && (
          <div
            role="menu"
            style={userMenuStyle}
            className={cn(`fixed ${Z.chromeTop} motion-safe:animate-area-menu`, osMenuClass)}
          >
            <button
              type="button"
              role="menuitem"
              {...tabClickProps({ url: settingsHref, label: 'Settings' })}
              className={osMenuItemClass}
            >
              <Settings className="size-icon flex-shrink-0 text-muted-foreground" />
              Settings
            </button>
            <form method="post" action="/logout" className="contents">
              <button type="submit" role="menuitem" className={osMenuItemClass}>
                <LogOut className="size-icon flex-shrink-0 text-muted-foreground" />
                Log out
              </button>
            </form>
          </div>
        )}
        <Tooltip content={collapsed ? accountMenuLabel : ''} placement="right">
          <button
            type="button"
            onClick={() => setUserMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            aria-label={accountMenuLabel}
            className={cn(
              'flex w-full items-center gap-3 rounded-os-item py-2 transition-colors hover:bg-os-hover',
              collapsed ? 'justify-center px-0' : 'px-3',
            )}
          >
            {avatar('h-6 w-6')}
            {!collapsed && (
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-base font-medium text-muted-foreground">
                  {[user.firstName, user.lastName].filter(Boolean).join(' ') || user.email}
                </span>
                {subtitle && (
                  <span className="block truncate text-xs text-os-muted">{subtitle}</span>
                )}
              </span>
            )}
          </button>
        </Tooltip>
      </div>
    </div>
  )

  /* ---------------- Top bar ---------------- */

  const topBar = (
    <div className="os-nav-edge-b flex items-center justify-between gap-4 border-l-2 border-background bg-os-nav px-6 py-4">
      <div className="min-w-0">
        {crumbs && handleTrail && <PageBarTrail crumbs={handleTrail} />}
      </div>
      <Tooltip content={`Notifications, ${taskCount} need${taskCount === 1 ? 's' : ''} your attention`}>
        <button
          type="button"
          onClick={() => setBellOpen((o) => !o)}
          aria-haspopup="dialog"
          aria-expanded={bellOpen}
          aria-label={`Notifications, ${taskCount} need${taskCount === 1 ? 's' : ''} your attention`}
          className="os-topbar-btn pl-3"
        >
          <Bell className="size-icon-lg" />
          <span
            className={cn(
              'flex h-6 w-6 items-center justify-center rounded-full text-sm font-bold',
              taskCount > 0 ? 'bg-os-accent text-os-on-accent' : 'bg-muted text-muted-foreground',
            )}
          >
            {taskCount > 99 ? '99+' : taskCount}
          </span>
        </button>
      </Tooltip>
      {/* No "See all": the browsable history lives at /notifications, which
          is a member route. The drawer is the whole feed here. */}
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
    </div>
  )

  const sidebarWidth = collapsed ? 'w-[76px]' : 'w-[276px]'
  const mainPad = collapsed ? 'md:pl-[76px]' : 'md:pl-[276px]'

  return (
    <div
      className={cn(
        'os-shell flex min-h-screen min-h-dvh flex-col bg-background pt-os-topbar text-foreground md:flex-row md:pt-0',
        // A *definite* height, not just a floor, so a `fitViewport` page's own
        // scrollports do the scrolling instead of the window. Desktop only —
        // below `md` the shell goes mobile and those pages fall back to page
        // scroll, where capping would clip them.
        fitViewport && 'md:h-dvh md:overflow-hidden',
      )}
    >
      <aside
        className={cn(
          `os-nav-edge-r fixed inset-y-0 left-0 ${Z.shell} hidden flex-col bg-os-nav transition-[width] duration-slide md:flex`,
          sidebarWidth,
        )}
      >
        {renderSidebar(collapsed)}
      </aside>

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
            {avatar('h-8 w-8')}
          </Link>
        </div>
      </div>

      {/* Mobile drawer — force collapsed=false so it always shows full labels
          even when the desktop rail is in its icon-only state. */}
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
            {renderSidebar(false)}
          </aside>
        </>
      )}

      <main
        className={cn(
          'flex min-w-0 flex-1 flex-col transition-[padding] duration-slide',
          fitViewport && 'min-h-0',
          mainPad,
        )}
      >
        {impersonating && (
          <ImpersonationBanner allowsWrites={impersonationAllowsWrites}
            userName={`${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.email}
          />
        )}
        {/* `shrink-0` so a bounded shell takes the height out of the page's own
            scrollport rather than squashing the bar. */}
        <div className="hidden shrink-0 md:block">{topBar}</div>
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
        onOpen={openFromPalette}
      />
    </div>
  )
}
