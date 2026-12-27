import { PageTitle } from "~/components/PageTitle";
import { InboxEmpty } from "~/email/components/EmailEmptyStates";
import { HuntSpot } from "~/components/activities/HuntSpot";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  useFetcher,
  useLoaderData,
  useNavigate,
  useNavigation,
  useRevalidator,
  useSearchParams,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import {
  ArrowLeft,
  FileText,
  Inbox,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  PenSquare,
  Send,
  Settings2,
  ShieldAlert,
  Trash2,
  Mail,
  Sparkles,
  X,
} from "lucide-react";
import type { Route } from "./+types/email";
import { loadEmailPage, submitEmailAction, type FeedCursor, type FeedThread } from "~/email/lib/email.server";
import { Button, buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { LoadMore } from "~/components/ui/Pager";
import { Tooltip } from "~/components/ui/floating";
import { SearchInput } from "~/components/ui/SearchInput";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { flagCodec, usePersistedState } from "~/hooks/usePersistedState";
import { AccountsModal, connectHref } from "~/email/components/AccountsModal";
import { PersonalInboxConsent } from "~/email/components/PersonalInboxConsent";
import { UnreadBadge } from "~/email/components/UnreadBadge";
import { Composer } from "~/email/components/Composer";
import { ThreadView } from "~/email/components/ThreadView";
import { MobileMailboxPicker } from "~/email/components/MobileMailboxPicker";
import { inboxDot, recipientDirectory, senderName, shortDate } from "~/email/lib/format";
import { MAIL_FOLDERS, type MailFolderKey } from "~/email/lib/folders";
import { mergeFeed, pushedOff, threadRef } from "~/email/lib/feed";

export const meta: Route.MetaFunction = () => [{ title: "Email · DALI OS" }];

export const handle = { fitViewport: true, flushPane: true };

export async function loader({ request }: Route.LoaderArgs) {
  return loadEmailPage(request);
}

export async function action({ request }: Route.ActionArgs) {
  return submitEmailAction(request);
}

// Reloading with the thread still open would mark it read again.
export function shouldRevalidate({ formData, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  const intent = formData?.get("intent");
  return intent === "archive" || intent === "markUnread" ? false : defaultShouldRevalidate;
}

type ThreadAction = "archive" | "markUnread";

const RAIL_COLLAPSED_KEY = "email.railCollapsed";
const isBoolean = (v: unknown): v is boolean => typeof v === "boolean";

const FOLDER_ICONS: Record<MailFolderKey, typeof Inbox> = {
  inbox: Inbox,
  sent: Send,
  all: Mail,
  spam: ShieldAlert,
  trash: Trash2,
};

// "Ada <ada@x.com>, Bo <bo@x.com>" → "To Ada +1"
function recipientLabel(to: string): string {
  const people = to.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).filter((p) => p.trim());
  if (people.length === 0) return "(no recipient)";
  return `To ${senderName(people[0])}${people.length > 1 ? ` +${people.length - 1}` : ""}`;
}

const CONNECT_ERRORS: Record<string, string> = {
  wrong_account: "That's a different Google account than the inbox you picked.",
  scope_denied: "Gmail access wasn't granted. Try again and allow it.",
  forbidden: "You can't connect that inbox.",
};

export default function EmailPage() {
  const data = useLoaderData<typeof loader>();
    const [params] = useSearchParams();
  const navigate = useNavigate();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const threadActions = useFetcher<{ ok?: boolean; error?: string }>();
  const toast = useToast();
  const timeZone = useUserTimeZone();
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  // ?compose=<address> opens a new message to that address; ?from=<address>
  // picks the sending inbox when the viewer has it. Both are deep-link entry
  // points (e.g. "Write email" on an applicant page).
  const [composing, setComposing] = useState<string | null>(
    params.get("compose") != null ? "new" : null,
  );
  const confirmLeave = useRef<(() => Promise<boolean>) | null>(null);
  const composeTo = params.get("compose");
  const [search, setSearch] = useState(data.ask || data.query);
  const [searching, setSearching] = useState(false);
  const [railCollapsed, setRailCollapsed] = usePersistedState(RAIL_COLLAPSED_KEY, false, isBoolean, flagCodec);
  const [readerExpanded, setReaderExpanded] = useState(false);
  // Pages past the loader's first one, kept only while the list shows the same mail.
  const [older, setOlder] = useState<{ scope: string; threads: FeedThread[]; next: FeedCursor } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const inboxes = data.accounts.filter((a) => !a.archived);
  const connected = inboxes.filter((a) => a.connected);
  const dotFor = (accountId: string) => inboxDot(data.accounts.findIndex((a) => a.id === accountId));
  const labelFor = (accountId: string) => data.accounts.find((a) => a.id === accountId)?.label ?? "";
  const selectedRef = params.get("t");
  const openDraft = data.drafts.find((d) => d.id === composing);
  const readerOpen = Boolean(composing || selectedRef);
  const expanded = readerOpen && readerExpanded;
  const totalUnread = Object.values(data.unread).reduce((sum, n) => sum + n, 0);
  const openInbox = data.accounts.find((a) => a.id === data.inbox);
  const personalInbox = data.accounts.find((a) => a.kind === "Personal");
  const scope = [data.view, data.inbox, data.folder, data.query, params.get("in")].join("|");
  const paged = older?.scope === scope ? older : null;
  const threads = useMemo(
    () => (paged ? mergeFeed(data.feed.threads, paged.threads) : data.feed.threads),
    [data.feed.threads, paged],
  );
  const nextPage = paged ? paged.next : data.feed.next;

  const directory = useMemo(() => {
    const selectedMessages = data.selected && !data.selected.error ? data.selected.messages : [];
    return recipientDirectory(
      [
        ...threads.map((t) => t.from),
        ...selectedMessages.flatMap((m) => [m.from, m.to, m.cc]),
        ...data.drafts.flatMap((d) => [d.to, d.cc, d.bcc]),
      ],
      data.accounts.map((a) => a.address),
    );
  }, [threads, data.selected, data.drafts, data.accounts]);

  const expandButton = (
    <IconButton
      label={expanded ? "Show message list" : "Expand message"}
      icon={expanded ? Minimize2 : Maximize2}
      className="hidden md:inline-flex"
      onClick={() => setReaderExpanded((v) => !v)}
    />
  );

  const firstPage = useRef({ scope, threads: data.feed.threads });
  useEffect(() => {
    const prev = firstPage.current;
    firstPage.current = { scope, threads: data.feed.threads };
    if (prev.scope !== scope) {
      setOlder(null);
      return;
    }
    const dropped = pushedOff(prev.threads, data.feed.threads);
    if (dropped.length > 0) setOlder((o) => o && { ...o, threads: [...o.threads, ...dropped] });
  }, [scope, data.feed.threads]);

  // The loader marks an opened thread read on its first page; older pages are
  // held here, so they follow along by hand.
  const setOlderUnread = (ref: string, unread: boolean) =>
    setOlder((o) => o && { ...o, threads: o.threads.map((t) => (threadRef(t) === ref ? { ...t, unread } : t)) });

  useEffect(() => {
    if (selectedRef) setOlderUnread(selectedRef, false);
  }, [selectedRef]);

  const lastSelected = useRef(selectedRef);
  useEffect(() => {
    if (lastSelected.current === selectedRef) return;
    lastSelected.current = selectedRef;
    if (selectedRef) setComposing(null);
  }, [selectedRef]);

  const compose = async (id: string | null) => {
    if (id === composing) return;
    if (confirmLeave.current && !(await confirmLeave.current())) return;
    setComposing(id);
  };

  const actedOn = useRef<{ intent: ThreadAction; ref: string } | null>(null);
  const onThreadAction = (intent: ThreadAction) => {
    if (!selectedRef || !data.selected) return;
    const { accountId, threadId } = data.selected;
    actedOn.current = { intent, ref: selectedRef };
    threadActions.submit({ intent, accountId, threadId }, { method: "post" });
  };

  useEffect(() => {
    const acted = actedOn.current;
    if (threadActions.state !== "idle" || !threadActions.data || !acted) return;
    actedOn.current = null;
    if (threadActions.data.error) {
      toast.error(threadActions.data.error);
      return;
    }
    if (acted.intent === "markUnread") setOlderUnread(acted.ref, true);
    // Archiving only takes a thread out of the plain Inbox view.
    else if (data.folder === "inbox" && !data.query) {
      setOlder((o) => o && { ...o, threads: o.threads.filter((t) => threadRef(t) !== acted.ref) });
    }
    if (selectedRef === acted.ref && navigation.state === "idle") navigate(withParams({ t: null }));
    else void revalidator.revalidate();
  }, [threadActions.state, threadActions.data]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const query = new URLSearchParams(params);
      query.set("cursor", JSON.stringify(nextPage));
      const res = await fetch(`/api/email/threads?${query}`);
      if (!res.ok) throw new Error(`Load more failed (${res.status})`);
      const page = (await res.json()) as typeof data.feed;
      if (page.errors.length > 0) toast.error(`Couldn't load more from ${page.errors.map(labelFor).join(", ")}.`);
      setOlder((o) => ({
        scope,
        threads: [...(o?.scope === scope ? o.threads : []), ...page.threads],
        next: page.next,
      }));
    } catch {
      toast.error("Couldn't load more mail. Try again.");
    } finally {
      setLoadingMore(false);
    }
  };

  const toggleRail = () => setRailCollapsed((v) => !v);

  useEffect(() => {
    const error = params.get("mail_error");
    if (error) toast.error(CONNECT_ERRORS[error] ?? "Couldn't connect that inbox. Try again.");
    if (params.get("mail_connected")) toast.success("Inbox connected");
    if (error || params.get("mail_connected")) {
      const next = new URLSearchParams(params);
      next.delete("mail_error");
      next.delete("mail_connected");
      navigate({ search: next.toString() }, { replace: true });
    }
  }, [params, navigate, toast]);

  // One-shot params: once the composer is open they'd otherwise ride along on
  // every later navigation and reopen it on refresh.
  useEffect(() => {
    if (params.get("compose") == null && params.get("from") == null) return;
    const next = new URLSearchParams(params);
    next.delete("compose");
    next.delete("from");
    navigate(`?${next.toString()}`, { replace: true });
  }, [params, navigate]);

  const withParams = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    return `?${next.toString()}`;
  };

  const clearSearch = () => {
    setSearch("");
    if (data.query) navigate(withParams({ q: null, ask: null, in: null, t: null }));
  };

  const runSearch = async () => {
    const text = search.trim();
    if (!text) {
      navigate(withParams({ q: null, ask: null, in: null, t: null }));
      return;
    }
    if (!data.aiEnabled) {
      navigate(withParams({ q: text, ask: null, in: null, t: null, view: null }));
      return;
    }
    setSearching(true);
    try {
      const res = await fetch("/api/ai/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ task: "search", text }),
      });
      const result = (await res.json()) as { query?: string; accounts?: string[]; error?: string };
      if (!res.ok || !result.query) {
        if (result.error) toast.error(result.error);
        navigate(withParams({ q: text, ask: null, in: null, t: null, view: null }));
        return;
      }
      const picked = result.accounts?.length ? result.accounts.join(",") : null;
      navigate(
        withParams({
          q: result.query,
          ask: text,
          in: picked,
          ...(picked ? { inbox: null } : {}),
          t: null,
          view: null,
        }),
      );
    } finally {
      setSearching(false);
    }
  };

  const railItem = (active: boolean) =>
    cn(
      "flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left text-sm transition-colors",
      active ? "bg-muted font-semibold text-foreground" : "text-os-muted hover:bg-os-hover hover:text-foreground",
    );

  const loadingList = navigation.state === "loading" && navigation.location?.pathname === "/email";

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 p-4 md:p-6">
      <div className="flex items-center gap-3">
        <PageTitle hidden>Email</PageTitle>
        <HuntSpot spot="email-inbox" />
        <div className="ml-auto flex items-center gap-2">
          <IconButton label="Inboxes" icon={Settings2} onClick={() => setAccountsOpen(true)} />
          <Button onClick={() => void compose("new")} disabled={connected.length === 0}>
            <PenSquare className="size-icon-sm" />
            Compose
          </Button>
        </div>
      </div>

      {data.mailHidden && (
        <div className="shrink-0 rounded-lg border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
          Mail is hidden while you are impersonating this member. Their inboxes are listed but no
          messages are loaded.
        </div>
      )}

      {inboxes.length === 0 ? (
        <div className="mx-auto mt-10 flex max-w-md flex-col items-center gap-3 rounded-os-card bg-card p-8 text-center border border-border">
          <Inbox className="size-icon-xl text-os-muted" />
          <p className="text-lg font-medium text-foreground">One inbox for all your mail</p>
          <p className="text-sm text-os-muted">
            Your project inboxes show up here while you&apos;re staffed, along with any shared inboxes you join.
          </p>
          <Button onClick={() => setAccountsOpen(true)}>Connect an inbox</Button>
          {import.meta.env.DEV && (
            <Link to="?demo=1" className="text-xs text-os-muted underline hover:text-foreground">
              Preview with sample mail
            </Link>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 gap-4">
          <nav
            className={cn(
              "hidden shrink-0 flex-col gap-1 overflow-y-auto",
              !expanded && "md:flex",
              railCollapsed ? "w-auto" : "w-56",
            )}
            aria-label="Inboxes"
          >
            <div className={cn("mb-1 flex h-9 shrink-0 items-center gap-2", !railCollapsed && "pl-3")}>
              {!railCollapsed && <span className="text-xs font-semibold text-os-muted">Mailboxes</span>}
              <IconButton
                label={railCollapsed ? "Show inboxes" : "Hide inboxes"}
                icon={railCollapsed ? PanelLeftOpen : PanelLeftClose}
                className="ml-auto"
                onClick={toggleRail}
              />
            </div>
            {!railCollapsed && (
              <>
                <Link to={withParams({ inbox: null, view: null, t: null })} className={railItem(!data.inbox && data.view === "inbox")}>
                  <Inbox className="size-icon" />
                  All inboxes
                  <UnreadBadge count={totalUnread} className="ml-auto" />
                </Link>
                {inboxes.map((a) => (
                  <Link
                    key={a.id}
                    to={withParams({ inbox: a.id, view: null, t: null, in: null })}
                    className={railItem(data.inbox === a.id)}
                    title={a.address}
                  >
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", a.connected ? dotFor(a.id) : "bg-muted-foreground")} />
                    <span className="truncate">{a.label}</span>
                    <UnreadBadge count={data.unread[a.id] ?? 0} className="ml-auto" />
                  </Link>
                ))}
                <span className="mt-3 px-3 pb-1 text-xs font-semibold text-os-muted">
                  Folders
                </span>
                {MAIL_FOLDERS.map((f) => {
                  const Icon = FOLDER_ICONS[f.key];
                  return (
                    <Fragment key={f.key}>
                      <Link
                        to={withParams({ folder: f.key === "inbox" ? null : f.key, view: null, t: null })}
                        className={railItem(data.view === "inbox" && data.folder === f.key)}
                      >
                        <Icon className="size-icon" />
                        {f.label}
                      </Link>
                      {f.key === "sent" && (
                        <Link to={withParams({ view: "drafts", t: null })} className={railItem(data.view === "drafts")}>
                          <FileText className="size-icon" />
                          Drafts
                          {data.drafts.length > 0 && <span className="ml-auto text-xs">{data.drafts.length}</span>}
                        </Link>
                      )}
                    </Fragment>
                  );
                })}
              </>
            )}
          </nav>

          <section
            className={cn(
              "min-h-0 w-full min-w-0 flex-col gap-3",
              !readerOpen ? "flex flex-1" : expanded ? "hidden" : "hidden md:flex md:w-[360px] md:shrink-0",
            )}
            aria-label="Messages"
          >
            <MobileMailboxPicker
              inboxes={inboxes}
              inbox={data.inbox}
              folder={data.view === "drafts" ? "drafts" : data.folder}
              draftCount={data.drafts.length}
              onInbox={(id) =>
                navigate(withParams(id ? { inbox: id, view: null, t: null, in: null } : { inbox: null, view: null, t: null }))
              }
              onFolder={(key) =>
                navigate(
                  withParams(
                    key === "drafts"
                      ? { view: "drafts", t: null }
                      : { folder: key === "inbox" ? null : key, view: null, t: null },
                  ),
                )
              }
            />
            <form
              className="relative"
              onSubmit={(e) => {
                e.preventDefault();
                runSearch();
              }}
            >
              <SearchInput
                size="sm"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  // Emptying the box drops the search; no Enter needed.
                  if (!e.target.value.trim() && data.query) {
                    navigate(withParams({ q: null, ask: null, in: null, t: null }), { replace: true });
                  }
                }}
                placeholder={data.aiEnabled ? "Search in plain English" : "Search mail"}
                aria-label="Search mail"
                // The Gmail query an AI search turned into, for the curious.
                title={data.ask ? `Searching: ${data.query}` : undefined}
                className="pr-9 [&::-webkit-search-cancel-button]:hidden"
                disabled={searching}
              />
              {searching ? (
                <Sparkles
                  aria-label="Searching"
                  className="absolute right-3 top-1/2 size-icon-sm -translate-y-1/2 animate-pulse text-os-accent-ink"
                />
              ) : (
                (data.query || search) && (
                  <IconButton
                    label="Clear search"
                    icon={X}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2"
                    onClick={clearSearch}
                  />
                )
              )}
            </form>
            {data.feed.errors.length > 0 && (
              <p className="rounded-lg bg-muted px-3 py-2 text-xs text-foreground">
                Couldn't load {data.feed.errors.map(labelFor).join(", ")}. Reconnect it from Inboxes.
              </p>
            )}

            <div className={cn("min-h-0 flex-1 overflow-y-auto rounded-os-card bg-card py-2 pl-2 pr-3 border border-border", loadingList && "opacity-60")}>
              {data.view === "drafts" ? (
                data.drafts.length === 0 ? (
                  <p className="p-6 text-center text-sm text-os-muted">No drafts</p>
                ) : (
                  data.drafts.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() =>
                        d.threadId ? navigate(withParams({ t: `${d.accountId}~${d.threadId}` })) : void compose(d.id)
                      }
                      className="flex w-full flex-col gap-0.5 border-b border-border px-3 py-3 first:rounded-t-os-item last:rounded-b-os-item last:border-b-0 text-left hover:bg-os-hover"
                    >
                      <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                        <Tooltip content={labelFor(d.accountId)}>
                          <span className={cn("h-2 w-2 shrink-0 rounded-full", dotFor(d.accountId))} />
                        </Tooltip>
                        <span className="truncate">{d.subject || (d.threadId ? "Reply" : "(no subject)")}</span>
                        <span className="ml-auto shrink-0 text-xs font-normal text-os-muted">{shortDate(d.updatedAt, timeZone)}</span>
                      </span>
                      <span className="truncate text-xs text-os-muted">
                        {d.shared ? `Shared · ${d.mine ? "you" : d.author}` : "Only you"} · {d.body.slice(0, 80)}
                      </span>
                    </button>
                  ))
                )
              ) : openInbox && !openInbox.connected ? (
                <div className="flex flex-col items-center gap-3 p-6 text-center">
                  <p className="text-sm text-os-muted">Sign in to {openInbox.address} to see its mail here.</p>
                  {openInbox.kind === "Personal" ? (
                    <Button variant="secondary" onClick={() => setConsentOpen(true)}>
                      Connect
                    </Button>
                  ) : (
                    <a
                      className={buttonClasses("secondary")}
                      href={connectHref(
                        openInbox.kind === "Shared" ? `shared:${openInbox.id}` : `project:${openInbox.projectId}`,
                      )}
                    >
                      Sign in
                    </a>
                  )}
                </div>
              ) : threads.length === 0 ? (
                <InboxEmpty hasInbox={connected.length > 0} onClearSearch={data.query ? clearSearch : undefined} />
              ) : (
                <>
                  {threads.map((t) => {
                    const ref = threadRef(t);
                    return (
                      <Link
                        key={ref}
                        to={withParams({ t: ref })}
                        preventScrollReset
                        className={cn(
                          "flex flex-col gap-0.5 border-b border-border px-3 py-3 first:rounded-t-os-item last-of-type:rounded-b-os-item last-of-type:border-b-0 hover:bg-os-hover",
                          selectedRef === ref && "bg-os-hover",
                        )}
                      >
                        <span className="flex items-center gap-2">
                          {t.unread && (
                            <Tooltip content={labelFor(t.accountId)}>
                              <span className={cn("h-2 w-2 shrink-0 rounded-full", dotFor(t.accountId))} />
                            </Tooltip>
                          )}
                          <span className={cn("truncate text-sm text-foreground", t.unread && "font-semibold")}>
                            {data.folder === "sent" ? recipientLabel(t.to) : senderName(t.from)}
                            {t.messageCount > 1 && <span className="ml-1 text-xs font-normal text-os-muted">{t.messageCount}</span>}
                          </span>
                          <span className="ml-auto shrink-0 text-xs text-os-muted">{shortDate(t.date, timeZone)}</span>

                        </span>
                        <span className={cn("truncate text-sm", t.unread ? "font-semibold text-foreground" : "text-foreground")}>
                          {t.subject}
                        </span>
                        <span className="truncate text-xs text-os-muted">{t.snippet}</span>
                      </Link>
                    );
                  })}
                  <LoadMore hasMore={Object.keys(nextPage).length > 0} onLoadMore={loadMore} loading={loadingMore} />
                </>
              )}
            </div>
          </section>

          <section className={cn("min-h-0 min-w-0 flex-1 overflow-y-auto", !readerOpen && "hidden")} aria-label="Reader">
            {readerOpen && (
              <Button
                variant="ghost"
                className="mb-2 md:hidden"
                onClick={() => (composing ? void compose(null) : navigate(withParams({ t: null })))}
              >
                <ArrowLeft className="size-icon-sm" />
                Back
              </Button>
            )}
            {composing ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-start gap-3">
                  <h2 className="flex-1 text-2xl font-medium text-foreground">
                    {openDraft ? "Draft" : "New message"}
                  </h2>
                  {expandButton}
                </div>
                <Composer
                  key={composing}
                  accounts={inboxes}
                  accountId={
                    openDraft?.accountId ??
                    connected.find((a) => a.address.toLowerCase() === params.get("from")?.toLowerCase())?.id ??
                    data.inbox ??
                    connected[0]?.id ??
                    ""
                  }
                  threadId={null}
                  draft={openDraft}
                  replyTo={openDraft ? undefined : composeTo ?? undefined}
                  aiEnabled={data.aiEnabled}
                  directory={directory}
                  confirmLeaveRef={confirmLeave}
                  onDone={() => setComposing(null)}
                />
              </div>
            ) : data.selected ? (
              data.selected.error ? (
                <p className="p-6 text-sm text-os-muted">Couldn't open this thread. Try again.</p>
              ) : (
                <ThreadView
                  key={selectedRef}
                  thread={data.selected}
                  accounts={inboxes}
                  drafts={data.drafts}
                  aiEnabled={data.aiEnabled}
                  directory={directory}
                  expandButton={expandButton}
                  confirmLeaveRef={confirmLeave}
                  acting={threadActions.state !== "idle"}
                  onThreadAction={onThreadAction}
                />
              )
            ) : null}
          </section>
        </div>
      )}

      {accountsOpen && (
        <AccountsModal
          data={data}
          onClose={() => setAccountsOpen(false)}
          onConnectPersonal={() => {
            setAccountsOpen(false);
            setConsentOpen(true);
          }}
        />
      )}
      {consentOpen && personalInbox && (
        <PersonalInboxConsent address={personalInbox.address} onClose={() => setConsentOpen(false)} />
      )}
    </div>
  );
}
