export async function verifyCollabToken(rawToken: string): Promise<{ sub: string; impersonated: boolean }> {
  try {
    const { verifyBetterAuthBearerToken } = await import("~/lib/betterauth-compat.server");
    const session = await verifyBetterAuthBearerToken(rawToken);
    if (session) return { sub: session.userId, impersonated: session.impersonated };
  } catch {
    // a BetterAuth fault must read as an invalid token, not a 500
  }
  throw new Error("Invalid session");
}
