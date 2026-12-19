import { useContext } from "react";
import { UNSAFE_DataRouterStateContext } from "react-router";
import coinArt from "~/assets/alumni-lab/ui/icon-coin.png";
import { Tooltip } from "~/components/ui/floating";
import { earningFor, type EarnReason } from "./earning";

export function CoinBadge({ reason }: { reason: EarnReason }) {
  const layout = useContext(UNSAFE_DataRouterStateContext)?.loaderData["routes/layout"] as { hasPixelAvatar?: boolean } | undefined;
  if (!layout?.hasPixelAvatar) return null;
  const rule = earningFor(reason);
  const tip = `${rule.coins} coins for your pixel avatar. ${rule.how}`;
  return (
    <Tooltip content={tip} variant="rich">
      <span
        tabIndex={0}
        aria-label={tip}
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-os-container bg-os-card px-2 py-0.5 text-xs font-semibold text-os-amber"
      >
        <img src={coinArt} alt="" className="h-3.5 w-3.5 [image-rendering:pixelated]" />+{rule.coins}
      </span>
    </Tooltip>
  );
}
