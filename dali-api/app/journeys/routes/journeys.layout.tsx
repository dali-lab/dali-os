import { Outlet } from "react-router";

/** The tinted ground every journey page's glass surfaces blur. */
export default function JourneysLayout() {
  return (
    <div className="os-glass-scope flex min-h-0 flex-1 flex-col">
      <div className="os-glass-backdrop" aria-hidden />
      <Outlet />
    </div>
  );
}
