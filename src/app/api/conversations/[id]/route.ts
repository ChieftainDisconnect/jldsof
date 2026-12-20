// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { NextResponse } from "next/server";

import { deleteConversation, readThread } from "@/lib/db/conversations";

export async function GET(_request: Request, context: RouteContext<"/api/conversations/[id]">): Promise<Response> {
  const { id } = await context.params;
  const thread = await readThread(id);

  if (!thread.ok) {
    return NextResponse.json({ error: "That conversation could not be read." }, { status: 503 });
  }

  return NextResponse.json({ messages: thread.data });
}

export async function DELETE(
  _request: Request,
  context: RouteContext<"/api/conversations/[id]">,
): Promise<Response> {
  const { id } = await context.params;
  const deleted = await deleteConversation(id);

  if (!deleted.ok) {
    return NextResponse.json({ error: "That conversation could not be removed." }, { status: 503 });
  }

  return new Response(null, { status: 204 });
}
