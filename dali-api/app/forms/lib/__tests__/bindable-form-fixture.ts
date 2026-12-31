import type { BindableForm } from "../form-picker";

export function bindableForm(over: Partial<BindableForm> & { id: string; name: string }): BindableForm {
  return { published: true, createdAt: "2026-04-30T12:00:00Z", usedBy: ["Fall 2026 Hiring"], lastUsedBy: [], questionCount: null, ...over };
}
