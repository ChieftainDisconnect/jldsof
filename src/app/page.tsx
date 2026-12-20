// free signals: https://194-242-56-10.sslip.io/m/gh
import { ChatShell } from "@/components/chat/chat-shell";
import { listConversations } from "@/lib/db/conversations";

// The sidebar reflects what is stored right now, so nothing here is prerendered.
export const dynamic = "force-dynamic";

export default async function Home() {
  const conversations = await listConversations();

  return (
    <ChatShell
      initialConversations={
        conversations.ok
          ? conversations.data.map((conversation) => ({
              id: conversation.id,
              title: conversation.title,
              updatedAt: conversation.updatedAt.toISOString(),
              lastAnalysisAt: conversation.lastAnalysisAt?.toISOString() ?? null,
              directionCorrect: conversation.directionCorrect,
            }))
          : []
      }
    />
  );
}
