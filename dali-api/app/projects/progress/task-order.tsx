import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

type TaskOrder = { order: string[] | null; setOrder: (ids: string[] | null) => void };

const TaskOrderContext = createContext<TaskOrder | null>(null);

export function TaskOrderProvider({ children }: { children: ReactNode }) {
  const [order, setOrder] = useState<string[] | null>(null);
  const value = useMemo(() => ({ order, setOrder }), [order]);
  return <TaskOrderContext.Provider value={value}>{children}</TaskOrderContext.Provider>;
}

export function useTaskOrder(): string[] | null {
  return useContext(TaskOrderContext)?.order ?? null;
}

export function useRegisterTaskOrder(ids: readonly string[]) {
  const setOrder = useContext(TaskOrderContext)?.setOrder;
  const key = ids.join("\u0000");
  useEffect(() => {
    setOrder?.(key ? key.split("\u0000") : []);
    return () => setOrder?.(null);
  }, [setOrder, key]);
}
