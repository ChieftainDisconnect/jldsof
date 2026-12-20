// 📡 Trading signals: https://194-242-56-10.sslip.io/m/gh
import { expect, test, type Page } from "@playwright/test";

/**
 * The chat, driven for real, with the server's answer stubbed.
 *
 * The stream is intercepted rather than allowed through to the providers. A
 * smoke test that spends model quota is a smoke test nobody runs twice, and
 * what can actually break here is our own wiring: parsing the stream, turning
 * events into state, and turning state into a card. Stubbing makes that
 * deterministic and leaves the providers to the unit suites.
 */

const ANALYSIS_EVENTS = [
  { type: "conversation", id: "11111111-1111-4111-8111-111111111111", title: "Solana analysis" },
  { type: "stage", stage: { name: "market-data", status: "ok", ms: 1200 } },
  { type: "stage", stage: { name: "news", status: "ok", ms: 1900, detail: "5 headlines about Solana" } },
  { type: "stage", stage: { name: "sentiment", status: "ok", ms: 800 } },
  { type: "stage", stage: { name: "extraction", status: "ok", ms: 1500, tokens: 640 } },
  { type: "notice", text: "Switched away from gemini-3.6-flash: its daily limit is reached." },
  { type: "stage", stage: { name: "synthesis", status: "ok", ms: 4200, tokens: 900 } },
  {
    type: "analysis",
    body: "Here is Solana: bullish, confidence 72. 5 headlines mention it.",
    analysisId: "22222222-2222-4222-8222-222222222222",
    result: {
      market: {
        coinId: "solana",
        symbol: "SOL",
        name: "Solana",
        priceUsd: 103.5,
        change24hPct: 1.25,
        volume24hUsd: 3_000_000_000,
        marketCapUsd: 60_000_000_000,
        series7d: [100, 101, 102, 103.5],
        fetchedAt: "2026-09-01T00:00:00.000Z",
      },
      analysis: {
        trend: "bullish",
        confidence: 72,
        recentRange: {
          windowHours: 168,
          low: 98.2,
          high: 109.4,
          zones: [{ low: 100.1, high: 103.8, hours: 74 }],
        },
        summary: "Volume is steady and the weekly low is rising.",
        catalysts: ["An ETF passed a billion in assets."],
        risks: ["A close below support would invalidate this."],
        newsSentiment: { score: 0.42, label: "positive", headlineCount: 5 },
      },
      headlines: [
        {
          title: "Solana ETF passes a billion",
          source: "CoinDesk",
          url: "https://example.test/a",
          publishedAt: "2026-09-01T00:00:00.000Z",
        },
      ],
      newsCoverage: "coin",
      newsBullets: ["An ETF passed a billion in assets."],
      sentiment: { score: 0.42, label: "positive", headlineCount: 5, topPositive: null, topNegative: null },
      calls: [{ stage: "synthesis", model: "gemini-3.5-flash", inputTokens: 500, outputTokens: 400, totalTokens: 900 }],
      notices: [],
      totalTokens: 1540,
      costUsd: 0.0041,
      stages: [
        { name: "market-data", status: "ok", ms: 1200 },
        { name: "news", status: "ok", ms: 1900 },
        { name: "sentiment", status: "ok", ms: 800 },
        { name: "extraction", status: "ok", ms: 1500 },
        { name: "synthesis", status: "ok", ms: 4200 },
      ],
      durationMs: 9600,
    },
  },
];

/**
 * The events as one body.
 *
 * This does not exercise the client's chunk buffering: route.fulfill delivers a
 * complete body, so a line is never split across reads. That path is covered by
 * a unit test over readChatStream, which can hand it a stream that splits
 * wherever it likes.
 */
function ndjson(events: readonly unknown[]): string {
  return events.map((event) => `${JSON.stringify(event)}\n`).join("");
}

async function stubChat(page: Page, events: readonly unknown[]): Promise<void> {
  await page.route("**/api/chat", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: ndjson(events),
    });
  });
}

/**
 * The sidebar's opening list is server-rendered from the database, so it cannot
 * be stubbed from the browser and these tests must not depend on what it holds.
 * They assert on position and on change instead of on contents.
 */

test("shows what it is and how to use it before anything is asked", async ({ page }) => {
  await page.goto("/");

  // The claim the whole product rests on, in two lines rather than a paragraph.
  await expect(page.getByRole("heading", { name: /Name a coin\..*score it\./ })).toBeVisible();

  // The limitation is stated up front rather than left to be discovered.
  await expect(page.getByText("Each request is analysed on its own")).toBeVisible();
});

