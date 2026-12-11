import { sessionTexts } from '../chat/session-texts.ts';
import { neptun } from '../neptun.ts';
import { endSessionProfile } from '../profile/server.ts';

// What the process holds under a session id that has just ended, at logout or when a login in the
// same browser replaces the session: the Neptun link (Section 8.2, the token is forgotten and the
// port is told), the texts of personal answers (Section 7.5) and the session's profile context
// (Section 8.5).
export async function forgetSession(sid: string): Promise<void> {
  const { port, links } = neptun();
  // The profile module logs the link out through the port and clears the context; the link store
  // is emptied here as well, for a link that the module does not know
  await endSessionProfile(sid).catch(() => undefined);
  const link = links.remove(sid);
  if (link && port) await port.logout(link).catch(() => undefined);
  sessionTexts().clear(sid);
}
