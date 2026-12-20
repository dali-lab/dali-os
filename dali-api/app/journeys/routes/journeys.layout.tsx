import { Outlet, useMatches } from "react-router";

export type JourneysLayoutHandle = { plainGround?: boolean };

export default function JourneysLayout() {
  const plain = useMatches().some((m) => (m.handle as JourneysLayoutHandle | undefined)?.plainGround);
  return (
    <div className="os-glass-scope flex min-h-0 flex-1 flex-col">
      {!plain && <div className="os-glass-backdrop" aria-hidden />}
      <Outlet />
    </div>
  );
}
