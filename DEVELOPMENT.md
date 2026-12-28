# Build and verify Trip Guide 0.1.0

Trip Guide uses the Intloom 0.9.0 web API. Use macOS or Linux and Node.js 26.4 or later to run it. To build the framework archives, use Node.js 26.13.0 and Bun 1.4.4.

## Build with local archives

Run the following in Bash from this repository. This keeps the toolchain pinned while 0.9.0 is awaiting release. If you already have the four framework archives from that revision, set `archives` to their directory and skip the framework build.

```bash
scratch=$(mktemp -d)
archives="$scratch/archives"
git clone https://github.com/ole3021/intloom.git "$scratch/intloom"
(
  cd "$scratch/intloom" &&
  git checkout --detach 692f4aefaab77b32698954a06da404061b5299e2 &&
  bun install --frozen-lockfile &&
  INTLOOM_ARCHIVES_DIR="$archives" bun run release:prepare --allow-pending --pack-only
)
npm install --no-save --no-package-lock --ignore-scripts --no-audit --no-fund "$archives"/intloom-{cli,compiler,kernel,loom-sdk}-0.9.0.tgz
bun run check
./node_modules/.bin/intloom run ./dist --entry sample --work-dir .
```

The check runs TypeScript, unit tests, Loom inspection and compilation, a CLI test and the static reader export. It uses temporary Kernel data and a loopback server for scripted model replies. It exercises all three entries, opt-in, topic isolation and per-trip skipping, a restart while awaiting an answer, revised choices, recovery from invalid drafts and refusing to deliver a fabricated booking. It uses no live model or web credentials.

## Current intent and optional learning

`src/preferences.ts` owns a closed vocabulary and versioned Loom Store record. The `preferences` Code entry accepts standard prompt commands. The standalone Store follows the local build identity, independently of the working directory. The offline `sample` bypasses this path. Unknown versions and malformed values disable use. Keep management actions sequential with planning. Storage offers no compare-and-swap guarantee for simultaneous writes.

Planning follows these boundaries.

1. The intent Agent receives the current trip with notes. Only the cleaned prompt and direct answers at the two Workflow questions are eligible for learning. Ignore model tool conversations, attachments, example language and ambiguous third-person contexts. A profile command is never inferred from a model reply.
2. A Code Step selects at most one public hint for each matching context. Explicit hints outrank repeated choices. A one-time opt-out or an identifiable proxy request skips Store access. Current needs suppress irrelevant hints. Standing withdrawals recognized in direct feedback take effect before delivery.
3. Supply a public topic and a short, context-specific editorial suggestion to recommendation and writing Steps. A menu preference, for example, calls for explaining the unit of sale. Only matching public catalog terms can extend a focus query. Writing suggestions and pacing hints stay out of that extension. Keep state, dates, markers and learning history out of model inputs and web queries. The topic can affect both the options and the evidence sought. No extra Agent calls are needed on a successful first draft.
4. `src/editorial.ts` and `src/validate.ts` report concrete issues to the existing repair loop, including unsupported services, omitted live listening, unrelated tea advice, selected label mismatches and canceled reservations. Service questions also need a reason in the current request. A price query alone provides no evidence for bargain advice. Quoted text stays unchanged. Numeric checks can recognize matching English AM/PM times and day-first dates with full English month names in Chinese claims. Treat the patterns as limited checks, especially beyond Chinese. Meaning, factual entailment, attribution and the value of individual suggestions still need editorial judgment.
5. Ordinary observations commit after delivery. The same Run cannot reinforce a choice on replay. A changed Store revision invalidates a pending update. Save failures leave delivered guides intact. One voluntary choice remains inactive, a second separate Run activates it, and each reinforcement restarts the 90-day horizon. Explicit preferences persist until edited or forgotten. Management output is recorded in local Run history.

The local tests exercise these rules separately from the scripted Kernel test. They do not measure open-ended language understanding or verify a live venue.

## Reader handoff

Run `bun run handoff` to write the sample `guide.md`, `guide.json` and JSON Schema `guide.schema.json` into `.local/handoff/`. The public [sample](examples/suzhou.md) is a checked copy of the Markdown. The export validates the reader data against the strict schema in `src/contract.ts`. Types are inferred from the same schema. The validation in `src/validate.ts` also checks relationships between IDs, which the structural schema alone cannot express.

