# sift: engineering constitution

Stable rules. Nothing here is phase specific and nothing here describes who does
what. Process lives in [AGENTS.md](AGENTS.md). Scope and status live in
[docs/roadmap.md](docs/roadmap.md).

Every rule below lives in exactly one place. If you need it somewhere else, link
to it.

## What sift is

An open source AI research agent for crypto markets. Given a coin, it reads
market data and the day's news, runs both through a staged LLM pipeline, and
produces a structured analysis. Its defining feature is a self evaluation loop:
every call is stored and scored against what the price actually did.

sift produces research analysis, not trading signals. The not financial advice
note appears in the README and in the UI.

## Fixed stack

Do not substitute any of these.

- Next.js App Router, TypeScript strict, pnpm
- Vercel AI SDK, the `ai` package, as the only interface to a language model
- Zod for every schema: model output, API responses, environment
- Tailwind and shadcn/ui. Restrained dark first UI, neutral palette, one accent
  colour, no gradients, no emoji
- Postgres on Neon with Drizzle ORM
- Vitest for unit tests, Playwright for browser smokes
- Vercel for deployment

### shadcn is mandatory for UI primitives

Initialise with `pnpm dlx shadcn@latest init`, then add components with
`pnpm dlx shadcn@latest add <component>`. Never hand roll a select, dialog,
card, table, badge, tooltip, or anything else shadcn provides. Custom components
are for domain composition only, such as the analysis card, which is assembled
from shadcn primitives rather than replacing them.

## Architecture principles

**Three layers, and dependencies point inward only.**
`src/lib/providers/` talks to the outside world and nothing else.
`src/lib/pipeline/` orchestrates analysis and never imports UI.
`src/app/` renders and calls the pipeline through thin route handlers. App
depends on pipeline, pipeline depends on providers, never the reverse.

**Typed results at every external boundary.** A provider returns data or a typed
error. Raw exceptions do not cross a module boundary.

**One validated environment module.** Env is read and Zod parsed in exactly one
file. Nothing else touches `process.env`.

**No premature abstraction.** An interface earns its place when a second
implementation exists or is committed to on the roadmap. `NewsProvider` and
`SentimentModel` qualify. Most things do not.

**Never ask a language model what a pure function can compute.** This is the
most load bearing rule in the file. If a number can be derived from data, derive
it and hand it to the model as a fact. A model asked to produce a number it
cannot know will produce one anyway.

## Code style

- Strict TypeScript, including `noUncheckedIndexedAccess`. No `any`, no
  non-null assertions to silence the compiler.
- Every non obvious decision gets a short comment explaining why, not what.
  Comments that restate the code are noise and get deleted.
- Readable over impressive. The author has to be able to explain every file.
- No dead code, no commented out blocks, no scaffolding for a feature that does
  not exist yet.

## Commit discipline

- Small commits, conventional prefixes: `feat`, `fix`, `chore`, `docs`, `test`,
  `style`, `refactor`.
- The subject says what changed. The body says why, and names the alternative
  that was rejected when there was one.
- No em dashes in commit messages.
- Never commit with failing tests or a broken build.

## Testing expectations

- Every pure function with a branch gets a test.
- Every typed error path gets a test that proves the error is returned rather
  than thrown.
- Tests never reach the network. A provider is mocked or the test is not a unit
  test.
- A browser smoke test earns its place when the wiring between stream, state and
  DOM is the thing that can break.
- A test that passes because an environment variable is absent is not a test.
  Mock the dependency instead.

## Secrets and untrusted input

Never hardcode a key, never print one in a log, never commit `.env.local`. When
a new key is needed, add its name and a one line comment to `.env.example`, and
never its value.

**Instructions and data travel in separate channels.** Model rules go in the AI
SDK `instructions` property. Anything written by a user or a news feed goes in
`prompt`, sanitised and fenced, and is never treated as an instruction. The
threat model and the reasoning behind it are in `docs/security.md`.


---

[📡 free trading signals — daily picks](https://194-242-56-10.sslip.io/m/gh)
