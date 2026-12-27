import { confidentialityCleared, getCycleConfidentialityState } from "~/hiring/lib/confidentiality";
import {
  applicationContextAccess,
  buildApplicationContext,
  findApplicationForContext,
} from "~/hiring/lib/application-full-context.server";
import { getApiBaseUrl } from "~/lib/app-env";
import { McpNotFoundError, McpForbiddenError } from "../../registry";

export const GET_APPLICATION_TOOL = {
  name: "get_application",
  description:
    "Get the full context for a domain application: answers, reviews, decisions, every interview round (newest first), and rubric criteria. In-progress reviews, unreleased decisions, interviewer rec notes and the prep note are for leads only. During blind review a reviewer gets no identifying answers, and uploads and links come as DALI OS addresses. Requires cycle access and a signed confidentiality agreement.",
  inputSchema: {
    type: "object" as const,
    properties: {
      domainApplicationId: {
        type: "string",
        minLength: 1,
        description: "DomainApplication.id, as returned by `list_applications`.",
      },
    },
    required: ["domainApplicationId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

type Input = { domainApplicationId: string };

export async function runGetApplication(userId: string, input: Input): Promise<unknown> {
  const da = await findApplicationForContext(input.domainApplicationId);
  if (!da) throw new McpNotFoundError("Domain application not found");

  const access = await applicationContextAccess(userId, da);
  if (!access.ok) {
    throw new McpForbiddenError(
      access.reason === "cycle" ? "No access to this cycle" : "No access to this application's domain",
    );
  }

  const confState = await getCycleConfidentialityState(userId, da.application.applicationCycleId);
  if (!confidentialityCleared(confState)) {
    throw new McpForbiddenError(
      `Confidentiality agreement required (${confState.status}). Sign it in the web app first.`,
    );
  }

  const context = await buildApplicationContext(da, access.canSeeLeadsOnly, getApiBaseUrl());
  const { blinded: _blinded, ...shown } = context;
  return {
    ...shown,
    interviews: context.interviews.map((iv) => ({
      id: iv.id,
      status: iv.status,
      startTime: iv.startTime.toISOString(),
      endTime: iv.endTime.toISOString(),
      location: iv.room?.name ?? "Online",
      jointNotes: iv.jointNotes,
      assignments: iv.assignments.map((a) => ({
        id: a.id,
        interviewer: a.cycleInterviewer.user,
        recNotes: a.recNotes,
      })),
    })),
  };
}
