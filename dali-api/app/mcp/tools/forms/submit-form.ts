import {
  formAccessMeta,
  formFillAccess,
  submitMemberForm,
} from "~/forms/lib/public-form";
import { applicantFillRedirect } from "~/forms/lib/form-usages.server";
import {
  McpError,
  McpForbiddenError,
  McpNotFoundError,
  McpInvalidError,
  type McpCtx,
  type McpTool,
} from "../../registry";

export const SUBMIT_FORM_TOOL = {
  name: "submit_form",
  description:
    "Submit a response to a published form addressed by its public token. Access is audience-gated (Members / SignedIn / Groups / Public). Always submits as the authenticated caller — no anonymous path.",
  inputSchema: {
    type: "object" as const,
    properties: {
      token: {
        type: "string",
        description: "The form's public token (from the fill URL).",
      },
      versionId: {
        type: "string",
        description: "The form version ID to submit against (versionId from get_form with token).",
      },
      answers: {
        type: "object",
        description: "Answer map: question key → answer value. Checkbox answers are an array of strings.",
        additionalProperties: true,
      },
    },
    required: ["token", "versionId", "answers"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

type Args = {
  token: string;
  versionId: string;
  answers: Record<string, unknown>;
};

export async function runSubmitForm(ctx: McpCtx, args: Args) {
  const meta = await formAccessMeta(args.token);
  if (!meta) {
    throw new McpNotFoundError("Form not found or not published");
  }

  const elsewhere = await applicantFillRedirect(meta.id);
  if (elsewhere) {
    throw new McpError(`This form is filled out at ${elsewhere}.`, 409);
  }

  const access = await formFillAccess(meta, ctx.user.id);
  if (access === "denied" || access === "login") {
    throw new McpForbiddenError("You are not permitted to fill this form");
  }

  const result = await submitMemberForm({
    token: args.token,
    versionId: args.versionId,
    userId: ctx.user.id,
    answers: args.answers,
  });

  if (!("ok" in result)) {
    const r = result as { error: string; status: number };
    if (r.status === 404) throw new McpNotFoundError(r.error);
    throw new McpInvalidError(r.error);
  }

  return { ok: true };
}

export const SUBMIT_FORM: McpTool = {
  def: SUBMIT_FORM_TOOL,
  run: (ctx: McpCtx, args) => runSubmitForm(ctx, args as Args),
};
