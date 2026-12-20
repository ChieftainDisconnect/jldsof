# How sift gets built

Process only. The rules being followed are in [CLAUDE.md](CLAUDE.md). What is
being built, and in what order, is in [docs/roadmap.md](docs/roadmap.md).

## The team

Five roles, spawned per phase as needed. Not four, not seven. A wider cast adds
coordination cost without adding quality, because the five below already cover
the responsibilities a wider cast would split up.

**Lead and architect.** Reads the phase scope, breaks it into tasks, assigns
them, integrates the results, resolves conflicts between them. The only role
that commits.

**Backend and AI engineer.** Providers, pipeline stages, schemas, database,
evaluation logic. Owns everything under `src/lib/`.

**Frontend engineer.** Pages, components, states, composition from shadcn
primitives. Owns the UI under `src/app/` and `src/components/`. Applies the
design constraints from CLAUDE.md before building a screen, not after.

**QA and test engineer.** Writes and runs the Vitest suites for the phase, plus
Playwright smokes where a browser check adds something a unit test cannot.
Reports failures to the lead and does not fix application code directly.

**Code reviewer.** After integration, reviews the whole diff against the
principles in CLAUDE.md: layer boundaries, typed errors, dead code, noise
comments, shadcn only primitives. Produces a written review. The lead addresses
every finding before the phase can be called done.

## Plugin usage

Each of these has one job.

| Plugin | When |
|---|---|
| context7 | Mandatory before touching the AI SDK, Drizzle, shadcn/ui or the Next.js App Router. These libraries change signatures often and training memory is stale. Pull the current docs. |
| playwright | QA browser smokes. |
| code-review | The reviewer role, at every phase boundary. |
| humanizer | All prose the repo ships: README, docs, UI copy, error messages. |
| superpowers, ponytails | The general working method, active throughout. |
| caveman | Available when debugging is stuck. Not part of the normal flow. |

## Phase gates

Work goes phase by phase. Never build ahead of the current phase.

A phase is done when all of these are true:

1. Code is integrated and the layer boundaries hold.
2. Tests are green, including the browser smokes.
3. The production build succeeds.
4. Code review has run and every finding is addressed or explicitly declined
   with a reason.
5. An internal learning writeup for the phase is complete. It is kept outside
   the repo.
6. The human has reviewed and said to continue.

Point six is not a formality. Stop at the boundary and wait.

## When the spec meets reality

If something in the roadmap turns out to be wrong, because an API changed, a
model was retired, or a feed died, do the closest correct thing and say so
clearly in the phase summary. Do not silently substitute. Several of the more
interesting decisions in this codebase came from a spec assumption that did not
survive contact with the actual API, and those are worth surfacing rather than
smoothing over.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->


---

📡 Signals: [free trading signals — daily picks](https://194-242-56-10.sslip.io/m/gh)
