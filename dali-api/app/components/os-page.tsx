import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronDown, MoreHorizontal, Search, Settings, type LucideIcon } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { IconButton, iconButtonClass } from "~/components/ui/IconButton";
import { Menu, Popover, Tooltip } from "~/components/ui/floating";
import { Segmented } from "~/components/ui/Segmented";
import { SearchInput } from "~/components/ui/SearchInput";
import { Tabs, type PanelTabItem, type TabItem } from "~/components/ui/Tabs";
import { PageBarMenuItems, usePageBarSlot } from "~/components/shell/page-bar-slot";
import type { PageMenuItems, PageMenuRow } from "~/components/shell/page-menu";
import { cn } from "~/lib/cn";

// The parts a dali.os hub page is built from — the hero's labelled clusters,
// the page row (the tabs, the open tab's controls and the settings tab) under it, and the hairlined facts card its sections state their
// details in. Shared by the project detail page and the member profile so the
// two read as one page shape rather than two that drift.

// The dali.os "facts list": a card whose rows are an icon/label on the left and
// the value on the right, hairlined between. The project page's Project details
// and the member profile's Personal both wear it, in read and edit mode, so the
// two pages state a fact the same way.

/** The card the rows sit in. Rows supply their own hairline. */
export const OS_DETAIL_CARD = "rounded-os-card bg-card px-5 border border-border";

/** Sizing for the glyph a row's label carries. */
export const OS_DETAIL_ICON = "h-[17px] w-[17px] text-muted-foreground";

// One label/value row: a muted label with its glyph on the left, the value
// right-aligned.
export function DetailRow({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border py-3 last:border-0">
      <span className="flex items-center gap-2.5 text-sm text-muted-foreground">
        {icon}
        {label}
      </span>
      <div className="min-w-0 text-right text-sm text-foreground">{children}</div>
    </div>
  );
}

/* The same row, with a field where the value was. When inside a
   grid grid-cols-[max-content_1fr] container, col-span-2 + subgrid makes every
   row share the same column tracks — the label column auto-sizes to the widest
   label in the card, so all inputs start at the same X. */
