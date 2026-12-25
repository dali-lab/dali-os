import { AlertTriangle, Check, OctagonAlert } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { shortDate, statusDetail, type InfraView } from "~/lib/infra/infra-view";

const TONES = {
  neutral: "border border-border bg-card",
  red: "bg-destructive/10",
  amber: "bg-os-amber/10",
} as const;

function Banner({
  tone,
  icon,
  title,
  detail,
  action,
}: {
  tone: keyof typeof TONES;
  icon: React.ReactNode;
  title: string;
  detail: string;
  action?: React.ReactNode;
}) {
  return (
    <div role="status" className={`flex items-center gap-4 rounded-os-card px-5 py-4 ${TONES[tone]}`}>
      {icon}
      <div className="min-w-0 flex-1">
        <p className="text-lg font-medium text-foreground">{title}</p>
        {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
      </div>
      {action}
    </div>
  );
}

export function InfraStatusBanners({
  view,
  core,
  now,
  flyOrg,
  onRaiseLimit,
  onPasteToken,
}: {
  view: InfraView;
  core: boolean;
  now: Date;
  flyOrg: string | null;
  onRaiseLimit: () => void;
  onPasteToken: () => void;
}) {
  const { level, line } = view.status;
  const banners: React.ReactNode[] = [];

  if (view.flyStaleSince) {
    banners.push(
      <Banner
        key="fly"
        tone="amber"
        icon={<AlertTriangle className="size-icon-xl shrink-0 text-os-amber" aria-hidden />}
        title={`Fly apps were last checked ${shortDate(view.flyStaleSince)}`}
        detail={`The ${flyOrg ?? "Fly"} org token stopped working ${shortDate(view.flyStaleSince)}`}
        action={core ? <Button onClick={onPasteToken}>Paste a new token</Button> : undefined}
      />,
    );
  }
  if (level === "stopped" || level === "down") {
    banners.push(
      <Banner
        key="problem"
        tone="red"
        icon={<OctagonAlert className="size-icon-xl shrink-0 text-destructive" aria-hidden />}
        title={line.headline}
        detail={line.detail}
        action={level === "stopped" && core ? <Button onClick={onRaiseLimit}>Raise limit</Button> : undefined}
      />,
    );
  } else if (!view.flyStaleSince) {
    banners.push(
      <Banner
        key="ok"
        tone="neutral"
        icon={
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-os-green/15 text-os-green">
            <Check className="size-icon-lg" aria-hidden />
          </span>
        }
        title={line.headline}
        detail={statusDetail(view, now)}
      />,
    );
  }
  return <div className="flex flex-col gap-3">{banners}</div>;
}
