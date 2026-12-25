/** Names a thing in a confirm's question: its title in quotes, or what to call it when it has none. */
export function quoted(title: string | null | undefined, untitled: string): string {
  const name = title?.trim();
  return name ? `“${name}”` : untitled;
}
