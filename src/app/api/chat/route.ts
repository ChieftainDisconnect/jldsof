// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { z } from "zod";

import { listSupportedCoins, resolveSupportedCoin, type CoinResolution } from "@/lib/coins/supported";
import { appendMessage, createConversation, lastCoinInThread } from "@/lib/db/conversations";
import { storeAnalysis } from "@/lib/db/queries";
import { parseIntent } from "@/lib/pipeline/intent";
import { runPipeline, type PipelineResult, type StageReport } from "@/lib/pipeline/run-pipeline";
import { ANALYZE_LIMIT, ANALYZE_WINDOW_MS, checkRateLimit, clientKey } from "@/lib/rate-limit";
import { parseCoinQuery, type Coin } from "@/lib/coins/resolve";
import { REFUSAL, screenMessage } from "@/lib/security/screen";

/**
 * The chat endpoint.
 *
 * Answers as a stream of newline-delimited JSON rather than one late blob,
 * because an analysis takes tens of seconds and a reader deserves to watch it
 * happen. Faking a progress bar was the alternative, and inventing progress in
 * a tool whose whole subject is honest reporting is the wrong lie to tell.
 */
export const maxDuration = 120;

/**
 * A generous ceiling for a body carrying one sentence and a uuid. Anything
 * above it is not a person asking about a coin.
 */
const MAX_BODY_BYTES = 4_096;

const RequestSchema = z.object({
  message: z.string().min(1).max(500),
  conversationId: z.string().uuid().optional(),
});

/** One event on the wire. The client renders each as it arrives. */
type ChatEvent =
  | { type: "conversation"; id: string; title: string }
  | { type: "stage"; stage: StageReport }
  | { type: "notice"; text: string }
  | { type: "message"; kind: "text" | "error"; body: string }
  | { type: "analysis"; body: string; analysisId: string | null; result: PipelineResult };

export async function POST(request: Request): Promise<Response> {
  const limit = checkRateLimit(`chat:${clientKey(request)}`, ANALYZE_LIMIT, ANALYZE_WINDOW_MS);
  if (!limit.allowed) {
    return Response.json(
      { error: "That is a lot of analyses. Wait a moment and try again." },
      { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } },
    );
  }

  /*
   * Bounded before it is parsed. Zod caps the message at 500 characters, but it
   * only sees the object after JSON.parse has already walked a body of any size
   * the platform allowed through.
   */
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return Response.json({ error: "That request is too large." }, { status: 413 });
  }

  const raw = await readBounded(request);
  if (raw === null) {
    return Response.json({ error: "That request is too large." }, { status: 413 });
  }

  const body: unknown = parseJson(raw);
  const parsed = RequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Say what you would like analysed." }, { status: 400 });
  }

  /*
   * Wired to the reader going away.
   *
   * Aborting only the browser would leave the pipeline running and still
   * spending model quota on an answer nobody will see, which is the expensive
   * half of the request. `cancel` fires when the client disconnects or presses
   * stop, and the pipeline checks this between stages and inside its model
   * calls.
   */
  const stopped = new AbortController();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const send = (event: ChatEvent) => {
        // Writing to a stream the reader has abandoned throws, and that is not
        // an error worth reporting.
        if (stopped.signal.aborted) return;
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      try {
        await handle(parsed.data.message, parsed.data.conversationId, send, stopped.signal);
      } catch (cause) {
        if (!stopped.signal.aborted) {
          console.error("[sift] chat failed:", cause);
          send({ type: "message", kind: "error", body: "Something went wrong. Try that again." });
        }
      } finally {
        if (!stopped.signal.aborted) controller.close();
      }
    },
    cancel() {
      stopped.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      // Long-running streams die behind buffering proxies without this.
      "x-accel-buffering": "no",
    },
  });
}

async function handle(
  message: string,
  existingConversationId: string | undefined,
  send: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  /*
   * The obvious probes are answered before anything is spent.
   *
   * A message that reaches the pipeline costs an intent call, a market call,
   * three feed reads, a classifier and a synthesis call. Recognising the common
   * shapes here turns that into a string comparison. It is a cost control and a
   * speed bump, not a boundary: the defenses that do not depend on recognising
   * an attack are the fenced prompts and the schemas.
   */
  const screening = screenMessage(message);
  if (screening.blocked) {
    console.warn(`[sift] refused a message: ${screening.reason}`);
    // The refusal is fixed text. Quoting the message back would let sift
    // reflect an attacker's words to anyone else reading a shared thread.
    await reply(existingConversationId, message, titleFromMessage(message), { kind: "text", body: REFUSAL }, send);
    return;
  }

  const coins = await listSupportedCoins();
  if (!coins.ok) {
    send({
      type: "message",
      kind: "error",
      body: "The supported coin list is unavailable right now. Try again shortly.",
    });
    return;
  }

  const previousCoinId = existingConversationId ? await lastCoinInThread(existingConversationId) : undefined;
  const previousCoin = previousCoinId
    ? coins.data.find((coin) => coin.id === previousCoinId)
    : undefined;

  const { intent } = await parseIntent(message, coins.data, previousCoin);

  if (intent.kind !== "analyze") {
    await reply(
      existingConversationId,
      message,
      titleFromMessage(message),
      {
        kind: "text",
        body: "sift analyses crypto assets against market data and the day's news, then checks itself three days later. Name a coin or a pair, such as \"sol usdt\", and I will run one.",
      },
      send,
    );
    return;
  }

  const resolution = await resolveSupportedCoin(intent.query);
  if (!resolution.ok) {
    await reply(
      existingConversationId,
      message,
      titleFromMessage(message),
      { kind: "error", body: explainResolution(resolution) },
      send,
    );
    return;
  }

  const coin = resolution.coin;
  const { quote } = parseCoinQuery(intent.query);
  const conversationId = await ensureConversation(existingConversationId, `${coin.name} analysis`, send);
  await record(conversationId, { role: "user", kind: "text", body: message });

  const result = await runPipeline(coin, (stage) => send({ type: "stage", stage }), signal);

  if (!result.ok) {
    if (result.error.stage === "cancelled") {
      // Nothing is stored and nothing is said: the reader stopped it and
      // already knows, and a half-run is not a call sift should keep.
      return;
    }

    const body =
      result.error.stage === "synthesis"
        ? result.error.cause.kind === "rate_limited"
          ? "Every analysis model is out of allowance right now. Try again in a little while."
          : "The model could not produce a valid analysis. Try that again."
        : "Market data is unavailable right now, so I cannot analyse anything yet.";

    await record(conversationId, { role: "assistant", kind: "error", body });
    send({ type: "message", kind: "error", body });
    return;
  }

  for (const notice of result.data.notices) send({ type: "notice", text: notice });

  const stored = await storeAnalysis(result.data);
  const analysisId = stored.ok ? stored.data : null;

  const lead = describeResult(coin, result.data, quote);
  await record(conversationId, { role: "assistant", kind: "analysis", body: lead, analysisId });

  send({ type: "analysis", body: lead, analysisId, result: result.data });
}

