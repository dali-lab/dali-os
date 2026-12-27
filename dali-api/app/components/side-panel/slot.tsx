import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

export type SidePanelSlot = {
  element: HTMLElement | null;
  occupied: boolean;
  setOccupied: (occupied: boolean) => void;
};

const SlotContext = createContext<SidePanelSlot | null>(null);

export function useSidePanelSlot(): SidePanelSlot | null {
  return useContext(SlotContext);
}

export function SidePanelSlotProvider({ children }: { children: ReactNode }) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [occupied, setOccupied] = useState(false);
  const value = useMemo(() => ({ element, occupied, setOccupied }), [element, occupied]);
  return (
    <SlotContext.Provider value={value}>
      {children}
      <div ref={setElement} data-side-panel-slot="" className="contents" />
    </SlotContext.Provider>
  );
}

export function SidePanelSlotVisibility({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  const slot = useContext(SlotContext);
  return <SlotContext.Provider value={hidden ? null : slot}>{children}</SlotContext.Provider>;
}
