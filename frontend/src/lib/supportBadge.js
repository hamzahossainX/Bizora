/**
 * Compute the live count of conversations needing agent attention.
 * Returns the sum of unread counts if any exist; otherwise falls back
 * to the count of open conversations. Returns 0 if none.
 */
export function computeSupportBadgeCount(conversations = []) {
  if (!Array.isArray(conversations) || conversations.length === 0) return 0
  const unreadSum = conversations.reduce(
    (acc, conv) => acc + (Number(conv.unread_count) || 0),
    0,
  )
  if (unreadSum > 0) return unreadSum
  return conversations.filter((c) => c.status === 'OPEN').length
}
