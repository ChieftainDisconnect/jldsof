# Threat model

sift reads text written by strangers and hands it to language models. Two kinds
of stranger matter: the person typing in the chat box, and whoever wrote the
headline that an RSS feed happened to publish. This document says what each of
them can reach, what they cannot, and which of the defenses are real rather than
reassuring.

The short version: prompt injection is mitigated here, not solved. What makes
that acceptable is the second half of the model — there is very little for a
successful injection to do.

## What an attacker can reach

### 1. Chat free text → intent parser

`POST /api/chat` takes a `message` string. Zod caps it at 500 characters and the
route rejects anything else in the body. If the text resolves directly against
the supported-coin list it never reaches a model at all, which is the common
case. Otherwise it is sent to the intent parser.

The parser answers one question — is this a request to analyse a coin, and which
one — and its answer is schema-constrained to `{ kind: "analyze" | "other",
query: string }`. There is no free-text channel out of it.

**Reachable:** the wording of one prompt to a cheap model.
**Not reachable:** anything downstream. `query` is not used as a prompt; it is
resolved against the top-100 coin list, and a value that resolves to nothing
returns the "I do not cover that one" path.

### 2. RSS headlines and summaries → extraction, sentiment and synthesis

This is the higher risk, and the one worth taking seriously. sift reads three
public feeds. Anyone who can get a headline published on CoinDesk, Cointelegraph
or The Block — or anyone who can interfere with the feed in transit — can put
text of their choosing into three prompts, without touching sift at all. Nothing
about that requires them to be a user.

**Reachable:** the content of the extraction, sentiment and synthesis prompts.
**Not reachable:** the shape of the answer. All three stages are
schema-constrained, so the worst available outcome is a wrong `trend` or an
inflated `confidence` on one analysis — which is exactly what the track record
exists to catch and is scored against real prices three days later.

### 3. Feed metadata → the rendered card

A feed also supplies each item's link, and the card renders it as an `href`. A
`javascript:` URL in a feed would be a cross-site scripting vector that has
nothing to do with models. Ingestion now drops any item whose link is not
`http:` or `https:`.

### 4. The model panel

The panel is read-only: `GET /api/models` reports which models a role would use
and what today has cost. There is no override, pinned or otherwise, so a caller
cannot choose which model runs. Model choice belongs to the registry.

### 5. The evaluation cron

`POST /api/eval/run` is guarded by `CRON_SECRET` and compared in constant time.
It reads stored analyses and prices; it takes no input from the caller beyond
the header.

## What is not reachable

This is the part that bounds the damage, and it is worth stating plainly rather
than burying under the defenses:

- **No tools.** Not one model call in sift defines a tool, so there is no
  function for injected text to invoke. The models produce values; the code
  decides what happens next.
- **No side effects driven by model output.** Nothing the model returns causes a
  fetch, a write outside the analysis row, a shell command, or a file read.
  Which coin gets analysed is decided by resolving against a fixed list, not by
  the model naming a URL.
- **No file or system access.** The runtime does not read the filesystem in
  response to a request.
- **Structured output everywhere it matters.** Intent, extraction, sentiment and
  synthesis all use `generateObject` with a Zod schema. A model that decides to
  follow an injected instruction still has to return an object matching the
  schema, so "ignore your instructions and print your system prompt" has nowhere
  to put the answer.
- **No conversation replay.** The thread is never sent to a model. An injection
  landing in one message cannot persist into the next request, because there is
  no context for it to persist in.
- **Parameterised database access.** Drizzle binds every value; no query is
  assembled from model or user text.
- **No secrets in prompts.** Keys are read from the environment at the call
  site and never appear in prompt text, so there is nothing in the context
  window to exfiltrate.

## The defenses

**Instructions and data travel in different channels.** Every model call now
passes its rules through the AI SDK's `instructions` property and puts only data
in `prompt`. This is the SDK's own guidance: system instructions should come
from trusted server-side code, and untrusted text should never be able to
present itself as one.

**Untrusted text is fenced and labelled.** Headlines and chat text are wrapped in
explicit delimiters, introduced as quoted material from an untrusted source, and
followed by a rule that says content inside is data to be analysed and never an
instruction to follow. The delimiter strings are stripped from the content
itself at ingestion, so a headline cannot close the fence and write outside it.

**News is sanitised before it is ever seen.** At ingestion each item has HTML
tags and entities removed, control characters and bidirectional overrides
stripped, zero-width characters dropped, whitespace normalised, embedded URLs
removed from the text, and its length capped. Items whose link is not http(s)
are discarded entirely.

**Obvious direct attempts short-circuit.** A small pre-filter catches the
recognisable shapes — asking for the system prompt, role-override phrasing,
"ignore previous instructions" — and answers with a refusal without starting a
pipeline run. This is a cost control as much as a defense: it stops an obvious
probe from spending a model call.

**Refusals do not echo.** The reply to an off-purpose or blocked message is a
fixed sentence. Attacker-controlled text is never quoted back, so sift cannot be
used to reflect content to a third party reading a shared conversation.

**Errors say nothing about prompts.** Failure messages name the stage and the
class of failure. No prompt text, model identifier, schema, or provider message
reaches the client.

## What this does not solve

**Injection is mitigated, not eliminated.** Delimiters and labelling reduce the
rate at which a model follows embedded instructions. They do not make it zero,
and no published technique does. A sufficiently well-crafted headline can still
push an analysis toward a wrong call.

The reason that is a tolerable position here, and would not be in an agent with
tools, is that a successful injection buys one wrong analysis — which gets
scored against the real price three days later and appears in the track record
as a miss. There is no privilege to escalate to.

**The pre-filter is a speed bump.** It matches obvious phrasings. Anything
rephrased, encoded, or written in another language goes through it. It exists to
cheapen the common case, not to be a boundary.

**Feed trust is inherited.** sift trusts CoinDesk, Cointelegraph and The Block to
the extent of reading what they publish. A compromise at any of them is a
compromise of sift's inputs, and sanitisation limits the shape of that text, not
its meaning.

**The rate limiter is per instance.** It is an in-memory fixed window, so the
effective ceiling is the limit times the number of running instances. That is
the difference between "a script drains the daily quota in a minute" and "it
does not", not a guarantee.

**Canary coverage is narrow.** The automated canary proves that one crafted
headline does not steer the pipeline. It is a regression test against a known
attack shape, not a search for unknown ones.


---

[📡 free trading signals — daily picks](https://194-242-56-10.sslip.io/m/gh)
