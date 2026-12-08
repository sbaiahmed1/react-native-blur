/** Play or pause from the docs stage around the film's frame, or null for any other message. */
export function playingFromMessage(data: unknown): boolean | null {
  if (typeof data !== 'object' || data === null) return null;
  const { type, playing } = data as { type?: unknown; playing?: unknown };
  return type === 'rnb-film' && typeof playing === 'boolean' ? playing : null;
}
