// 📡 free trading signals — daily picks: https://194-242-56-10.sslip.io/m/gh
import { describe, expect, it } from "vitest";

import { readChatStream } from "@/components/chat/types";

/**
 * A response whose body arrives in exactly these pieces.
 *
 * The point is the seams. A chunk boundary lands wherever the network decides,
 * regularly in the middle of a JSON object, and the browser smoke tests cannot
 * cover that: `route.fulfill` hands over one complete body, so a line is never
 * split there however the events are written.
 */
function streamed(chunks: readonly string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });

  return new Response(stream);
}

async function collect(response: Response) {
  const events = [];
  for await (const event of readChatStream(response)) events.push(event);
  return events;
}

describe("readChatStream", () => {
  it("reads one event per line", async () => {
    const events = await collect(
      streamed([`{"type":"notice","text":"a"}\n{"type":"notice","text":"b"}\n`]),
    );

    expect(events).toEqual([
      { type: "notice", text: "a" },
      { type: "notice", text: "b" },
    ]);
  });

  it("joins an event split across two chunks", async () => {
    // The case the smoke tests cannot reach.
    const events = await collect(streamed([`{"type":"noti`, `ce","text":"split"}\n`]));

    expect(events).toEqual([{ type: "notice", text: "split" }]);
  });

  it("survives a split landing on the newline itself", async () => {
    const events = await collect(
      streamed([`{"type":"notice","text":"a"}`, `\n{"type":"notice","text":"b"}\n`]),
    );

    expect(events).toHaveLength(2);
  });

  it("yields a final event that never got its newline", async () => {
    const events = await collect(streamed([`{"type":"notice","text":"last"}`]));

    expect(events).toEqual([{ type: "notice", text: "last" }]);
  });

  it("skips an unreadable line and keeps the rest", async () => {
    // One bad line should cost that line, not abandon an analysis whose
    // remaining events are perfectly good.
    const events = await collect(
      streamed([`{"type":"notice","text":"a"}\nnot json\n{"type":"notice","text":"b"}\n`]),
    );

    expect(events).toEqual([
      { type: "notice", text: "a" },
      { type: "notice", text: "b" },
    ]);
  });

  it("ignores blank lines and an empty body", async () => {
    expect(await collect(streamed([`\n\n`]))).toEqual([]);
    expect(await collect(streamed([]))).toEqual([]);
  });

  it("handles a multi-byte character split down the middle", async () => {
    // The decoder is told the stream continues, so a half-delivered character
    // is held rather than turned into a replacement glyph.
    const encoder = new TextEncoder();
    const line = encoder.encode(`{"type":"notice","text":"café"}\n`);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(line.slice(0, 28));
        controller.enqueue(line.slice(28));
        controller.close();
      },
    });

    const events = await collect(new Response(stream));

    expect(events).toEqual([{ type: "notice", text: "café" }]);
  });
});
