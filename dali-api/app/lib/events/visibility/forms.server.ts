import { canBuildForm, canSeeForm } from "~/forms/lib/form-access.server";
import type { VisibilityRule } from "../types";

export const FORMS_VISIBILITY = {
  "forms-view": (event, viewer, request) => canSeeForm(viewer.userId, event.entityId, request),
  "forms-builder": (event, viewer, request) => canBuildForm(viewer.userId, event.entityId, request),
} as const satisfies Record<string, VisibilityRule>;
