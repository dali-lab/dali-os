import { isComposing } from "~/components/ui/composing";
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PenLine } from 'lucide-react'
import type { PageMenuItem } from '~/components/shell/page-menu'
import type { PageBarTitleValue } from '~/components/shell/page-bar-slot'
import { TextInput } from '~/components/ui/TextInput'

/** Puts the page's crumb into its rename field, for the ⋯ menu and ⌘K. */
export const RENAME_PAGE_EVENT = 'dali:rename-page'

export function renameItem(title: PageBarTitleValue | null): PageMenuItem | null {
  if (!title?.onRename) return null
  return {
    group: 'place',
    key: 'rename',
    label: 'Rename',
    icon: PenLine,
    // After the menu has closed and handed focus back.
    onSelect: () => window.setTimeout(() => window.dispatchEvent(new Event(RENAME_PAGE_EVENT)), 0),
  }
}

const TITLE_CLASS = 'font-semibold text-foreground'

export function RenameCrumb({ title, onRename }: { title: string; onRename: (name: string) => void | Promise<void> }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(title)
  const done = useRef(false)

  useEffect(() => {
    if (!editing) setDraft(title)
  }, [title, editing])

  function start() {
    done.current = false
    setEditing(true)
  }

  useEffect(() => {
    window.addEventListener(RENAME_PAGE_EVENT, start)
    return () => window.removeEventListener(RENAME_PAGE_EVENT, start)
  }, [])

  function finish(save: boolean) {
    if (done.current) return
    done.current = true
    setEditing(false)
    const next = draft.trim()
    if (save && next && next !== title) void onRename(next)
    else setDraft(title)
  }

  if (!editing) {
    return (
      <button
        type="button"
        aria-label="Rename"
        onClick={start}
        className={`${TITLE_CLASS} min-w-0 truncate rounded-md px-1 text-left hover:bg-os-hover`}
      >
        {title || 'Untitled'}
      </button>
    )
  }

  return (
    <TextInput
      variant="bare"
      autoFocus
      aria-label="Page name"
      value={draft}
      placeholder="Untitled"
      chars={Math.max(draft.length, 8)}
      maxLength={200}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (isComposing(e)) return
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') finish(false)
      }}
      className={`${TITLE_CLASS} w-auto min-w-0 max-w-full rounded-md bg-os-hover px-1`}
    />
  )
}

export function TitleCrumbIcon({ title, fallback }: { title: PageBarTitleValue | null; fallback: ReactNode }) {
  if (title?.emoji) return <span aria-hidden>{title.emoji}</span>
  return <>{fallback}</>
}
