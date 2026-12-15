import { useEffect, useRef, useState } from "react";

/** A counter that ticks each time `value` changes after the first render, for
 *  replaying a one-shot animation by using it as a React key: a tally that
 *  pops when someone is marked present, and stays still on page load. */
export function useBump(value: unknown): number {
  const first = useRef(true);
  const [bumps, setBumps] = useState(0);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setBumps((n) => n + 1);
  }, [value]);
  return bumps;
}
