import { Fragment } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { Menu, Tooltip } from '~/components/ui/floating'
import { usePageMenu } from '~/components/shell/page-bar-slot'
import { groupPageMenu, type PageMenuItems, type PageMenuRow } from '~/components/shell/page-menu'

export const OVERFLOW_BUTTON =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground touch:min-h-[40px] touch:min-w-[40px] transition-colors hover:bg-os-hover hover:text-foreground'

function Row({ row, destructive }: { row: PageMenuRow; destructive?: boolean }) {
  const icon = row.icon && <row.icon className="size-icon-sm" />
  if ('to' in row) {
    return (
      <Menu.LinkItem to={row.to} icon={icon}>
        {row.label}
      </Menu.LinkItem>
    )
  }
  return (
    <Menu.Item
      icon={icon}
      shortcut={row.shortcut}
      disabled={row.disabled}
      checked={row.checked}
      keepOpen={row.keepOpen}
      destructive={destructive}
      onSelect={row.onSelect}
    >
      {row.label}
    </Menu.Item>
  )
}

/** The rows of a page's ⋯ menu, in the one order every page uses. */
export function PageMenuRows({ items, facts = [] }: { items: PageMenuItems; facts?: string[] }) {
  return (
    <>
      {groupPageMenu(items).map((rows, i) => (
        <Fragment key={rows[0].group}>
          {i > 0 && <Menu.Separator />}
          {rows.map((item) =>
            'rows' in item ? (
              <Menu.Sub
                key={item.key}
                label={item.label}
                icon={item.icon && <item.icon className="size-icon-sm" />}
                disabled={item.disabled}
              >
                {item.rows.map((row) => (
                  <Row key={row.key} row={row} />
                ))}
              </Menu.Sub>
            ) : (
              <Row key={item.key} row={item} destructive={item.destructive} />
            ),
          )}
        </Fragment>
      ))}
      {facts.length > 0 && (
        <>
          <Menu.Separator />
          <div className="px-2.5 py-1 text-xs tabular-nums text-muted-foreground">
            {facts.map((fact) => (
              <p key={fact}>{fact}</p>
            ))}
          </div>
        </>
      )}
    </>
  )
}

/** The one ⋯ menu of a header: the shell's rows and the page's, sorted together. */
export function OverflowMenu({ shellItems = [] }: { shellItems?: PageMenuItems }) {
  const page = usePageMenu()
  const items = [...shellItems, ...page.items]
  if (!items.some(Boolean)) return null
  return (
    <Menu
      align="right"
      tall
      ariaLabel="More actions"
      trigger={
        <Tooltip content="More">
          <button type="button" aria-label="More actions" className={OVERFLOW_BUTTON}>
            <MoreHorizontal className="size-icon-lg" />
          </button>
        </Tooltip>
      }
    >
      <PageMenuRows items={items} facts={page.facts} />
    </Menu>
  )
}
