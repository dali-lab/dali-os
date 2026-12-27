import { afterAll, describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { randomBytes } from "node:crypto";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { decrypt, encrypt, isEncrypted } from "~/calendar/lib/calendar-crypto.server";
import {
  encryptStoredSenderTokens,
  getMailboxReader,
  getSender,
  getSenderRefreshToken,
  getApplicationsGmailRefreshToken,
  isSenderConnected,
  noteSenderHealth,
  getHiringCalendarSender,
  getCalendarSender,
} from "~/lib/gmail-integration.server";

const mockPrisma = prisma as unknown as {
  gmailIntegration: {
    findFirst: ReturnType<typeof vi.fn>;
    findMany: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getSenderRefreshToken", () => {
  it("returns the purpose's own token when connected", async () => {
    mockPrisma.gmailIntegration.findFirst.mockResolvedValue({
      oauthTokens: "edu-token",
    });

    const token = await getSenderRefreshToken("Education");

    expect(token).toBe("edu-token");
    expect(mockPrisma.gmailIntegration.findFirst).toHaveBeenCalledTimes(1);
    expect(mockPrisma.gmailIntegration.findFirst.mock.calls[0][0].where).toEqual({
      purpose: "Education",
      enabled: true,
    });
  });

  it("falls back to the Hiring integration when the purpose has none", async () => {
    mockPrisma.gmailIntegration.findFirst
      .mockResolvedValueOnce(null) // no General row
      .mockResolvedValueOnce({ oauthTokens: "applications-token" });

    const token = await getSenderRefreshToken("General");

    expect(token).toBe("applications-token");
    expect(mockPrisma.gmailIntegration.findFirst).toHaveBeenCalledTimes(2);
    expect(mockPrisma.gmailIntegration.findFirst.mock.calls[1][0].where).toEqual({
      purpose: "Hiring",
      enabled: true,
    });
  });

  it("does not fall back from Hiring itself", async () => {
    mockPrisma.gmailIntegration.findFirst.mockResolvedValue(null);

    const token = await getSenderRefreshToken("Hiring");

    expect(token).toBeNull();
    expect(mockPrisma.gmailIntegration.findFirst).toHaveBeenCalledTimes(1);
  });

  it("keeps the historical applications alias on the Hiring purpose", async () => {
    mockPrisma.gmailIntegration.findFirst.mockResolvedValue({
      oauthTokens: "applications-token",
    });

    const token = await getApplicationsGmailRefreshToken();

    expect(token).toBe("applications-token");
    expect(mockPrisma.gmailIntegration.findFirst.mock.calls[0][0].where).toEqual({
      purpose: "Hiring",
      enabled: true,
    });
  });
});

describe("getSender", () => {
  it("returns the identity to send-as alongside the token", async () => {
    mockPrisma.gmailIntegration.findFirst.mockResolvedValue({
      id: "g-1",
      oauthTokens: "gen-token",
      sendAsEmail: "dalios@dali.dartmouth.edu",
    });

    const sender = await getSender("General");

    expect(sender).toEqual({
      id: "g-1",
      refreshToken: "gen-token",
      sendAsEmail: "dalios@dali.dartmouth.edu",
    });
  });

  it("falls back to the Hiring identity — including its sendAsEmail — when the purpose has none", async () => {
    mockPrisma.gmailIntegration.findFirst
      .mockResolvedValueOnce(null) // no General row
      .mockResolvedValueOnce({
        id: "h-1",
        oauthTokens: "applications-token",
        sendAsEmail: "applications@dali.dartmouth.edu",
      });

    const sender = await getSender("General");

    expect(sender).toEqual({
      id: "h-1",
      refreshToken: "applications-token",
      sendAsEmail: "applications@dali.dartmouth.edu",
    });
    expect(mockPrisma.gmailIntegration.findFirst.mock.calls[1][0].where).toEqual({
      purpose: "Hiring",
      enabled: true,
    });
  });

  it("returns null when nothing is connected and does not fall back from Hiring", async () => {
    mockPrisma.gmailIntegration.findFirst.mockResolvedValue(null);
    expect(await getSender("Hiring")).toBeNull();
    expect(mockPrisma.gmailIntegration.findFirst).toHaveBeenCalledTimes(1);
  });
});

describe("noteSenderHealth", () => {
  it("records an error and never touches lastUsedAt", async () => {
    mockPrisma.gmailIntegration.update.mockResolvedValue({});
    await noteSenderHealth("g-1", "invalid_grant");
    expect(mockPrisma.gmailIntegration.update).toHaveBeenCalledWith({
      where: { id: "g-1" },
      data: { syncError: "invalid_grant" },
    });
  });

  it("clears the error and stamps lastUsedAt on success", async () => {
    mockPrisma.gmailIntegration.update.mockResolvedValue({});
    await noteSenderHealth("g-1", null);
    const data = mockPrisma.gmailIntegration.update.mock.calls[0][0].data;
    expect(data.syncError).toBeNull();
    expect(data.lastUsedAt).toBeInstanceOf(Date);
  });

  it("swallows a failed health write so it can't mask the send", async () => {
    mockPrisma.gmailIntegration.update.mockRejectedValue(new Error("db down"));
    await expect(noteSenderHealth("g-1", "boom")).resolves.toBeUndefined();
  });
});

describe("isSenderConnected", () => {
  it("reports only the purpose's own connection — no fallback", async () => {
    mockPrisma.gmailIntegration.findFirst.mockResolvedValue(null);

    expect(await isSenderConnected("Partners")).toBe(false);
    expect(mockPrisma.gmailIntegration.findFirst).toHaveBeenCalledTimes(1);
  });
});

describe("getHiringCalendarSender", () => {
  it("only matches the enabled Hiring row for that address with Calendar granted", async () => {
    mockPrisma.gmailIntegration.findFirst.mockResolvedValue({ id: "h1", oauthTokens: "hiring-token" });

    const sender = await getHiringCalendarSender("applications@example.edu");

    expect(sender).toEqual({ id: "h1", refreshToken: "hiring-token" });
    expect(mockPrisma.gmailIntegration.findFirst.mock.calls[0][0].where).toEqual({
      purpose: "Hiring",
      enabled: true,
      sendAsEmail: { equals: "applications@example.edu", mode: "insensitive" },
      scopes: { has: "https://www.googleapis.com/auth/calendar" },
    });
  });

  it("is null when no Hiring row has Calendar access", async () => {
    mockPrisma.gmailIntegration.findFirst.mockResolvedValue(null);

    expect(await getHiringCalendarSender("applications@example.edu")).toBeNull();
  });
});

describe("getCalendarSender", () => {
  it("returns the purpose's own sender only when Calendar was granted, with no fallback", async () => {
    mockPrisma.gmailIntegration.findFirst.mockResolvedValue({ id: "e1", oauthTokens: "edu-token", sendAsEmail: "edu@example.edu" });
    expect(await getCalendarSender("Education")).toEqual({ id: "e1", refreshToken: "edu-token", sendAsEmail: "edu@example.edu" });
    expect(mockPrisma.gmailIntegration.findFirst).toHaveBeenCalledTimes(1);
    expect(mockPrisma.gmailIntegration.findFirst.mock.calls[0][0].where).toEqual({
      purpose: "Education",
      enabled: true,
      scopes: { has: "https://www.googleapis.com/auth/calendar" },
    });
  });

  it("returns null when the purpose has no calendar-capable sender", async () => {
    mockPrisma.gmailIntegration.findFirst.mockResolvedValue(null);
    expect(await getCalendarSender("Education")).toBeNull();
    expect(mockPrisma.gmailIntegration.findFirst).toHaveBeenCalledTimes(1);
  });
});

describe("sender token encryption", () => {
  beforeAll(() => {
    vi.stubEnv("CALENDAR_TOKEN_KEY", randomBytes(32).toString("base64"));
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("decrypts the stored token on every read path", async () => {
    mockPrisma.gmailIntegration.findFirst.mockImplementation(async () => ({
      id: "g1",
      oauthTokens: encrypt("1//refresh"),
      sendAsEmail: "a@dali.dartmouth.edu",
    }));
    expect((await getSender("General"))?.refreshToken).toBe("1//refresh");
    expect((await getMailboxReader("a@dali.dartmouth.edu"))?.refreshToken).toBe("1//refresh");
    expect((await getHiringCalendarSender("a@dali.dartmouth.edu"))?.refreshToken).toBe("1//refresh");
    expect((await getCalendarSender("Education"))?.refreshToken).toBe("1//refresh");
  });

  it("encrypts bare tokens, including a disabled sender's, and leaves encrypted rows alone", async () => {
    mockPrisma.gmailIntegration.findMany.mockResolvedValue([
      { id: "old", oauthTokens: "1//refresh" },
      { id: "new", oauthTokens: encrypt("1//other") },
    ]);
    mockPrisma.gmailIntegration.updateMany.mockResolvedValue({ count: 1 });

    expect(await encryptStoredSenderTokens()).toBe(1);

    expect(mockPrisma.gmailIntegration.findMany.mock.calls[0][0].where).toBeUndefined();
    expect(mockPrisma.gmailIntegration.updateMany).toHaveBeenCalledTimes(1);
    const { where, data } = mockPrisma.gmailIntegration.updateMany.mock.calls[0][0];
    expect(where).toEqual({ id: "old", oauthTokens: "1//refresh" });
    expect(isEncrypted(data.oauthTokens)).toBe(true);
    expect(decrypt(data.oauthTokens)).toBe("1//refresh");
  });

  it("doesn't count a row that was reconnected while the job ran", async () => {
    mockPrisma.gmailIntegration.findMany.mockResolvedValue([{ id: "old", oauthTokens: "1//refresh" }]);
    mockPrisma.gmailIntegration.updateMany.mockResolvedValue({ count: 0 });
    expect(await encryptStoredSenderTokens()).toBe(0);
  });
});
