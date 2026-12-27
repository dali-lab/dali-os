import { Button } from "~/components/ui/Button";
import { Notice, type NoticeTone } from "~/components/ui/Notice";
import { shortDate, statusDetail, type InfraView } from "~/lib/infra/infra-view";

function Banner({ tone, title, detail, action }: { tone: NoticeTone; title: string; detail: string; action?: React.ReactNode }) {
  return (
    <Notice tone={tone} action={action}>
      <p className="font-semibold">{title}</p>
      {detail && <p className="text-muted-foreground">{detail}</p>}
    </Notice>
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
        tone="warning"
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
        tone="danger"
        title={line.headline}
        detail={line.detail}
        action={level === "stopped" && core ? <Button onClick={onRaiseLimit}>Raise limit</Button> : undefined}
      />,
    );
  } else if (!view.flyStaleSince) {
    banners.push(
      <Banner
        key="ok"
        tone="success"
        title={line.headline}
        detail={statusDetail(view, now)}
      />,
    );
  }
  return <div className="flex flex-col gap-3">{banners}</div>;
}
