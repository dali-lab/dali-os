import { z } from "zod";
import type { EventDef } from "../types";

const post = (label: string, data: z.ZodType = z.object({})) =>
  ({ label, area: "community", entity: "OpportunityPost", data, visibility: "community-lab", audit: false }) as const;

export const COMMUNITY_EVENTS = {
  "opportunity.post.created": post("Opportunity posted", z.object({ kind: z.enum(["Job", "ChatAsk", "DaliUpdate"]) })),
  "opportunity.post.closed": post(
    "Opportunity closed",
    z.object({ reason: z.enum(["author", "unanswered", "dead_link", "expired"]) }),
  ),
  "opportunity.post.reopened": post("Opportunity kept open"),
  "opportunity.post.deleted": post("Opportunity deleted"),
  "opportunity.comment.created": {
    label: "Opportunity comment added",
    area: "community",
    entity: "OpportunityComment",
    data: z.object({ postId: z.string() }),
    visibility: "community-lab",
    audit: false,
  },
  "opportunity.comment.deleted": {
    label: "Opportunity comment deleted",
    area: "community",
    entity: "OpportunityComment",
    data: z.object({ postId: z.string() }),
    visibility: "community-lab",
    audit: false,
  },
  "opportunity.response.created": {
    label: "Interest in an opportunity",
    area: "community",
    entity: "OpportunityResponse",
    data: z.object({ postId: z.string(), kind: z.enum(["Interested", "ChatOffer"]) }),
    visibility: "community-opportunity-response",
    audit: false,
  },
  "community.event.created": {
    label: "Community event created",
    area: "community",
    entity: "CommunityEvent",
    data: z.object({ audience: z.string() }),
    visibility: "community-event",
    audit: false,
  },
  "community.event.updated": {
    label: "Community event updated",
    area: "community",
    entity: "CommunityEvent",
    data: z.object({ audience: z.string() }),
    visibility: "community-event",
    audit: false,
  },
  "community.event.cancelled": {
    label: "Community event cancelled",
    area: "community",
    entity: "CommunityEvent",
    data: z.object({}),
    visibility: "community-event",
    audit: false,
  },
  "community.event.rsvp_changed": {
    label: "Community event RSVP changed",
    area: "community",
    entity: "CommunityEvent",
    data: z.object({ going: z.boolean() }),
    visibility: "community-event-organizer",
    audit: false,
  },
  "community.coffee_chat.invited": {
    label: "Coffee chat invite sent",
    area: "community",
    entity: "CoffeeChatInvite",
    data: z.object({ kind: z.enum(["CoffeeChat", "ResumeReview"]) }),
    visibility: "owner-only",
    audit: false,
  },
  "community.coffee_chat.responded": {
    label: "Coffee chat invite answered",
    area: "community",
    entity: "CoffeeChatInvite",
    data: z.object({ accepted: z.boolean() }),
    visibility: "community-coffee-chat-responded",
    audit: false,
  },
} as const satisfies Record<string, EventDef>;
