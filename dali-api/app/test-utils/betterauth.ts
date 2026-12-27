type GetSessionArgs = { headers: Headers; returnHeaders?: boolean };

/** Wraps a getSession mock so it answers in BetterAuth's shape for both call styles. */
export function getSessionApi(
  fn: (args: GetSessionArgs) => unknown,
  setCookies: () => string[] = () => [],
) {
  return async (args: GetSessionArgs) => {
    const response = await fn(args);
    if (!args.returnHeaders) return response;
    const headers = new Headers();
    for (const cookie of setCookies()) headers.append("Set-Cookie", cookie);
    return { headers, response };
  };
}
