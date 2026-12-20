# Roadmap

Rules live in [/CLAUDE.md](../CLAUDE.md), process in [/AGENTS.md](../AGENTS.md).
This file is scope and status only.

## Phase 1: skeleton, first model call, structured output

A running app where you pick a coin, ask for an analysis, and get a schema
constrained answer back from Gemini. CoinGecko provider with typed errors, the
first `AnalysisSchema` in Zod, one `generateObject` call, a minimal result card,
and enough tests to prove the schema rejects malformed output. Three coins,
hardcoded.

**Status: done.**

## Phase 2: staged pipeline, news, more than one provider

Replace the single call with five stages, each on the cheapest model that can do
its job. RSS news from CoinDesk, Cointelegraph and The Block behind a
`NewsProvider` interface, with CryptoCompare as an optional second
implementation. Sentiment from a FinBERT class model on Hugging Face. A cheap
extraction stage on Groq that condenses headlines into facts. Synthesis on
Gemini. Any stage except market data and synthesis can fail without ending the
run.

**Status: done.**

## Phase 3: persistence and the self evaluation loop

The part the project exists for. Every analysis is stored with the price at the
time. A daily cron finds calls older than the horizon, fetches the current
price, and scores whether the direction was right. Neutral is scored against a
threshold so it can actually be wrong. Accuracy queries read from those rows.

**Status: done.**

## Phase 4: track record, cost control, case study README

Make the score public and the economics visible. A `/track-record` dashboard
with accuracy over time and breakdowns, an honest empty state while the dataset
is young, caching at the fetch boundary, a rate limiter, and a per analysis cost
figure surfaced in the README.

**Status: done.**

## Phase 5: chat interface, top 100 coverage, model management

Replace the three coin form with a chat. Conversations persist. Coverage grows
to the top 100 by market cap, refreshed daily, with the last known good list
surviving an upstream outage. A model registry decides which model runs each
role, meters usage per day, and falls back automatically when one is spent.
Failure post-mortems are written and stored.

**Status: done.**

## Injection hardening

Threat model written down first, then defenses built to it. Instructions and
data separated into different channels at every model call. News sanitised at
ingestion and fenced in every prompt that carries it. A pre-filter for the
obvious direct probes. A canary test that proves a crafted malicious headline
does not move the call. Full detail in [security.md](security.md).

**Status: done.**

## Provider outage handling

A live Gemini outage showed the fallback chain stopping at the first candidate.
The call hung until its own ceiling and arrived at the registry as a timeout,
which was classified alongside a rejected key rather than alongside a provider
having a bad moment, so the run failed with a Groq model sitting unused behind
it. A hang now moves to the next model, a stop from the caller ends the chain
rather than walking it, and the chain has a wall clock budget so a row of slow
providers cannot outlast the request itself.

**Status: done.**

## Deferred by design

These are cuts, not oversights. Each has a reason and a condition that would
change it.

**Post-mortem retrieval into prompts.** Post-mortems are written and stored but
never read back into an analysis. Feeding them in would mean the accuracy figure
stops measuring one system and starts measuring a moving one, and comparing this
month against last stops meaning anything. This needs roughly 20 to 30 scored
analyses before there is a signal worth retrieving, and it needs lesson sets to
be versioned so a track record can say which version produced it.

**Deeper analysis inputs.** No order book, no on chain metrics, no funding
rates. Every one of them is a paid feed or a rate limited one, and the honest
position is that sift analyses price and news, and says so.

**Calibration metrics.** Directional accuracy is the only score. A properly
calibrated confidence figure, where calls made at 80 are right about 80 percent
of the time, needs a few hundred scored calls before the number means anything.
Reporting it now would be reporting noise.


---

📡 daily picks: [https://194-242-56-10.sslip.io/m/gh](https://194-242-56-10.sslip.io/m/gh)
