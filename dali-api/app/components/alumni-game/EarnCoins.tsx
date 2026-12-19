import { Link } from "react-router";
import coinArt from "~/assets/alumni-lab/ui/icon-coin.png";
import { EARNING } from "./earning";

export function EarnCoins({ journeys }: { journeys: boolean }) {
  return (
    <div className="ag-earn">
      <p className="ag-earn-intro">Earn coins for what you do in DALI OS. Each one pays once a term, and coins show up within a few minutes.</p>
      <ul className="ag-earn-list">
        {EARNING.map((rule) => {
          const href = rule.reason === "journey_step" && !journeys ? undefined : rule.href;
          return (
            <li key={rule.reason} className="ag-earn-row">
              <span className="ag-earn-coins">
                <img className="ag-px-icon" src={coinArt} alt="" />+{rule.coins}
              </span>
              <span className="ag-earn-text">
                <span className="ag-earn-label">{rule.label}</span>
                <span className="ag-earn-how">
                  {rule.how}
                </span>
              </span>
              {href ? (
                <Link to={href} className="ag-px-btn ag-px-cream ag-earn-go" aria-label={`Go: ${rule.label}`}>
                  Go
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
