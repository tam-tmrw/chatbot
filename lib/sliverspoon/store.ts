import type { Session } from "@/lib/sliverspoon/types";

const g = globalThis as typeof globalThis & {
  __sliverSpoonSessions?: Map<string, Session>;
};
const sessions = g.__sliverSpoonSessions ?? new Map<string, Session>();
g.__sliverSpoonSessions = sessions;

export function resetSliverSpoonStore(): void {
  sessions.clear();
}

export function createSliverSpoonSession(session: Session): void {
  sessions.set(session.id, session);
}

export function getSliverSpoonSession(id: string): Session | undefined {
  return sessions.get(id);
}

export function saveSliverSpoonSession(session: Session): void {
  sessions.set(session.id, session);
}