import { emit, memberActor, withEvents } from "~/lib/events/emit.server";

export async function createTimeProposal(input: {
  meetingId: string;
  proposedByUserId: string;
  proposedStart: Date;
}) {
  return withEvents(async (tx) => {
    const proposal = await tx.meetingTimeProposal.create({
      data: {
        scheduledMeetingId: input.meetingId,
        proposedByUserId: input.proposedByUserId,
        proposedStart: input.proposedStart,
        status: "Pending",
      },
      select: { id: true },
    });
    await emit(tx, {
      type: "meeting.time_proposed",
      entityId: proposal.id,
      actor: memberActor(input.proposedByUserId),
      data: { meetingId: input.meetingId, proposedStart: input.proposedStart.toISOString() },
    });
    return proposal;
  });
}

export async function declineTimeProposal(proposalId: string, meetingId: string, actorId: string) {
  await withEvents(async (tx) => {
    await tx.meetingTimeProposal.update({ where: { id: proposalId }, data: { status: "Declined" } });
    await emit(tx, {
      type: "meeting.time_proposal_resolved",
      entityId: proposalId,
      actor: memberActor(actorId),
      data: { meetingId, resolution: "Declined", declinedOthers: 0 },
    });
  });
}

export async function acceptTimeProposal(proposalId: string, meetingId: string, actorId: string) {
  await withEvents(async (tx) => {
    await tx.meetingTimeProposal.update({ where: { id: proposalId }, data: { status: "Accepted" } });
    const others = await tx.meetingTimeProposal.updateMany({
      where: { scheduledMeetingId: meetingId, status: "Pending", id: { not: proposalId } },
      data: { status: "Declined" },
    });
    await emit(tx, {
      type: "meeting.time_proposal_resolved",
      entityId: proposalId,
      actor: memberActor(actorId),
      data: { meetingId, resolution: "Accepted", declinedOthers: others.count },
    });
  });
}
