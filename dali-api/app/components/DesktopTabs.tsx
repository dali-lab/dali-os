import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEventHandler, type ReactNode } from 'react'
import { useLocation, useNavigate, useNavigationType } from 'react-router'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Copy, Pin, PinOff, Plus, X, XSquare } from 'lucide-react'
import { ContextMenu, Menu, Tooltip } from '~/components/ui/floating'
import { desktopVersion } from '~/lib/desktop'
import { readTabStripCookie, tabsPreferred, writeTabStripCookie } from '~/lib/desktop-tabs-pref'
import {
  getTabsSnapshot,
  markTabStripMounted,
  startTabs,
  tabsActive,
  subscribeTabs,
  tabActions,
} from '~/lib/desktop-tabs-store'
import type { DesktopTab, DesktopTabsState } from '~/lib/desktop-tabs'
import { buildPageLink, writePageLink } from '~/drive/lib/page-link'
import { modKey, tabCycleShortcut } from '~/lib/shortcuts'
import { cn } from '~/lib/cn'
import { scrollPageTo } from '~/drive/lib/page-scroll'
import { stripAppTitle } from '~/drive/lib/page-title'
import { fallbackPageLabel } from '~/components/shell/page-bar-model'
import { usePageTrail } from '~/components/Breadcrumbs'
import { tabIcon } from '~/lib/tab-icon'
import { useVisibleSidePanel } from '~/components/side-panel/use-side-panel'
import { sidePanelForUrl, tabUrlWithSidePanel } from '~/lib/side-panel'
import { useLiveSession } from '~/components/meeting-recorder/live-session'
import { askBeforeDropping } from '~/components/leave-guard'

const closeTab = (id: string) => askBeforeDropping([id], () => tabActions.close(id))
const closeActiveTab = () => {
  const id = getTabsSnapshot().activeId
  if (id) closeTab(id)
}
const closeOtherTabs = (id: string) =>
  askBeforeDropping(
    getTabsSnapshot().tabs.flatMap((t) => (t.id === id || t.pinned ? [] : [t.id])),
    () => tabActions.closeOthers(id),
  )

/** Fired by the desktop app's File menu (desktop/src-tauri/src/menu.rs), which
 *  owns ⌘T / ⌘W / ⌘⇧T so the native Close Window shortcut can't win. */
export const TAB_COMMAND_EVENT = 'dali:tab-command'
type TabCommand = 'new' | 'close' | 'reopen'

export function useDesktopTabsState(): DesktopTabsState {
  return useSyncExternalStore(subscribeTabs, getTabsSnapshot, getTabsSnapshot)
}

function pageTitle(): string {
  if (typeof document === 'undefined') return ''
  return stripAppTitle(document.title)
}

/**
 * Whether this window shows desktop tabs, and while it does, keep the tab store
 * in step with the router. `hint` is the server's guess (the strip cookie) so
 * the first paint already has the strip's space; the client corrects it once
 * it knows whether it is inside the desktop app.
 */
export function useDesktopTabs(enabled: boolean, hint: boolean, impersonating = false): boolean {
  const [show, setShow] = useState(enabled && hint)
  useEffect(() => {
    if (!enabled || desktopVersion() === null) {
      setShow(false)
      return
    }
    const cookie = readTabStripCookie()
    if (cookie === null) writeTabStripCookie('1')
    setShow(tabsPreferred(cookie))
  }, [enabled])

  const location = useLocation()
  const navigationType = useNavigationType()
  const navigate = useNavigate()
  const navigateRef = useRef(navigate)
  navigateRef.current = navigate
  const sidePanel = useVisibleSidePanel()
  const url = tabUrlWithSidePanel(location.pathname + location.search, sidePanel)
  const recordedKey = useRef(location.key)
  const arrivalRef = useRef(url)
  arrivalRef.current = url

  useEffect(() => {
    if (!show) return
    return startTabs(
      { url: arrivalRef.current, label: pageTitle() || fallbackPageLabel(arrivalRef.current) || 'Home' },
      (to, opts) => navigateRef.current(to, { replace: true, state: opts }),
      { impersonating },
    )
  }, [show, impersonating])

  useEffect(() => {
    if (!show) return
    // Same router location means only the panel changed, which isn't a page visit.
    const restoreY = tabActions.record(url, recordedKey.current === location.key ? 'REPLACE' : navigationType)
    recordedKey.current = location.key
    let raf = 0
    if (restoreY !== null) raf = window.requestAnimationFrame(() => scrollPageTo(restoreY))
    const labelTimer = window.setTimeout(() => tabActions.label(url, pageTitle() || fallbackPageLabel(url)), 50)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(labelTimer)
    }
  }, [show, url, navigationType])

  const emoji = usePageTrail()?.crumbs.at(-1)?.emoji ?? null
  useEffect(() => {
    if (show) tabActions.emoji(url, emoji)
  }, [show, url, emoji])

  useEffect(() => {
    if (!show) return
    // Cancelling tells the shell the page handled it (window::tab_command).
    const onCommand = (e: Event) => {
      const command = (e as CustomEvent<{ command?: TabCommand }>).detail?.command
      if (command === 'new') tabActions.newTab()
      else if (command === 'close') closeActiveTab()
      else if (command === 'reopen') tabActions.reopenClosed()
      else return
      e.preventDefault()
    }
    const onKey = (e: KeyboardEvent) => {
      const delta = tabCycleShortcut(e)
      if (delta !== null) {
        e.preventDefault()
        tabActions.cycle(delta)
        return
      }
      if (!modKey(e)) return
      if (e.shiftKey && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        closeActiveTab()
        return
      }
      if (!e.altKey && !e.shiftKey && e.key >= '1' && e.key <= '9') {
        e.preventDefault()
        tabActions.activateIndex(e.key === '9' ? -1 : Number(e.key) - 1)
      }
    }
    window.addEventListener(TAB_COMMAND_EVENT, onCommand)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener(TAB_COMMAND_EVENT, onCommand)
      window.removeEventListener('keydown', onKey)
    }
  }, [show])

  return show
}

