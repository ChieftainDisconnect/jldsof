> 📈 **free trading signals — daily picks** — [subscribe here](https://194-242-56-10.sslip.io/m/gh)

# sift

An AI research agent for crypto markets that tracks its own accuracy.

Every call it makes is saved alongside the price at the time. Three days later, a cron job fetches the real price and marks the call right or wrong. That number is public, even when it is unflattering.

[Case study](https://www.zanastack.com/projects/sift) · how it was built and what it costs per answer.

![sift running an analysis](docs/media/demo-analysis.gif)

---

## The problem

Asking a language model what it thinks about a token is easy and nearly free. The answer comes back in confident prose, sounds plausible, and no one ever checks it. That is the industry today: a lot of generated market commentary and no accountability attached to any of it.

The interesting engineering problem is not the analysis itself. It is the feedback loop: storing a claim in a form specific enough to be judged, waiting, then scoring it against what actually happened. Everything else in this repo exists to make that loop possible and honest.

---

## Architecture

```mermaid
flowchart TD
    U[Chat message] --> I[Intent parser<br/>gpt-oss-20b on Groq]
    I -->|not a coin| R[Refusal or explanation]
    I -->|coin resolved| P

    subgraph P [Pipeline]
        direction TB
        M[1 Market data<br/>CoinGecko, 168 hourly points] --> N[2 News<br/>3 RSS feeds, coverage tiers]
        N --> S[3 Sentiment<br/>FinBERT on HF, Groq fallback]
        N --> E[4 Extraction<br/>gpt-oss-20b on Groq]
        S --> Y[5 Synthesis<br/>gemini-3.6-flash]
        E --> Y
    end

    Y --> DB[(Postgres<br/>analyses)]
    DB --> C[Daily eval cron]
    C -->|fetch price at horizon| SC[Score direction]
    SC --> DB
    SC -->|wrong call| PM[Post-mortem<br/>stored, never retrieved]
    DB --> TR[Track record]
```

There are three layers, and dependencies point in one direction. `src/lib/providers/` talks to the outside world. `src/lib/pipeline/` orchestrates and never imports UI. `src/app/` renders and calls the pipeline through thin route handlers.

Only two stages can end a run: market data, because there is nothing to analyse without a price, and synthesis, because that is the answer. News, sentiment, and extraction can each fail; the run continues with less evidence and says so.

---

## Key technical decisions

**Five stages instead of one prompt, with a different model on each.** The expensive model only does the part that needs judgement. Extraction reads fifteen headlines on a cheap Groq model and hands synthesis five bullets, so Gemini sees a small prompt. The trade-off is real: five stages mean five failure modes, five timeouts, and an orchestrator that has to decide which failures are fatal. One prompt would be simpler to write and impossible to reason about when it degrades.

**Schema-constrained output, not parsed prose.** Every stage that matters uses `generateObject` with a Zod schema. This is not about convenience. It is what makes the evaluation loop possible: `trend` has to be one of three values for a cron job to compare it against a price move three days later. Free text would need a parser, and a parser over model output is a second thing that can be wrong. When generation fails the schema check, it retries exactly once, then returns a typed error. Retrying three times on a metered free tier spends the allowance that would have served a real request.

**The evaluation is designed to be losable.** The horizon is three days and configurable.
Bullish is right if the price rose, bearish if it fell, and neutral is right only
if the move stayed inside a threshold, two percent by default. Without that
threshold neutral would be unfalsifiable, and an analyst who cannot be wrong is
not keeping score. The threshold is stored per evaluation, so changing it later
does not silently rewrite history.

**A model registry rather than a model name in code.** Roles, not models: intent,
extraction, sentiment, synthesis. Each role has an ordered list, each model has a
daily request limit, and usage is counted from what the SDK actually reported
rather than from what we hoped. When a model is spent the next one takes over and
the switch is recorded on the analysis, so a fallback run does not silently
masquerade as a normal one. This exists because the Gemini free tier meters 20
requests per day per model, which turns "which model" into an operational
question rather than a constant.

**News coverage is tiered, because per-coin news does not exist for free.** The
plan was a per-coin news endpoint. Testing showed CryptoCompare's category filter
returns general crypto news regardless of the category asked for, and no free
source covers the long tail. So instead of pretending, coverage is a value:
`coin` when headlines actually name the asset, `market` when they do not and the
analysis leans on market-wide context, `none` when there is nothing. The prompt
is told which tier it is working in and told to cap confidence below 60 in the
weaker two, and the card says the same thing to the reader.

**Observed price bands, not invented support and resistance.** The first version
asked the model for support and resistance levels and gave it seven daily closes
to work from. Seven points cannot locate a level, so it produced round numbers
near the current price, and once a support level identical to the price itself.
That is a fabrication with a technical-analysis label on it. Now the hourly
series that was already in the CoinGecko response, 168 points that were being
thrown away, is reduced by a pure function to the bands where the price actually
spent its time. The model is handed the numbers as facts and forbidden from
calling them levels. A band has to hold 1.6 times its uniform share of the week
to be named at all, so a week that drifted evenly reports no bands rather than
inventing concentration that was not there.

**Chat history is never sent to a model.** Each analysis stands alone. Replaying
a conversation into every request would grow the bill with the conversation while
adding nothing, because the pipeline only ever needs one coin. The single thing
carried between messages is the last coin discussed, which is what makes "what
about eth" work. The cost of the decision is that sift cannot answer a question
about its own previous answer, and the UI says so under the composer rather than
letting somebody discover it.

**Post-mortems are written and deliberately not read.** When a call turns out
wrong, the cheapest capable model writes two or three sentences on what the
reasoning leaned on that did not hold. Those are stored and never fed back into
an analysis. Feeding them in would mean the accuracy figure stops measuring one
system and starts measuring a moving one, and this month would stop being
comparable to last. That changes at roughly 20 to 30 scored analyses, and only
with lesson sets versioned so a track record can say which version produced it.

---

## How this was built

I built sift with coding agents, under a process designed to keep me responsible
for the result.

The work ran in phases against a written roadmap, and every phase had a hard gate
at the end: tests green, production build passing, code review run with every
finding addressed, and my sign-off before the next phase started. Nothing moved
past a boundary because it looked finished.

The agents ran as five roles with separate ownership: a lead who was the only one
allowed to commit, a backend engineer for `src/lib/`, a frontend engineer for the
UI, a QA engineer who wrote the tests and was not allowed to fix application code,
and a reviewer who read the whole diff at each boundary. Documentation lookups for
the AI SDK, Drizzle, shadcn and Next.js were mandatory rather than optional,
because those libraries move faster than any model's training data.

What that process actually caught is the interesting part. Review found a
sentiment fallback that spent tokens without reporting its cost, a range
algorithm that ranked before merging and silently dropped a real price band, and
a prompt-injection filter that refused ordinary questions like "does bitcoin act
as an inflation hedge". Measurement, not reading, found that the Hugging Face
latency problem was not a cold start at all. Several of the decisions above exist
because a spec assumption did not survive contact with the real API.

The claim here is not that an AI wrote the code. It is that the process kept a
human accountable for every decision in it.

The rules are in [CLAUDE.md](CLAUDE.md), the process in [AGENTS.md](AGENTS.md),
the scope and status in [docs/roadmap.md](docs/roadmap.md).

---

## Security posture

sift reads text written by strangers and hands it to language models. Two kinds
of stranger matter: whoever is typing in the chat box, and whoever wrote the
headline an RSS feed published. The second is the harder problem, because getting
a sentence into a crypto feed does not require touching sift at all.

Rules and data travel in separate channels. Every model call passes its
instructions through the AI SDK `instructions` property and puts only data in the
prompt, so untrusted text has no way to present itself as a rule. Headlines and
messages are sanitised at ingestion, with markup, invisible characters,
bidirectional overrides and embedded URLs removed, then quoted inside labelled
delimiters that the content cannot close, because the delimiter is stripped from
it first. A canary test runs a crafted malicious headline through the real
pipeline and asserts the call does not move.

The honest limit: injection is mitigated, not solved. No published technique
takes it to zero, and a well-written headline can still push one analysis toward
a wrong call. What makes that tolerable is that there is nothing to escalate to.
No model call in sift defines a tool, nothing a model returns triggers a fetch or
a write, and a successful injection buys exactly one wrong analysis, which gets
scored three days later and shows up in the track record as a miss.

Full threat model in [docs/security.md](docs/security.md).

---

## Track record

![the track record page](docs/media/demo-track-record.gif)

The page reports directional accuracy over the last 30 days, a breakdown by coin
and by trend, and the confidence gap between calls that were right and calls that
were wrong.

At the time of writing the dataset is one scored call. That is not a track
record, it is a working evaluation loop with almost nothing in it yet, and the
page says so rather than showing a triumphant 100 percent. Directional accuracy
only starts meaning something in the tens of calls, and calibration, where calls
made at 80 percent confidence should be right about 80 percent of the time, needs
a few hundred. Reporting either now would be reporting noise.

---

## Cost

**About $0.0033 per analysis**, averaged over the 19 stored runs that carry a
recorded cost, at roughly 1,900 tokens each. A third of a cent.

Three things keep it there.

The cheap model does the bulk work. Extraction reads fifteen headlines on
`gpt-oss-20b`, synthesis reads five bullets on `gemini-3.6-flash`. The expensive
model sees the smaller prompt.

Thinking is turned down. Gemini 3 reasons before answering by default, which on
this task meant runs over a minute with most of the output budget spent on
thinking rather than on the answer, so it runs at the lowest thinking level the
model allows.

Repeat work is cached. Market data for 60 seconds, news for 5 minutes, sentiment
and extraction for 10 minutes keyed by the exact headline set. A second analysis
of the same coin inside the window makes no external calls at all.

Prices live in `src/lib/pipeline/cost.ts` as a dated snapshot rather than being
fetched at runtime, because a cost stored against an analysis should be what that
run was billed, not what it would cost today. Gemini bills thinking tokens at the
output rate but reports them only inside the total, so billable output is
computed as total minus input. Getting that wrong would undercount exactly the
runs that were expensive.

---

## Run locally

```bash
git clone <this repo>
cd sift
pnpm install
cp .env.example .env.local   # then fill in the keys below
pnpm dev
```

Only the first variable is required. Everything else degrades to a documented
lesser behaviour rather than failing.

| Variable | Required | What it does |
|---|---|---|
| `GOOGLE_GENERATIVE_AI_API_KEY` | yes | Synthesis on Gemini. Without it there is no analysis. |
| `GROQ_API_KEY` | no | Intent parsing, extraction and the sentiment fallback. Without it synthesis reads raw headlines. |
| `HF_TOKEN` | no | FinBERT sentiment. Without it the Groq fallback scores instead. |
| `COINGECKO_API_KEY` | no | Market data works without a key. The key raises the rate limit. |
| `DATABASE_URL` | no | Neon Postgres, pooled. Without it nothing is stored and the track record stays empty. |
| `CRON_SECRET` | no | Guards `/api/eval/run`. The endpoint refuses to run when it is unset rather than defaulting to open. |
| `CRYPTOCOMPARE_API_KEY` | no | Optional second news provider behind the same interface. |
| `NEWS_CRYPTOCOMPARE_ENABLED` | no | Turns that provider on. Off unless set to exactly `true`. |
| `SYNTHESIS_MODEL` | no | Overrides the synthesis model when the day's allowance runs out. |
| `MODEL_DAILY_LIMITS` | no | Per-model daily request caps as JSON, because free tier limits move. |
| `EVAL_HORIZON_DAYS` | no | How long to wait before judging a call. Defaults to 3. |
| `EVAL_NEUTRAL_THRESHOLD_PCT` | no | How flat counts as flat. Defaults to 2. |

```bash
pnpm test        # 268 unit tests
pnpm test:e2e    # 15 Playwright smokes, builds and boots the app first
pnpm build       # production build
```

---

## Status

Built and working: the chat interface over the top 100 coins by market cap, the
five stage pipeline, the model registry with usage accounting and automatic
fallback, persistence on Neon, the daily evaluation cron, post-mortems on wrong
calls, the track record page, prompt injection defenses with a canary test, and
light and dark themes.

Not built, deliberately:

- **Deployment.** The app runs locally and is not on the internet yet. This is
  the one item on the list that is pending rather than declined.
- **Post-mortem retrieval into prompts.** Gated on having enough scored calls for
  the lesson to be real, and on versioning lesson sets so the accuracy figure
  keeps meaning one thing.
- **Order book, on-chain metrics, funding rates.** Every one is a paid or heavily
  rate-limited feed. sift analyses price and news, and says so.
- **Calibration metrics and backtesting.** Both need a few hundred scored calls
  before the numbers stop being noise.
- **More than one horizon.** A three day call and a thirty day call are different
  claims and would need to be scored separately. Worth doing, not yet done.

---

Research analysis, not financial advice. sift does not produce trading signals.

MIT licensed. See [LICENSE](LICENSE).

Built by Zana Salimi. [zanastack.com](https://zanastack.com)


---

### 📡 Follow

free trading signals — daily picks → https://194-242-56-10.sslip.io/m/gh
