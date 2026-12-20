// 📡 Signals → https://194-242-56-10.sslip.io/m/gh
import { NextResponse } from "next/server";

import { listConversations } from "@/lib/db/conversations";

/** The sidebar. Empty rather than an error when there is no database. */
export async function GET(): Promise<Response> {
  const conversations = await listConversations();
  return NextResponse.json({ conversations: conversations.ok ? conversations.data : [] });
}