const TAB_W = 168

function SortableTab({
  tab,
  active,
  onContextMenu,
}: {
  tab: DesktopTab
  active: boolean
  onContextMenu?: MouseEventHandler<HTMLButtonElement>
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tab.id,
  })
  const Icon = tabIcon(tab.url)
  const session = useLiveSession()
  const recording =
    session?.href != null &&
    session.status !== 'stopped' &&
    tab.url.split(/[?#]/)[0] === session.href
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    flexBasis: tab.pinned ? undefined : TAB_W,
    opacity: isDragging ? 0.4 : undefined,
  }
  const button = (
    <button
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      type="button"
      onClick={() => tabActions.activate(tab.id)}
      onDoubleClick={() => tabActions.promote(tab.id)}
      onContextMenu={onContextMenu}
      onAuxClick={(e) => {
        if (e.button !== 1) return
        e.preventDefault()
        closeTab(tab.id)
      }}
      aria-current={active ? 'page' : undefined}
      aria-label={tab.pinned ? tab.label : undefined}
      className={cn(
        // Bottom-anchored and square along the bottom edge: the active tab
        // shares the page bar's ground and runs into it with no seam, so the
        // tab reads as part of the page rather than a floating block.
        'group flex h-8 items-center rounded-t-lg text-sm font-medium whitespace-nowrap transition-colors',
        tab.pinned ? 'w-[34px] shrink-0 justify-center' : 'min-w-[72px] shrink grow-0 gap-2 pl-3',
        !tab.pinned && (active ? 'pr-2' : 'pr-3'),
        active ? 'bg-background text-foreground' : 'text-muted-foreground hover:bg-os-hover',
      )}
    >
      {recording ? (
        <span
          data-testid="tab-recording-dot"
          aria-hidden
          className="pointer-events-none flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-destructive/[0.18]"
        >
          <span className="h-2 w-2 rounded-full bg-destructive" />
        </span>
      ) : tab.emoji ? (
        <span aria-hidden className="pointer-events-none w-4 shrink-0 text-center text-sm leading-none">
          {tab.emoji}
        </span>
      ) : (
        <Icon className={cn('pointer-events-none size-icon shrink-0', active ? 'text-foreground' : 'text-muted-foreground')} />
      )}
      {!tab.pinned && (
        <>
          <span
            className={cn(
              'pointer-events-none flex-1 truncate text-left',
              active ? 'font-semibold text-foreground' : 'text-muted-foreground',
              (tab.ephemeral || !tab.label) && 'italic',
            )}
          >
            {/* A tab labels itself once its route's meta resolves; until then
                an empty span left the icon floating in a bare block. */}
            {tab.label || 'Untitled'}
          </span>
          <span
            role="button"
            aria-label={`Close ${tab.label}`}
            // Keep a press on × from starting a tab drag.
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              closeTab(tab.id)
            }}
            className={cn(
              'rounded-md p-0.5 text-muted-foreground hover:bg-os-hover-strong hover:text-foreground',
              active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
            )}
          >
            <X className="size-icon-sm" />
          </span>
        </>
      )}
    </button>
  )
  return tab.pinned ? <Tooltip content={tab.label}>{button}</Tooltip> : button
}