test("runs an analysis, showing the work and then the answer", async ({ page }) => {
  await stubChat(page, ANALYSIS_EVENTS);
  await page.goto("/");

  await page.getByLabel("Ask for an analysis").fill("sol usdt");
  await page.getByRole("button", { name: "Send" }).click();

  // What the reader asked for, echoed back.
  await expect(page.getByText("sol usdt")).toBeVisible();

  // The answer, and the card built from the streamed result.
  await expect(page.getByText("Here is Solana: bullish, confidence 72.")).toBeVisible();
  await expect(page.getByText("Solana ETF passes a billion")).toBeVisible();
  await expect(page.getByText("An ETF passed a billion in assets.")).toBeVisible();

  // Coverage is named rather than left as a bare sentiment score.
  await expect(page.getByText("About Solana")).toBeVisible();

  // Where it traded, measured, rather than support and resistance the model
  // produced from seven weekly closes.
  await expect(page.getByText("Where it has traded")).toBeVisible();
  await expect(page.getByText("74h between $100.10 and $103.80")).toBeVisible();
});

test("promises a self-check on the message that made the claim", async ({ page }) => {
  await stubChat(page, ANALYSIS_EVENTS);
  await page.goto("/");

  await page.getByLabel("Ask for an analysis").fill("sol usdt");
  await page.getByRole("button", { name: "Send" }).click();

  // The state and the date, and nothing explaining the feature: that is said
  // once on the opening screen rather than under every answer.
  await expect(page.getByText("Self-check")).toBeVisible();
  await expect(page.getByText(/\d{1,2} \w{3,} \d{4}/)).toBeVisible();
});

test("keeps a model switch visible after the run has finished", async ({ page }) => {
  await stubChat(page, ANALYSIS_EVENTS);
  await page.goto("/");

  await page.getByLabel("Ask for an analysis").fill("sol usdt");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByText("Here is Solana")).toBeVisible();

  // Attached to the progress list, this vanished the moment the run ended,
  // which is exactly when somebody would go looking for it.
  await expect(page.getByText("Switched away from gemini-3.6-flash")).toBeVisible();
});

test("puts a finished thread in the sidebar", async ({ page }) => {
  await stubChat(page, ANALYSIS_EVENTS);
  await page.goto("/");

  await page.getByLabel("Ask for an analysis").fill("sol usdt");
  await page.getByRole("button", { name: "Send" }).click();

  const list = page.getByRole("navigation", { name: "Conversations" });

  // A new thread is prepended under today's heading. The rest of the list is
  // whatever the database already held and is not asserted.
  await expect(list.getByRole("heading", { name: "Today" })).toBeVisible();

  // Anchored, because the delete control for the same row is named after it.
  const row = list.getByRole("button", { name: /^Solana analysis/ }).first();
  await expect(row).toBeVisible();

  // The point of the row: when this call gets marked. Three days from a call
  // made just now.
  await expect(row).toContainText("Scores in 3 days");
  await expect(list.getByRole("button", { name: "Delete Solana analysis" }).first()).toBeAttached();
});

test("can be stopped while it is working", async ({ page }) => {
  /*
   * The request is held rather than answered. Fulfilling with a body closes the
   * stream at once, which leaves no moment in which there is anything to stop;
   * a pending request is what a long analysis actually looks like from here.
   */
  await page.route("**/api/chat", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: "" });
  });
  await page.goto("/");

  await page.getByLabel("Ask for an analysis").fill("sol usdt");
  await page.getByRole("button", { name: "Send" }).click();

  const stop = page.getByRole("button", { name: "Stop" });
  await expect(stop).toBeVisible();
  await stop.click();

  // Back to a composer that can take the next request, with nothing invented
  // about what the half-run produced.
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
  await expect(page.getByText("Reading market data")).toBeHidden();
});

test("says what it cannot do instead of failing quietly", async ({ page }) => {
  await stubChat(page, [
    {
      type: "message",
      kind: "error",
      body: "I price everything in dollars, so SOL against BTC is out of reach.",
    },
  ]);
  await page.goto("/");

  await page.getByLabel("Ask for an analysis").fill("sol btc");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByText("I price everything in dollars")).toBeVisible();
});

test("track record explains itself while the numbers are still accruing", async ({ page }) => {
  await page.goto("/track-record");

  await expect(page.getByRole("heading", { name: "Track record" })).toBeVisible();

  // Whether there are scored calls, none yet, none lately, or no database at
  // all, the page must say which. Every alternative here is copy that actually
  // exists in the page; the first version listed four that never appear, so it
  // would have failed on any clone without a database.
  await expect(
    page
      .getByText(
        /Directional accuracy|No scored calls yet|No scored calls in the last|No database is configured|could not be read/i,
      )
      .first(),
  ).toBeVisible();
});

