import type { LucideIcon } from 'lucide-react'

/** Top to bottom, on every page. `link` belongs to the shell. */
export const PAGE_MENU_GROUPS = ['overflow', 'link', 'place', 'contents', 'end'] as const
export type PageMenuGroup = (typeof PAGE_MENU_GROUPS)[number]

type RowBase = {
  key: string
  label: string
  icon?: LucideIcon
  /** Other words someone may type in ⌘K. */
  keywords?: string[]
  shortcut?: string
  disabled?: boolean
}
type RunRow = RowBase & {
  onSelect: () => void
  checked?: boolean
  /** Leaves the menu open, for settings someone may change several of. */
  keepOpen?: boolean
}
type LinkRow = RowBase & { to: string }
export type PageMenuRow = RunRow | LinkRow
type SubmenuRow = RowBase & { rows: PageMenuRow[] }

type OrdinaryItem = (RunRow | LinkRow | SubmenuRow) & {
  group: Exclude<PageMenuGroup, 'end'>
  destructive?: never
}
type EndItem = RunRow & {
  group: 'end'
  destructive?: boolean
  /** How someone is kept from doing it by accident: it asks first, or it offers Undo after. */
  safety: 'asks' | 'undo'
}
export type PageMenuItem = OrdinaryItem | EndItem

/** Rows may be written as `condition && row`. */
export type PageMenuItems = (PageMenuItem | false | null | undefined | '')[]

export type PageMenuEntry = { items: PageMenuItems; facts?: string[] }

/** The groups that have rows, in the fixed order. Rows keep the order they came in, with Settings after them. */
export function groupPageMenu(items: PageMenuItems): PageMenuItem[][] {
  const given = items.filter((item): item is PageMenuItem => !!item)
  const rows = [...given.filter((item) => item.key !== 'settings'), ...given.filter((item) => item.key === 'settings')]
  return PAGE_MENU_GROUPS.map((group) => rows.filter((item) => item.group === group)).filter((rows) => rows.length > 0)
}

export type PageCommand = {
  key: string
  label: string
  icon?: LucideIcon
  keywords?: string[]
  shortcut?: string
  destructive?: boolean
  /** From a submenu: only worth listing once someone types. */
  nested: boolean
} & ({ to: string } | { onSelect: () => void })

/** The same rows as a flat list for ⌘K. Greyed-out rows are left out, and a submenu's rows carry its name. */
export function pageCommands(items: PageMenuItems): PageCommand[] {
  const command = (row: PageMenuRow, parent?: { label: string; icon?: LucideIcon }, destructive?: boolean): PageCommand[] => {
    if (row.disabled) return []
    const base = {
      key: row.key,
      label: parent ? `${parent.label} › ${row.label}` : row.label,
      icon: row.icon ?? parent?.icon,
      keywords: row.keywords,
      shortcut: row.shortcut,
      destructive,
      nested: parent !== undefined,
    }
    return ['to' in row ? { ...base, to: row.to } : { ...base, onSelect: row.onSelect }]
  }
  return groupPageMenu(items)
    .flat()
    .flatMap((item) => {
      if (item.disabled) return []
      if ('rows' in item) return item.rows.flatMap((row) => command(row, item))
      return command(item, undefined, item.destructive)
    })
}
