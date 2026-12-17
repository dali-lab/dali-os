import { LogOut } from 'lucide-react'
import { Menu } from '~/components/ui/floating'
import { cn } from '~/lib/cn'
import { submitLogout } from '~/lib/logout'
import type { OpenTabRequest } from '~/lib/desktop-tabs'
import type { UserMenuEntry } from '~/components/shell/rail-model'

export function AccountAvatar({
  photoUrl,
  initials,
  className,
}: {
  photoUrl?: string | null
  initials: string
  className?: string
}) {
  if (photoUrl) {
    return <img src={photoUrl} alt="" className={cn('h-6 w-6 shrink-0 rounded-full object-cover', className)} />
  }
  return (
    <span
      className={cn(
        'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-os-accent text-[10px] font-extrabold text-os-on-accent',
        className,
      )}
    >
      {initials}
    </span>
  )
}

export function TopBarAccountMenu({
  userName,
  initials,
  photoUrl,
  items,
  onOpen,
}: {
  userName: string
  initials: string
  photoUrl?: string | null
  items: UserMenuEntry[]
  onOpen: (req: OpenTabRequest) => void
}) {
  return (
    <Menu
      align="right"
      ariaLabel="Account"
      trigger={
        <button
          type="button"
          aria-label={`Account: ${userName}`}
          className="inline-flex h-[40px] w-[40px] items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-os-focus"
        >
          <AccountAvatar photoUrl={photoUrl} initials={initials} className="h-8 w-8 text-[11px]" />
        </button>
      }
    >
      {items.map((item) => (
        <Menu.Item
          key={item.url}
          icon={<item.icon className="h-4 w-4" />}
          onSelect={() => onOpen({ url: item.url, label: item.label })}
        >
          {item.label}
        </Menu.Item>
      ))}
      <Menu.Item icon={<LogOut className="h-4 w-4" />} onSelect={submitLogout}>
        Log out
      </Menu.Item>
    </Menu>
  )
}