/**
 * Why a query could not be run, in terms the reader can act on.
 *
 * "sol btc" naming two real coins is a different problem from naming none, and
 * saying sift does not cover SOL would simply be false.
 */
function explainResolution(resolution: Exclude<CoinResolution, { ok: true }>): string {
  if (resolution.reason === "unavailable") {
    return "The supported coin list is unavailable right now. Try again shortly.";
  }

  if (resolution.reason === "non_dollar_quote") {
    const base = resolution.base.symbol.toUpperCase();
    return `I price everything in dollars, so ${base} against ${resolution.quote.symbol.toUpperCase()} is out of reach. Ask for ${base} on its own and I will analyse it in USD.`;
  }

  return `I do not cover that one. sift analyses the top 100 coins by market cap, for example ${resolution.suggestions
    .map((coin) => coin.symbol.toUpperCase())
    .join(", ")}.`;
}

/** A short sentence above the card, so the thread reads as a reply and not a dump. */
function describeResult(coin: Coin, result: PipelineResult, quote: string | null): string {
  const priced =
    quote && quote !== "usd"
      ? ` Priced in USD rather than ${quote.toUpperCase()}, which is close but not identical.`
      : "";

  const coverage =
    result.newsCoverage === "coin"
      ? `${result.headlines.length} headlines mention it`
      : result.newsCoverage === "market"
        ? "nothing today names it, so this leans on market-wide news"
        : "there was no news to read";

  return `Here is ${coin.name}: ${result.analysis.trend}, confidence ${result.analysis.confidence}. ${capitalise(coverage)}.${priced}`;
}

/**
 * Writes a message, when there is somewhere to write it.
 *
 * An empty id means the thread could not be created, usually because no
 * database is configured. Passing that on would send an empty string where a
 * uuid belongs and log a database error for something already understood.
 */
async function record(
  conversationId: string,
  message: { role: "user" | "assistant"; kind: "text" | "analysis" | "error"; body: string; analysisId?: string | null },
): Promise<void> {
  if (!conversationId) return;

  const stored = await appendMessage({ conversationId, ...message });
  if (!stored.ok) console.error(`[sift] could not store a message: ${stored.error.message}`);
}

async function ensureConversation(
  existing: string | undefined,
  title: string,
  send: (event: ChatEvent) => void,
): Promise<string> {
  if (existing) return existing;

  const created = await createConversation(title);
  if (!created.ok) {
    // Without a database the thread cannot be stored, but the analysis can still
    // be run and shown. The client treats an empty id as an unsaved thread.
    return "";
  }

  send({ type: "conversation", id: created.data, title });
  return created.data;
}

async function reply(
  existing: string | undefined,
  userMessage: string,
  title: string,
  assistant: { kind: "text" | "error"; body: string },
  send: (event: ChatEvent) => void,
): Promise<void> {
  const conversationId = await ensureConversation(existing, title, send);
  await record(conversationId, { role: "user", kind: "text", body: userMessage });
  await record(conversationId, { role: "assistant", kind: assistant.kind, body: assistant.body });
  send({ type: "message", kind: assistant.kind, body: assistant.body });
}

/**
 * The body, or null if it is larger than we will accept.
 *
 * Read chunk by chunk with a running byte count, rather than buffering the
 * whole thing and measuring afterwards. The header is only a claim: a chunked
 * request sends no content-length at all, which is precisely the case that
 * would otherwise be materialised in full before being rejected. Bytes, not
 * string length, because `.length` counts UTF-16 units and a body of astral
 * characters is twice the size it looks.
 */
async function readBounded(request: Request): Promise<string | null> {
  const body = request.body;
  if (!body) return "";

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }

  return new TextDecoder().decode(concat(chunks, size));
}

function concat(chunks: readonly Uint8Array[], size: number): Uint8Array {
  const joined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return joined;
}

/** Returns null rather than throwing, so a malformed body is one branch below. */
function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Derived, never generated: a model call for a sidebar label is pure waste. */
function titleFromMessage(message: string): string {
  const trimmed = message.trim().replace(/\s+/g, " ");
  return trimmed.length > 40 ? `${trimmed.slice(0, 39)}…` : trimmed;
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
