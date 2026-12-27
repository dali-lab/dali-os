import { getOrCreateKindBoard } from "./kind-board.server";

export function getCoreBoardProject(): Promise<{ id: string; name: string }> {
  return getOrCreateKindBoard({ name: "Core", kind: "CoreBoard" });
}