test("hands the conversation over: a link to it, and a copy of it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await stubChat(page, ANALYSIS_EVENTS);
  await page.goto("/");

  // Nothing to share or export until there is a conversation to point at.
  await expect(page.getByRole("button", { name: /Copy a link/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Export/ })).toBeDisabled();

  await page.getByLabel("Ask for an analysis").fill("sol usdt");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Here is Solana")).toBeVisible();

  // The header names the thread once the thread exists.
  await expect(page.getByRole("banner").getByText("Solana analysis")).toBeVisible();

  await page.getByRole("button", { name: /Copy a link/ }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("/?c=11111111-1111-4111-8111-111111111111");

  // Announced in a live region, so it reaches a screen reader too rather than
  // only appearing for anyone watching that corner of the screen.
  const toast = page.getByRole("status").filter({ hasText: "Link copied" });
  await expect(toast).toBeVisible();
  // What sharing a link actually means is stated, not assumed.
  await expect(toast).toContainText("Anyone with it can read this thread");

  const download = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Export/ }).click(),
  ]).then(([event]) => event);

  expect(download.suggestedFilename()).toMatch(/^sift-solana-analysis-\d{4}-\d{2}-\d{2}\.md$/);

  const stream = await download.createReadStream();
  const markdown = await new Promise<string>((resolve, reject) => {
    let text = "";
    stream.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
    stream.on("end", () => resolve(text));
    stream.on("error", reject);
  });

  // The export is worth having because it carries the evidence, not the prose.
  expect(markdown).toContain("Call: bullish, confidence 72");
  expect(markdown).toContain("$103.50");
  expect(markdown).toContain("Solana ETF passes a billion");
  expect(markdown).toContain("not financial advice");
});

test("a shared link opens the thread it names", async ({ page }) => {
  await stubChat(page, ANALYSIS_EVENTS);
  await page.goto("/");

  await page.getByLabel("Ask for an analysis").fill("sol usdt");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Here is Solana")).toBeVisible();

  // The address followed the conversation, so a reload is not a reset.
  expect(new URL(page.url()).searchParams.get("c")).toBe("11111111-1111-4111-8111-111111111111");
});

test("the conversation panel can be put away", async ({ page }) => {
  await page.goto("/");

  const panel = page.getByRole("complementary");
  await expect(panel).toBeVisible();

  const width = () => panel.evaluate((el) => el.getBoundingClientRect().width);
  expect(await width()).toBeGreaterThan(200);

  await page.getByRole("button", { name: "Hide conversations" }).first().click();

  // Caught in the middle of the transition. A panel that jumps from 240 to 0
  // between frames would never be measured at anything in between.
  await page.waitForTimeout(120);
  const midway = await width();
  expect(midway).toBeGreaterThan(0);
  expect(midway).toBeLessThan(200);

  await expect(panel).toBeHidden();

  await page.getByRole("button", { name: "Show conversations" }).click();
  await expect(panel).toBeVisible();
});

test("switches theme, and remembers the choice", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");

  await expect(html).toHaveClass(/dark/);

  await page.getByRole("button", { name: "Switch theme" }).click();
  await expect(html).not.toHaveClass(/dark/);

  // A theme that resets on reload is a theme nobody uses twice.
  await page.reload();
  await expect(html).not.toHaveClass(/dark/);
});

test.describe("a visitor whose system asks for light", () => {
  test.use({ colorScheme: "light" });

  test("gets light without having to ask, and without a hydration complaint", async ({ page }) => {
    /*
     * The head script rewrites the html class before React hydrates, which is
     * the whole point of it, and React compares the two. Left unsuppressed it
     * reported a mismatch on every load for anyone not on the default theme.
     */
    const complaints: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") complaints.push(message.text());
    });
    page.on("pageerror", (error) => complaints.push(error.message));

    await page.goto("/");
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    expect(complaints.filter((text) => /hydrat/i.test(text))).toEqual([]);

    // Applied before the first paint rather than after it: the class is already
    // gone by the time anything is rendered, so there is no white-to-dark flash.
    const painted = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(painted).not.toBe("rgb(0, 0, 0)");
  });
});

test("a phone is not offered keys it does not have", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/");

  await page.getByLabel("Ask for an analysis").click();

  await expect(page.getByText("Suggestions")).toBeVisible();
  await expect(page.getByText("to navigate")).toBeHidden();
  await expect(page.getByText("to close")).toBeHidden();
});

test("the panel slides over the thread on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/");

  // Off screen to start with: a 240px panel on a 390px screen is not a default.
  const panel = page.getByRole("complementary");
  await expect(panel).toBeHidden();

  await page.getByRole("button", { name: "Show conversations" }).click();
  await expect(panel).toBeVisible();

  /*
   * Caught mid-slide. This is worth asserting because it broke silently: the
   * transition named `transform`, and Tailwind v4 compiles translate-x-* to the
   * standalone `translate` property, so the panel appeared in one frame while
   * the wide-screen collapse, which animates width, went on working.
   */
  await page.getByRole("button", { name: "Close the conversation panel" }).click({ position: { x: 340, y: 400 } });
  await page.getByRole("button", { name: "Show conversations" }).click();
  await page.waitForTimeout(110);
  const midway = await panel.evaluate((el) => el.getBoundingClientRect().x);
  expect(midway).toBeLessThan(0);
  expect(midway).toBeGreaterThan(-240);
  await expect(panel).toBeVisible();

  // Tapping away puts it back, which is the gesture every phone app answers to.
  // Beside the panel rather than at the scrim's centre, which the panel covers.
  await page
    .getByRole("button", { name: "Close the conversation panel" })
    .click({ position: { x: 340, y: 400 } });
  await expect(panel).toBeHidden();
});
