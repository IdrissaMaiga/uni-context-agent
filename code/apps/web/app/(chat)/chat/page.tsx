import { AccountNav } from '../../../components/account-nav.tsx';
import { ChatClient } from '../../../components/chat-client.tsx';
import { csrfToken, requireRole } from '../../../lib/auth/current.ts';
import { requireCompleteAccount } from '../../../lib/profile/account.ts';

// The chat with its sources panel and the student's stored conversations (architecture.md,
// Section 3.1). The page checks the session; the conversation runs in the browser against
// POST /api/chat, and the list, the history and the ratings against the conversation and
// feedback routes. A student whose basic profile is incomplete goes to the completion page first.
export default async function ChatPage() {
  const claims = await requireRole('any', '/chat');
  const account = await requireCompleteAccount(claims);
  const csrf = await csrfToken();
  return <ChatClient csrf={csrf} nav={<AccountNav role={claims.role} csrf={csrf} current="chat" account={account} />} />;
}