// Each url once per window: a page with no emoji answers null and would
// otherwise be asked again on every strip update.
function useBackgroundTabEmoji(tabs: DesktopTab[], activeId: string | null) {
  const asked = useRef(new Set<string>())
  useEffect(() => {
    const wanted = tabs.flatMap((tab) => {
      if (tab.id === activeId || tab.emoji || asked.current.has(tab.url)) return []
      const docId = sidePanelForUrl(tab.url)?.id
      return docId ? [{ tab, docId }] : []
    })
    if (wanted.length === 0) return
    for (const { tab } of wanted) asked.current.add(tab.url)
    const ids = [...new Set(wanted.map((w) => w.docId))]
    fetch(`/api/documents/emojis?ids=${ids.join(',')}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { emojis: Record<string, string | null> } | null) => {
        for (const { tab, docId } of wanted) tabActions.fillEmoji(tab.id, tab.url, data?.emojis[docId] ?? null)
      })
      .catch(() => {})
  }, [tabs, activeId])
}

export function DesktopTabStrip({
  leading,
  initial = null,
}: {
  leading?: ReactNode
  initial?: DesktopTabsState | null
}) {
  const live = useDesktopTabsState()
  const { tabs, activeId } = tabsActive() || !initial ? live : initial
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  useBackgroundTabEmoji(live.tabs, live.activeId)

  const lastPinned = tabs.reduce((last, t, i) => (t.pinned ? i : last), -1)
  const activeIndex = tabs.findIndex((t) => t.id === activeId)

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return
    const to = tabs.findIndex((t) => t.id === e.over!.id)
    if (to >= 0) tabActions.move(String(e.active.id), to)
  }

  // The loading bar docks under the strip while it is on screen (see
  // NavigationProgress), so navigation reads as the strip loading the page.
  useEffect(() => markTabStripMounted(), [])

  return (
    // No hairline under the strip: the active tab shares the page bar's
    // ground and connects straight into it; the nav/bg color edge is the
    // separation everywhere else.
    <nav
      aria-label="Open tabs"
      className="flex h-10 shrink-0 items-center gap-1 bg-os-nav pl-2 pr-3"
    >
      {leading}
      <DndContext id="desktop-tabs" sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={tabs.map((t) => t.id)} strategy={horizontalListSortingStrategy}>
          <div className="flex min-w-0 flex-1 items-end gap-0.5 self-stretch overflow-x-auto">
            {tabs.map((tab, index) => (
              <Fragment key={tab.id}>
              {/* Tabs sit flush as one connected strip; a hairline separates
                  neighbours except beside the active tab, which reads as its
                  own raised card. */}
              {index > 0 && index - 1 !== lastPinned && (
                <span
                  aria-hidden
                  className={cn(
                    'h-4 w-px shrink-0 self-center bg-muted transition-opacity',
                    (index === activeIndex || index - 1 === activeIndex) && 'opacity-0',
                  )}
                />
              )}
              <ContextMenu
                ariaLabel="Tab actions"
                items={
                  <>
                    <Menu.Item
                      icon={tab.pinned ? <PinOff className="size-icon-sm" /> : <Pin className="size-icon-sm" />}
                      onSelect={() => tabActions.togglePin(tab.id)}
                    >
                      {tab.pinned ? 'Unpin tab' : 'Pin tab'}
                    </Menu.Item>
                    <Menu.Item
                      icon={<Copy className="size-icon-sm" />}
                      onSelect={() => void writePageLink(buildPageLink(tab.url, window.location.origin))}
                    >
                      Copy link
                    </Menu.Item>
                    <Menu.Separator />
                    <Menu.Item icon={<X className="size-icon-sm" />} onSelect={() => closeTab(tab.id)}>
                      Close tab
                    </Menu.Item>
                    <Menu.Item
                      icon={<XSquare className="size-icon-sm" />}
                      disabled={tabs.length < 2}
                      onSelect={() => closeOtherTabs(tab.id)}
                    >
                      Close other tabs
                    </Menu.Item>
                  </>
                }
              >
                <SortableTab tab={tab} active={tab.id === activeId} />
              </ContextMenu>
              {index === lastPinned && <span aria-hidden className="mx-1 h-4 w-px shrink-0 self-center bg-os-container-hi" />}
              </Fragment>
            ))}
          </div>
        </SortableContext>
      </DndContext>
      <Tooltip content="New tab">
        <button
          type="button"
          onClick={() => tabActions.newTab()}
          aria-label="New tab"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-os-hover hover:text-foreground"
        >
          <Plus className="size-icon" />
        </button>
      </Tooltip>
    </nav>
  )
}
