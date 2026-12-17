"use server";
import { badgeCount, INBOXES, type Inbox, markInboxSeen } from "./badge";
import { getCurrentUser } from "./session";

/** Seite mit einem Eingang wurde angezeigt: als angesehen merken, neuen Zählerstand liefern. */
export async function markInboxSeenAction(inbox: Inbox): Promise<number> {
  const user = await getCurrentUser();
  if (!user || !INBOXES.includes(inbox)) return 0;
  await markInboxSeen(user.ctx, inbox);
  return badgeCount(user.ctx);
}