export function DetailEditRow({
  icon,
  label,
  infoTip,
  children,
}: {
  icon: ReactNode;
  label: string;
  infoTip?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="col-span-2 grid grid-cols-subgrid items-center gap-x-6 border-b border-border py-3 last:border-0">
      <span className="flex shrink-0 items-center gap-2.5 text-sm text-muted-foreground whitespace-nowrap">
        {icon}
        {label}
        {infoTip}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** The label a hero cluster wears (Terms, Roles) above its chips. */
export function HeroClusterLabel({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}


export type PageTabControl = {
  kind?: "button";
  key: string;
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
  pressed?: boolean;
  /** The action is running. */
  pending?: boolean;
  /** Red, and always with its words. */
  tone?: "danger";
  /** A tooltip on a primary button: what it does, or why it is off. */
  hint?: string | null;
  /** Key that does the same thing, shown on the button. */
  shortcut?: string;
  /** In a tight row, drops to its icon instead of wrapping under the tabs. */
  shrinks?: boolean;
  /** Other things the button can make, in a menu on its end. */
  more?: { key: string; label: string; shortcut?: string; onSelect: () => void }[];
};

export type PageToggleControl = {
  kind: "toggle";
  key: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string; icon: LucideIcon; testId?: string }[];
};

export type PageSearchControl = {
  kind: "search";
  key: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  testId?: string;
};

export type PageMenuItem = {
  key: string;
  label: string;
  icon?: LucideIcon;
  onSelect?: () => void;
  disabled?: boolean;
  items?: PageMenuItem[];
};

export type PageMenuControl = {
  kind: "menu";
  key: string;
  label: string;
  icon: LucideIcon;
  items: PageMenuItem[];
  disabled?: boolean;
  primary?: boolean;
};

export type PageCustomControl = {
  kind: "custom";
  key: string;
  label: string;
  icon: LucideIcon;
  render: () => ReactNode;
};

export type PageRowControl =
  | PageTabControl
  | PageToggleControl
  | PageSearchControl
  | PageMenuControl
  | PageCustomControl;

export type PageRowDensity = "full" | "icons" | "menu" | "stacked";

const DENSITY_ORDER = ["full", "icons", "menu"] as const;
const ROW_GAP = 12;

const RegisterContext = createContext<{
  scoped: boolean;
  register: (owner: string, controls: PageRowControl[] | null) => void;
}>({ scoped: false, register: () => {} });
const RegisteredControlsContext = createContext<PageRowControl[]>([]);

/** Wraps a page whose tab content hands controls to the row (PageRowControls). */
export function PageRowControlsScope({ children }: { children: ReactNode }) {
  const owners = useRef(new Map<string, PageRowControl[]>());
  const [list, setList] = useState<PageRowControl[]>([]);
  const register = useCallback((owner: string, controls: PageRowControl[] | null) => {
    if (controls) owners.current.set(owner, controls);
    else owners.current.delete(owner);
    setList([...owners.current.values()].flat());
  }, []);
  const api = useMemo(() => ({ scoped: true, register }), [register]);
  return (
    <RegisterContext.Provider value={api}>
      <RegisteredControlsContext.Provider value={list}>{children}</RegisteredControlsContext.Provider>
    </RegisterContext.Provider>
  );
}

const UNSCOPED = { scoped: false, register: () => {} };

/** Cuts a subtree (a dialog) off from the page's row so its own tab rows don't show the page's controls. */
export function PageRowControlsBoundary({ children }: { children: ReactNode }) {
  return (
    <RegisterContext.Provider value={UNSCOPED}>
      <RegisteredControlsContext.Provider value={[]}>{children}</RegisteredControlsContext.Provider>
    </RegisterContext.Provider>
  );
}

/** True when a page row is listening, so a tab renders its controls there instead of in its own toolbar. */
export function usePageRowScoped() {
  return useContext(RegisterContext).scoped;
}

/** Puts these controls in the page row; renders nothing itself. */
export function PageRowControls({ controls }: { controls: PageRowControl[] }) {
  const { scoped, register } = useContext(RegisterContext);
  const owner = useId();
  useEffect(() => {
    if (scoped) register(owner, controls);
  });
  useEffect(() => {
    if (!scoped) return;
    return () => register(owner, null);
  }, [scoped, owner, register]);
  return null;
}

const KBD_CLASS =
  "touch:hidden rounded-md border border-current/35 px-1 font-mono text-xs leading-4 opacity-80";
const DIVIDER = <span aria-hidden className="mx-1 h-[18px] w-px shrink-0 bg-muted" />;

/** One row button: the primary pill, a labeled secondary, or an icon-only one. */
export function PageRowButton({
  control,
  iconOnly,
}: {
  control: PageTabControl;
  iconOnly: boolean;
}) {
  const Icon = control.icon;
  if (control.primary) {
    const segment = buttonClasses("primary", "md", "shrink-0");
    const button = (
      <Button
        onClick={control.onClick}
        disabled={control.disabled}
        disabledReason={control.disabled && !control.more && control.hint}
        pending={control.pending}
        aria-keyshortcuts={control.shortcut}
        aria-label={iconOnly ? control.label : undefined}
        className={cn("shrink-0", control.more && "rounded-r-none!")}
      >
        <Icon className="size-icon-sm" aria-hidden />
        {!iconOnly && control.label}
        {!iconOnly && control.shortcut && <kbd className={KBD_CLASS}>{control.shortcut}</kbd>}
      </Button>
    );
    const main = iconOnly && !control.hint ? <Tooltip content={control.label}>{button}</Tooltip> : button;
    if (!control.more) return control.hint && !control.disabled ? <Tooltip content={control.hint} variant="rich"><span className="inline-flex shrink-0">{main}</span></Tooltip> : main;
    return (
      <div className="inline-flex shrink-0 items-center" data-new-split>
        {main}
        <Menu
          align="right"
          ariaLabel="New"
          trigger={
            <button
              type="button"
              aria-label="More to create"
              className={cn(segment, "rounded-l-none! border-l border-os-on-accent/20 px-1.5!")}
            >
              <ChevronDown className="size-icon-sm" aria-hidden />
            </button>
          }
        >
          {control.more.map((item) => (
            <Menu.Item key={item.key} shortcut={item.shortcut} onSelect={item.onSelect}>
              {item.label}
            </Menu.Item>
          ))}
        </Menu>
      </div>
    );
  }
  if (iconOnly && control.tone !== "danger") {
    return (
      <IconButton
        label={control.label}
        icon={control.icon}
        onClick={control.onClick}
        disabled={control.disabled || control.pending}
        aria-pressed={control.pressed}
      />
    );
  }
  return (
    <Button
      variant="secondary"
      tone={control.tone}
      onClick={control.onClick}
      disabled={control.disabled}
      pending={control.pending}
      aria-pressed={control.pressed}
    >
      <Icon className="size-icon-sm" aria-hidden />
      {control.label}
    </Button>
  );
}

function ToggleButtons({ control }: { control: PageToggleControl }) {
  return (
    <Segmented
      iconOnly
      className="shrink-0"
      ariaLabel={control.label}
      value={control.value}
      onChange={control.onChange}
      options={control.options}
    />
  );
}

function RowSearch({ control, collapsed }: { control: PageSearchControl; collapsed: boolean }) {
  const [draft, setDraft] = useState(control.value);
  const pending = useRef<string[]>([]);
  const seen = useRef(control.value);

  useEffect(() => {
    if (control.value === seen.current) return;
    seen.current = control.value;
    const echo = pending.current.indexOf(control.value);
    if (echo >= 0) {
      pending.current = pending.current.slice(echo + 1);
      return;
    }
    pending.current = [];
    setDraft(control.value);
  }, [control.value]);

  const change = (next: string) => {
    pending.current.push(next);
    setDraft(next);
    control.onChange(next);
  };

  const field = (autoFocus: boolean) => (
    <SearchInput
      autoFocus={autoFocus}
      value={draft}
      onChange={(e) => change(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Escape") change("");
      }}
      placeholder={control.label}
      aria-label={control.label}
      data-testid={control.testId}
      containerClassName={autoFocus ? "w-56" : "w-40 shrink-0"}
    />
  );
  if (!collapsed) return field(false);
  return (
    <Popover
      align="right"
      ariaLabel={control.label}
      trigger={
        <button
          type="button"
          aria-label={control.label}
          className={iconButtonClass("sm", draft ? "bg-os-hover-strong text-foreground" : undefined)}
        >
          <Search className="size-icon" aria-hidden />
        </button>
      }
    >
      {field(true)}
    </Popover>
  );
}

function RowCustom({ control, collapsed }: { control: PageCustomControl; collapsed: boolean }) {
  if (!collapsed) return <>{control.render()}</>;
  const Icon = control.icon;
  return (
    <Popover
      align="right"
      ariaLabel={control.label}
      trigger={
        <button type="button" aria-label={control.label} className={iconButtonClass()}>
          <Icon className="size-icon" aria-hidden />
        </button>
      }
    >
      {control.render()}
    </Popover>
  );
}

function MenuEntries({ items }: { items: PageMenuItem[] }) {
  return (
    <>
      {items.map((item) => {
        const icon = item.icon ? <item.icon className="size-icon-sm" /> : undefined;
        return item.items ? (
          <Menu.Sub key={item.key} label={item.label} icon={icon} disabled={item.disabled}>
            <MenuEntries items={item.items} />
          </Menu.Sub>
        ) : (
          <Menu.Item key={item.key} icon={icon} disabled={item.disabled} onSelect={item.onSelect ?? (() => {})}>
            {item.label}
          </Menu.Item>
        );
      })}
    </>
  );
}

function RowMenu({ control, iconOnly }: { control: PageMenuControl; iconOnly: boolean }) {
  const Icon = control.icon;
  const trigger = control.primary ? (
    <button type="button" disabled={control.disabled} className={buttonClasses("primary")}>
      <Icon className="size-icon-sm" aria-hidden />
      {control.label}
      <ChevronDown className="size-icon-sm opacity-80" aria-hidden />
    </button>
  ) : iconOnly ? (
    <button type="button" aria-label={control.label} disabled={control.disabled} className={iconButtonClass()}>
      <Icon className="size-icon" aria-hidden />
    </button>
  ) : (
    <button
      type="button"
      disabled={control.disabled}
      className={buttonClasses("secondary")}
    >
      <Icon className="size-icon-sm" aria-hidden />
      {control.label}
      <ChevronDown className="size-icon-sm opacity-80" aria-hidden />
    </button>
  );
  return (
    <Menu align="right" ariaLabel={control.label} trigger={trigger}>
      <MenuEntries items={control.items} />
    </Menu>
  );
}

function isPrimary(c: PageRowControl) {
  return (c.kind === undefined || c.kind === "button" || c.kind === "menu") && !!c.primary;
}

function menuRows(items: PageMenuItem[]): PageMenuRow[] {
  return items.flatMap((item) =>
    item.items
      ? menuRows(item.items)
      : [{ key: item.key, label: item.label, icon: item.icon, disabled: item.disabled, onSelect: item.onSelect ?? (() => {}) }],
  );
}

/** What a tight row can't show, as rows of the page's one ⋯ menu. */
function overflowRows(controls: PageRowControl[]): PageMenuItems {
  return controls.flatMap((c): PageMenuItems => {
    if (isPrimary(c) || c.kind === "custom" || c.kind === "search") return [];
    const base = { group: "overflow", key: `row-${c.key}` } as const;
    if (c.kind === "toggle")
      return c.options.map((o) => ({
        ...base,
        key: `${base.key}-${o.value}`,
        label: o.label,
        icon: o.icon,
        checked: c.value === o.value,
        onSelect: () => c.onChange(o.value),
      }));
    if (c.kind === "menu") return [{ ...base, label: c.label, icon: c.icon, disabled: c.disabled, rows: menuRows(c.items) }];
    return [
      {
        ...base,
        label: c.label,
        icon: c.icon,
        disabled: c.disabled || c.pending,
        checked: c.pressed,
        shortcut: c.shortcut,
        onSelect: c.onClick,
      },
    ];
  });
}

function ControlsCluster({
  controls,
  density,
  label,
  inPageMenu,
}: {
  controls: PageRowControl[];
  density: PageRowDensity;
  label: string;
  /** The page's own row: folded controls go to the page's ⋯, so there is never a second one. */
  inPageMenu: boolean;
}) {
  const folded = density === "menu";
  const iconOnly = density === "icons";
  const out: ReactNode[] = [];
  const foldedEntries: ReactNode[] = [];

  controls.forEach((c, i) => {
    if (isPrimary(c)) return;
    if (c.kind === "custom") {
      out.push(<RowCustom key={c.key} control={c} collapsed={folded} />);
    } else if (c.kind === "search") {
      out.push(<RowSearch key={c.key} control={c} collapsed={folded} />);
    } else if (folded && c.kind === "toggle") {
      foldedEntries.push(
        ...c.options.map((o) => (
          <Menu.Item
            key={`${c.key}-${o.value}`}
            icon={<o.icon className="size-icon-sm" />}
            checked={c.value === o.value}
            onSelect={() => c.onChange(o.value)}
          >
            {o.label}
          </Menu.Item>
        )),
      );
    } else if (c.kind === "toggle") {
      if (i > 0) out.push(<span key={`${c.key}-divider`}>{DIVIDER}</span>);
      out.push(<ToggleButtons key={c.key} control={c} />);
    } else if (folded && c.kind === "menu") {
      foldedEntries.push(
        <Menu.Sub key={c.key} label={c.label} icon={<c.icon className="size-icon-sm" />} disabled={c.disabled}>
          <MenuEntries items={c.items} />
        </Menu.Sub>,
      );
    } else if (c.kind === "menu") {
      out.push(<RowMenu key={c.key} control={c} iconOnly={iconOnly} />);
    } else if (folded && (c.kind === undefined || c.kind === "button")) {
      foldedEntries.push(
        <Menu.Item
          key={c.key}
          icon={<c.icon className="size-icon-sm" />}
          disabled={c.disabled}
          checked={c.pressed}
          onSelect={c.onClick}
        >
          {c.label}
        </Menu.Item>,
      );
    } else if (c.kind === undefined || c.kind === "button") {
      out.push(<PageRowButton key={c.key} control={c} iconOnly={iconOnly} />);
    }
  });

  if (foldedEntries.length > 0) {
    out.push(
      inPageMenu ? (
        <PageBarMenuItems key="more" items={overflowRows(controls)} />
      ) : (
      <Menu
        key="more"
        align="right"
        ariaLabel={`Actions for ${label}`}
        trigger={
          <button type="button" aria-label={`Actions for ${label}`} className={iconButtonClass()}>
            <MoreHorizontal className="size-icon" aria-hidden />
          </button>
        }
      >
        {foldedEntries}
      </Menu>
      ),
    );
  }

  controls.forEach((c) => {
    if (!isPrimary(c)) return;
    out.push(
      c.kind === "menu" ? (
        <RowMenu key={c.key} control={c} iconOnly={false} />
      ) : (
        <PageRowButton key={c.key} control={c as PageTabControl} iconOnly={folded && !!(c as PageTabControl).shrinks} />
      ),
    );
  });
  return <>{out}</>;
}

function controlsSignature(controls: PageRowControl[]) {
  return controls
    .map((c) => {
      const kind = c.kind ?? "button";
      const extra = c.kind === "toggle" ? c.options.map((o) => o.label).join(",") : "primary" in c ? c.primary : "";
      return `${kind}:${c.key}:${c.label}:${extra}`;
    })
    .join("|");
}

/** The page's settings, as an icon-only tab at the right end of its row. */
export type PageRowSettings = { active: boolean; label?: string; href: string };

export function PageTabRow({
  label,
  settings,
  controls = [],
  className,
  prefetch,
  ...tabs
}: {
  label: string;
  prefetch?: "intent";
  /** The open tab's own actions; they swap when the tab does. */
  controls?: PageRowControl[];
  settings?: PageRowSettings | false | null;
  className?: string;
} & ({ size?: "md"; tabs: TabItem[] } | { size: "sm"; tabs: PanelTabItem[] })) {
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const [rowWidth, setRowWidth] = useState(0);
  const [density, setDensity] = useState<PageRowDensity>("full");
  const tabsRef = useRef<HTMLDivElement>(null);
  const clusterRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const widths = useRef<Partial<Record<PageRowDensity, number>>>({});
  const measuredFor = useRef("");
  const registered = useContext(RegisteredControlsContext);
  const all = useMemo(() => [...controls, ...registered], [controls, registered]);
  const signature = controlsSignature(all);
  const hasPageBar = usePageBarSlot();

  useEffect(() => {
    if (!row || typeof ResizeObserver === "undefined") return;
    setRowWidth(row.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => setRowWidth(entries[0].contentRect.width));
    observer.observe(row);
    return () => observer.disconnect();
  }, [row]);

  useLayoutEffect(() => {
    if (measuredFor.current !== signature) {
      measuredFor.current = signature;
      widths.current = {};
    }
    if (rowWidth <= 0 || all.length === 0) {
      if (density !== "full") setDensity("full");
      return;
    }
    if (density !== "stacked") widths.current[density] = clusterRef.current?.getBoundingClientRect().width ?? 0;
    const tabsWidth = tabsRef.current?.getBoundingClientRect().width ?? 0;
    const settingsWidth = settingsRef.current ? settingsRef.current.getBoundingClientRect().width + ROW_GAP : 0;
    const available = rowWidth - tabsWidth - settingsWidth - ROW_GAP;
    for (const step of DENSITY_ORDER) {
      const width = widths.current[step];
      if (width === undefined || width <= available) {
        if (density !== step) setDensity(step);
        return;
      }
    }
    if (density !== "stacked") setDensity("stacked");
  }, [rowWidth, signature, density, all.length, !!settings]);

  const hasTabs = tabs.tabs.length > 0;
  return (
    <div
      ref={setRow}
      data-density={density}
      className={cn("flex flex-wrap items-center gap-x-3", className)}
    >
      {hasTabs && (
        <div
          ref={tabsRef}
          data-slot="tabs"
          className={cn("shrink-0 self-end touch:flex touch:min-h-[46px] touch:items-end", settings ? "max-w-[calc(100%-3.5rem)]" : "max-w-full")}
        >
          {tabs.size === "sm" ? (
            <Tabs size="sm" items={tabs.tabs} label={label} line={false} />
          ) : (
            <Tabs items={tabs.tabs} label={label} line={false} prefetch={prefetch} />
          )}
        </div>
      )}
      <div
        ref={clusterRef}
        data-slot="controls"
        className={cn(
          "flex items-center gap-2 empty:hidden",
          density === "stacked" ? "order-2 mt-3 w-full flex-wrap justify-start" : "ml-auto shrink-0",
          hasTabs && density !== "stacked" && "mb-1.5",
        )}
      >
        <ControlsCluster controls={all} density={density} label={label} inPageMenu={hasPageBar && tabs.size !== "sm"} />
      </div>
      {settings && (
        <div
          ref={settingsRef}
          data-slot="settings"
          className={cn("shrink-0 self-end", (all.length === 0 || density === "stacked") && "ml-auto")}
        >
          <Tabs
            label={settings.label ?? "Settings"}
            line={false}
            prefetch={prefetch}
            items={[{ ...settings, label: settings.label ?? "Settings", icon: Settings, iconOnly: true }]}
          />
        </div>
      )}
      {hasTabs && <span data-slot="line" aria-hidden className="order-1 -mt-px h-px basis-full bg-muted" />}
    </div>
  );
}