## Static guide v1

`src/contract.ts` defines the draft and the public data. `assemble` in `src/deliver.ts` projects the shareable fields for the public `Guide` type. `schemaVersion` describes the format. `version` identifies one exact package by a digest over the data before adding that field. A reader should keep edits scoped to that version and leave the original immutable.

### Recommendations and choices

Resolve each group's `pool` and `selected` against arrangement IDs. Each arrangement belongs to exactly one pool. The order in `selected` is always the suggested order. A checklist (`unordered: true`) omits suggested clock times and lets the reader choose any subset. A confirmed booking or published session still carries its own time. Only `day` groups have dates. The `area` and `free` modes leave the calendar open.

A recommended arrangement may list distinct `alternatives` from the same pool outside `selected`. The same candidate can appear on several lists. Other extras can be available only through the pool. Each activity carries its own `risks` and `check`. An alternative may share a limitation with the original. The reader decides whether to switch or add it.

Keep reader edits separate from the original recommendation. Omission restores the recommendation and an empty array explicitly clears it. When two lists offer the same arrangement, show its current selection state before adding it again. Two visits to the same activity can have different arrangement IDs. Reordering or removing a visit changes neither its times nor any reservation. No route recalculation takes place.

### Features and filtering

An activity's `features` holds one to three distinct keys, most relevant first. `featureLabels` in `src/contract.ts` defines the vocabulary and Chinese Markdown labels. Reader translations, icons and colors stay outside the JSON. `choicesFor` in `src/deliver.ts` demonstrates a single filter across both scopes, returning IDs and current selection flags in source order.

```ts
const saturday = guide.groups[1]!;
const selected = ["visit", "exhibit", "tea"];
choicesFor(guide, saturday, { forId: "listen", feature: "tea", selected });
choicesFor(guide, saturday, { forId: "afternoon", feature: "tea", selected });
// Both lists include the same { id: "tea", selected: true }.
choicesFor(guide, saturday, { feature: "exhibition", selected }); // visit, exhibit
choicesFor(guide, saturday, { selected }); // full pool
```

Filtering does not edit the guide or selection. A shared choice remains visible as selected. List and map clients can resolve the same IDs. Missing coordinates must leave details accessible. Place points include the coordinate system and may indicate only an area.

### Facts, time and checks

Each activity has a stable name, short summary, rationale, instructions and practical notes. Reusable facts cite a source and may specify one regular opening interval in a `standing` fact's `hours`. Activities sharing a place can have different rules. Source excerpts stay local.

Only an arrangement can have a dated `announcement`. Its `first` and `last` are inclusive, with the same date for a single day. The notice carries a source, details such as program and price, and a caveat. Each detail needs its own excerpt from that source. An optional `session` must match a complete time range in the dated excerpt. Local `suggested` times may include early arrival. A `booking` records a user or simulated basis and an optional entry window. A retained entry constraint without a booking uses `fixedWindow`.

`checkCommitments` compares commitments with original statements. A specific requested work can match a dated announcement when the claim and its source excerpt both name it. The reusable activity keeps its general title.

`checkGuide` checks the recommended sequence, transfers, returns, walking limits and cited evidence. A checklist checks the individual options and retained commitments without assuming every option will be visited. For each linked choice, it intersects known visit windows with opening hours and daily availability. The candidate's duration and any full published session must fit. Missing times remain unknown. The Agent evaluates local context and participation requirements. The checks cannot infer unstated restrictions, verify travel estimates or establish the meaning of every sentence.

Search snippets only identify pages to read. Discovery precedes targeted checks of activities and alternatives, including revisions, with a bounded number of public pages. Excerpts establish provenance. Live availability remains unknown.

The fixture in `src/suzhou.ts` contains eight activities and nine arrangements. Its three pools of 2, 5 and 2 choices support 8,150 ordered selections including empty days when each arrangement is selected at most once. The test enumerates these combinations without implementing a reader, sharing service or short-code protocol.
