/**
 * The text of a group in the dictionary whose keys are the codes or statuses of another service.
 * Undefined when the group has no text for the key, because a service can send a new one.
 */
export function messageFor(
  messages: Record<string, string>,
  key: string | number | undefined,
): string | undefined {
  return key !== undefined && Object.hasOwn(messages, key) ? messages[key] : undefined;
}
