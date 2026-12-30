# Build and verify Trip Guide 0.1.0

Trip Guide uses the Intloom 0.9.0 web API. Use macOS or Linux and Node.js 26.4 or later to run it. To build the framework archives, use Node.js 26.13.0 and Bun 1.4.4.

## Build with local archives

[CI · Verify Loom](.github/workflows/verify.yml) runs **Merge checks** on pull requests to `main`. The same checks can run manually or as part of a release.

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
```

The check runs TypeScript, unit tests, Loom inspection and compilation, a CLI test and the static reader export. It uses temporary Kernel data and a loopback server for scripted model replies. The CLI tests run the default `main` workflow. They cover restarting while awaiting an answer, revising choices, recovering from invalid drafts and refusing to deliver a fabricated booking. Every guide returned by the CLI is parsed from disk and rendered again. Its version must match the receipt and its Markdown must match the delivered file. A separate test in `test/tools.mjs` uses the installed Kernel's diagnostics server, an in-process model fixture and a WebProvider fixture to exercise actual tool rounds and read back delivered files. The tests use no live model or web credentials.

To plan a trip yourself, configure a default model and run the built Loom. This command can incur provider charges.

```sh
./node_modules/.bin/intloom run ./dist --work-dir . --prompt '苏州三天，想拍街景、听评弹，下午走慢一点。'
```

The [historical verification record](VERIFICATION.md) covers earlier model comparisons, browser checks, limitations and failures.

## Verify and publish the npm package

After `bun run check`, reproduce the CI package check with the same framework archives.

```sh
node scripts/verify-package.ts pack .local/verified "$archives"
```

This packs `dist/`, checks the [MIT License](LICENSE) and the build manifest, and runs the installed package in a clean directory. The only entry is `main`. The CLI tests omit `--entry`. The root `prepublishOnly` script blocks accidental publication from the source directory.

[`Release · Publish Loom to npm`](.github/workflows/publish.yml) runs on pushes to `main` and by manual dispatch. Publishing requires the `main` branch and the GitHub repository variable `NPM_PUBLISH_ENABLED=true`. Leave it unset to run verification with publishing disabled.

### First release

1. Wait for the public npm release of `intloom`, `@intloom/cli`, `@intloom/loom-sdk`, `@intloom/kernel` and `@intloom/compiler` at `0.9.0`. The local framework archives support development while these versions are pending.
2. After the first release is authorized, have a maintainer initialize `@ole3021/trip-guide` with a placeholder under a separate tag such as `bootstrap`. Reserve `latest` for the first release.
3. Restrict the GitHub environment `npm` to `main`. Configure the package's [npm trusted publisher](https://docs.npmjs.com/trusted-publishers/) for GitHub Actions, repository `ole3021/trip-guide`, workflow filename `publish.yml` and environment `npm`. Allow direct `npm publish`. Only the upload job needs OIDC credentials. No long-lived npm token is required.
4. Enable publishing and dispatch the release workflow on `main`. Complete the first successful publish within two days of creating the trust configuration, or it expires.

For subsequent releases, change `version` in `package.json` in the release pull request. With publishing enabled, merging to `main` triggers release. An existing version is never uploaded again. Before uploading a new version, the workflow checks that the tested archive installs with dependencies from the public registry. It publishes that same archive with public access and verifies the exact version using a fresh installation from npm.

If npm accepted the upload but verification failed, rerun the failed **Verify npm installation** job in the original workflow run. It checks the exact version and `latest` against the tested archive's SHA-512 integrity before installing by name. A new workflow run skips a version already on npm.

## From request to delivery

`loom.yaml` declares `entry: ./main.ts`. Intloom assigns the single entry the ID `main` and selects it by default. The workflow uses the current request, notes and replies to establish the traveler's preferences for this trip.

The original request index gives each independent assignment an ID. The scope Agent carries it through `brief.needs`, including withdrawn requests. Each item has an actor, source turn, continuous excerpt, task, expectation and decision. The decision can be `constraint`, `preference`, `confirmed`, `delegated`, `unresolved`, `excluded` or `background`. A consequential unresolved choice needs a question. A request for advice about preparation can be fulfilled without a scheduled visit. Background reservations can constrain a route without becoming an activity.

An explicit request for a backup uses the internal `alternative` role. A reviewed guide must link it to an unselected, usable arrangement. A pending option can document a gap but cannot count as fulfilled. A requested main experience still needs a selected arrangement. These roles stay out of the reader file.

A request to choose an area or a way to prepare can be as important as an activity. It needs a decision and specific reader advice. Only activities to be undertaken need a place in the itinerary. A partially supported outcome needs a passage explaining a remaining condition or a way to check it. An unverified activity still cannot be a default.

### Discovery and preflight

`orient` builds the original request index once. Each `explore` iteration interprets the latest answer against the last validated brief, allows one structural correction, then offers concrete tradeoffs. After the initial brief, the interpreter can list an unchanged need by ID. Code resolves it only against the preceding accepted brief before checking the full set, including the original quotes and field ownership. Unknown references, missing items, duplicates and unauthorized changes still block progress. Destination and transport have separate need IDs when relevant. An initially open request keeps a choice until answered. A newly discovered decision can be displayed before it enters the brief. The proposal can surface a conflict even when the original choices are settled.

The durable `ask` saves the exact candidates, questions, option codes, assumptions and cleaned answer together in `turns`. Record rejection reasons separately from suggested choices. Each accepted field change retains its old and new values, turn ID and supporting quote. Code checks literal excerpts, group membership, the scope of changes and protected values, including dates, trip length, budget, limits and bookings. The reviewer must still decide whether the words authorize the change. A failed correction never becomes the next baseline.

When the burden of travel motivates an extra day or fewer stops, the advisor should ask what load the traveler can accept as part of the same choice. Consent to a longer trip does not establish a per-leg or daily tolerance.

A proposal distinguishes an open time tradeoff from a fixed horizon or an unrelated conflict. The planner interprets explicit refusals and comparison-only requests. For a time tradeoff on an undated multi-day trip, the workflow can ask once about adding one night. Fixed visits, a last-day return window or a previous length change suppress that suggestion. The displayed question and suggested day count go into the same turn. A bare yes to this compound question cannot authorize a change to a protected field. The original trip remains in force until an answer supports the change.

A preference sufficient to compare directions can still leave a specific destination or transport choice open when the traveler requests a guide. For such a guide the workflow carries the original need and quote into a pending choice. Requiring clarification grants no permission. An unrelated preference cannot be reopened this way. Changing an expectation or confirming or delegating the choice still requires the corresponding answer. A free list can leave transport open.

The interpretation step receives the IDs of choices actually displayed and the turns in which they appeared. A traveler can answer that a detail is undecided. For a reversible preference, keep its original goal, the reply and an on-site choice. A proposal cannot automatically reopen a preference already tied to an answer. Choices marked unresolved still block approval. A traveler’s own proposed departure or return can be discussed without external evidence. An asserted service schedule, admission cutoff or reservation rule still requires evidence.

Six answers allow seven passes. The final pass consumes the sixth answer and cannot ask again. A clear request can finish exploration without a question. Before detailed planning, `routeCheck` compares core time, travel and reserves against the available window for each day or the entire area route. A settled route with a missing outline or the wrong number of parts gets one estimate-only pass. It cannot change the brief, override a stop or authorize another day. A conflict can reopen the decision. An explicit stop, an incomplete required outline or an outstanding choice at the limit restricts planning to conditional advice using the evidence already available.

A settled direction with missing public facts retains the research allowance. Code copies each outstanding condition to `brief.openChecks` with its day. A guide must cite supporting sources in the corresponding route's `resolves`. Each source must already support a leg, selected activity or applicable announcement in that group. Experience-only pages cannot establish a transport or admission rule. The author and reviewer must read the originals separately. The reviewer checks that they resolve the specific conditions. A source ID alone cannot prove that. A simultaneous time conflict still goes to the traveler for a decision.

A protected `actor` records who is affected. Store the changing trip horizon in the calendar and limits. The scope check catches common duration and clock expressions copied into a participant role. A time-specific condition on a particular traveler remains in the supporting quote and applicable expectation or limit. Before freezing a need, the validator also checks for a copied trip length in an unrelated expectation. An independent condition like a fourth-day appointment retains its scope. A departure requirement should refer to the whole trip, leaving a later authorized change to the calendar and its owner. Common Chinese and English forms are recognized. The reviewer checks the rest.

| Responsibility | Inputs and output | Access |
| --- | --- | --- |
| Planning | Orientation and scope capture intent. Proposal offers tradeoffs. Planning produces a structured candidate for the current brief and answers. | Proposal, route study, planning and revision can use the research tools and `readEvidence`. |
| Review | A fresh Agent receives the brief, cleaned inputs and actual replies, the projected reader content, citation index and target keys. It returns one disposition per need and excerpts from reader-visible fields. | `readEvidence` and `validateTrip`. Review gets no previous verdict or writer rationale. |
| Guide | A sparse set of wording changes for a reviewed itinerary. Questions and comparisons proceed directly to Markdown. | No research or itinerary mutation tools. Code preserves IDs, places, selections, durations, bookings, references and factual records. |

The planner and reviewer share [Experience Planning](skills/experience-planning/SKILL.md). They apply the relevant interests to the core experience, time window, access, preparation, actions, fallback and effect on the rest of the trip. The planning call handles this work alongside route design. The reviewer independently checks reader-visible actions and tests an earlier return, changed transport and removal of optional stops on routed guides. The other Skills cover trip planning, public research, source review and guide writing. Schema and Code enforce the boundaries described below.

### Travel time and activity windows

The model can request `transferMinutes: "derive"` for a selected stop on one ordered route with at least one incoming leg. The planner sums the upper bounds of its incoming legs before validation. Numeric estimates remain explicit assertions. The guide and reader contract still accept numbers only.

The schedule simulator records each selected stop's end and the group's end on the same clock. The group text uses the resulting budgets, including unavoidable waits. Listed walking can be a component of an incoming leg. Adding it again would inflate the duration. Changing selections invalidates these route estimates.

The private route can group travel legs into driving, cycling, transit and walking. If any leg is classified, classify all travel and shuttle legs. Separate walking from parking, other travel and waiting. The reader sees the original budget in group advice. A route edit still requires checking travel again.

Use `maxDrivingMinutes`, `maxCyclingMinutes` or `maxTransitMinutes` only for an explicit cumulative daily or whole area route limit. Each includes the return. A defined cap requires categories and is checked against the upper bound across breaks. The same limits apply to conditional timing calculations, where a range that straddles a limit signals risk. To prove an overrun, the calculation sums only given or sourced lower bounds in that category. Estimated rest or unverified movement cannot enlarge the proven shortfall. A mode cap on a free list or on-site scope is rejected. A single journey, continuous stretch and the entire elapsed day have different meanings. A journey tolerance stays in the need and is assessed against the actual endpoints by the writer and reviewer. The software cannot infer the route, determine how strict an ambiguous preference is or verify traffic.

For a conditional route, use anchors at event starts. The reader gets budgets between consecutive anchors, and the time still required after each activity to reach the next anchor. This includes intervening meals, packing and travel. An unknown wait preserves the lower bound and leaves that upper bound open.

### Acceptance and revision

`src/validation.ts` runs the same checks used by delivery before each independent review. The zero-argument `validateTrip` tool returns that Run's report for the current candidate. Each finding gives a rule, object IDs, a reason and available repair facts. Ordered groups include duration, walking and transfer totals. Time conflicts on a guide can reach the reviewer with their calculated limits and always block acceptance. For a feasibility question a proved conflict can itself be the answer. Structural, privacy or evidence errors go directly to correction. The validator checks each linked substitution against subsequent groups as well as earlier ones when an area limit covers the whole route.

A revision can replace existing fields in the author’s current draft using `changes`. Paths start at the document root and use zero-based indices. An author may also add a missing service clock (`notBefore`, `startBy` or `finishBy`) to an existing timing step. Time syntax, source and scope rules still apply. [Revision handling](src/revision.ts) works on a copy and rejects other missing paths, inherited properties, duplicate or overlapping paths and invalid results as one unit. An invalid change cannot approve the previous draft. In a timeline, ordered or unordered non-overlapping splices can address original step indices. All replacements are applied in reverse index order so an earlier insertion cannot redirect a later edit. A full replacement is still possible. A reviewer never receives a patch alone. Authors must read every source used after the revision, even for unchanged passages.

The initial draft and the first revision requested by independent review each have one correction for structural errors or missing reads. A studied route gets one additional attempt if the initial compact correction fails validation. It starts from the document that actually survived the last edit. The new author must reread the sources and the whole document must pass again. The author receives the validation findings, calculated durations and current source index. A repair must pass fresh independent review, including fresh reads. After an editorial objection or failed requirement, the canonical repaired document must differ from the rejected one. That check runs after technical corrections. An unchanged document may still acquire a missing source receipt if the only failure was technical. For studied multi-day trips only, an independent second review identifying a concrete editorial defect in a changed draft can trigger one last correction. A conflicting brief still stops the run. The new draft must change, pass all evidence and validation checks and receive fresh independent approval. If only a public text check blocks this last revision, an editor can replace the exact set of flagged prose fields once. It sees placeholders in their place and cannot change the time budget, evidence or other fields. The new author must read all sources. The whole revised document is revalidated and independently reviewed. No earlier verdict reaches that reviewer. Outside this bounded path a second rejection stops delivery. Every arrangement or answer option must serve an active need. A missing or contradictory brief flagged by the reviewer stops delivery for clarification. No repair can change the confirmed brief. If the editor changes protected details or uses invalid IDs, it gets one more attempt from the original approved draft. If the replacement also fails to merge, both patches are discarded. Delivery uses the separately retained approved version and says so in the summary. A changed Guide edition undergoes both deterministic validation and a new independent review against the approved wording. An unchanged edition skips that last model call. Remaining failures return `needs_revision` with no guide. Delivery checks the final document again and validates the H5 v3 projection before writing.

`src/editorial.ts` and `src/validate.ts` check for unsupported services, omitted live listening, unrelated tea advice, label mismatches and canceled reservations. Advice should address the current request. Asking about a price alone gives no reason to recommend bargains. Numeric checks can recognize matching English AM/PM times and day-first dates with full English month names in Chinese claims. Meaning, factual support, attribution and the value of individual suggestions still require editorial judgment.

## Answer or guide

The intent Agent records whether the user wants a guide, a comparison or an answer to a specific question. The workflow saves results under `trip-guide-<run-id>/` in the working directory. A full guide requires a feasible default choice and includes `guide.md` and `guide.json` for a compatible local reader. A comparison, an answer, conditional advice or an explanation of infeasibility uses the internal decision schema, emits a single `guide.md` and returns `saved` with a digest of that file. There is no empty or placeholder reader package. Consumers should inspect the delivered items before looking for `guide.json`. Both paths check public content and evidence before writing. A conditional answer must disclose its gaps. Failed validation or review returns `needs_revision` without a deliverable.

### Timing an answer

Once a direction is settled, conditional advice for an ordered guide supplies one `timing` chain per day or one for the whole area route. An unresolved choice can stay a comparison of directions without a speculative itinerary. A question or comparison can include a chain per option. Each step provides a duration range, basis, optional start floor, start or finish deadline, and any matching fixed commitment. For any requested subtotal, assign the same optional `category` to each matching step. Intervening breaks and implicit waits count toward elapsed time only. A missing upper bound stays unknown for the whole chain and the affected category. Only supplied or sourced steps can assert clocks. Optional `anchor` labels split time budgets at relative events when the trip date or service time is unknown. A `gate` describes what to check, how to respond and what would be lost.

The writer can abbreviate an estimated step as `["walking","Pier to ticket desk",5,15]`. A fifth field names an event. A null maximum means the duration has no reliable upper bound. [Expansion](src/planning-steps.ts) happens before the checks. Use the full step for commitments, public schedules and scoped limits.

A conditional answer can provide `timing.trialStart` instead of a sourced start, together with a gate. [The solver](src/decision-timing.ts) displays the proposed budget and checks it against actual restrictions, including next-day rest. If the approach has no upper bound, a pair of independently timed events can still reveal an impossible connection between them. A failed trial cannot prove the whole trip impossible. In ordered daily guides, `route.trialStart` fixes the departure for the main route, substitutions and reduced route. The simulated end and stop times are printed in the existing group advice. Conditional trials separate the outing from overnight rest. When a later gate or next departure sets a binding cutoff, the calculation accounts for the whole remaining chain, including the way back and overnight rest.

Walking limits apply separately to the trip and to the marked consecutive onsite steps. A sourced clock and an estimated service duration are distinct. A zero-duration step can carry the published constraint at the appropriate boundary. A following ride or preceding checkout budget must have its own basis. A maximum waiting allowance runs from the actual beginning of the wait. Stop at the earlier of that limit and any computed downstream cutoff. Neither the clock calculation nor a time allowance guarantees admission.

The multi-day conditional Markdown presents the daily choices and critical steps together, followed by the full calculations and source references. The short view takes its lines directly from the audited calculation, including any conflict. An ordered guide uses activity end times. Further cleanup, rest and travel to the destination all count after that moment.

When a day has a proposed start and a bounded timeline, the reader may see an estimated transfer whose slow start lies closest to its latest feasible start. This compares starts, never adds the slack of overlapping sections and ignores an implicit midnight cutoff. If a moving onsite allowance constrains entry the shortcut is omitted.

When waits are the only unbounded steps before arrival, a separate calculation fixes them at their stated minimum and runs the timeline again. A fixed opening can absorb some of the earlier arrival. The reader sees that counterfactual range only when the recalculation fits. It cannot change the original clock limits or produce a proof of feasibility.

For a multi-day conditional itinerary, `tripMovement` aggregates the classified travel steps across the entire ordered trip. This gives the writer, reviewer and traveler the same transport totals without duplicating numbers in free text. Alternatives, incomplete days and unclassified steps do not produce a total. A missing upper bound stays open. Mode totals cannot establish compliance with a limit per journey or per day.

A trailing meal or rest still counts toward daily elapsed time, even on the last day. The summary shows when that block starts. The earliest and latest arrival at a fixed or seasonal opening can create different waits. The quick view lists those waits separately from explicit waiting steps. Adding their maxima can overstate the total. The timeline includes both kinds of waiting exactly once.

The final wording pass excludes source quotes and checks the whole masked context for private content before it leaves the validator. When an editor changes an approved guide back to a substantively rejected draft, the workflow falls back to the approved guide. A missing read alone still permits the same text to be reviewed with fresh receipts.

### Daylight and other deadlines

[Preflight](src/windows.ts) adds the necessary minutes and reserve for each proposed critical path. A negative margin flags a plan that needs more time. The available time and any proposed deadline are hypotheses. They confer no ticket, service or date validity.

[Daylight](src/daylight.ts) uses a whole-degree regional sample and a constant UTC offset. It works locally and never writes a point into the map. Split a season at offset changes. It samples every day of an inclusive period of at most 366 days and rounds outwards to whole minutes. Polar or ambiguous crossings have no usable range. In a conditional trial, `reachBy` uses the earliest event for readiness and `waitUntil` reserves time through the latest event before proceeding. This is a conservative test across different dates, even when the extremes occur on different days. The actual horizon, weather, access and any artificial lighting need separate checks.

### Testing a schedule before writing

When a multi-day route investigation returns unresolved dependencies, `scheduleDays` builds a sequence of actions per day. `projectDays` checks the day numbers, starting clocks, classifications, gates and overnight spans. The writer sees the route, totals and calculated times. A trial can flag a conflict in that proposed schedule without establishing that all possible routes are impossible.

The writer may explicitly adopt every projected day in order using `useDay`. `joinSchedule` refuses a partial, repeated, reordered or invalid selection. The author may instead write a full corrected draft. Either path enters the same validation, source checks, independent audit and final delivery gates. The timing step cannot approve an answer, turn an estimate into evidence or lend source receipts to the author. Subsequent edits operate only on fully expanded documents. Consult the [stage diagnostics](evaluation/README.md#isolating-a-failure) for reproducible checks.

### Overnight and transfer checks

A chain ending in rest includes the rest in elapsed time. When the chain uses anchors, the renderer also splits off the trailing block of rest at the first such step, keeping an explicit anchor if supplied. It does not infer arrival from a place name. For example, the time to leave a venue and walk back should be visible separately from the following meal and sleep. A shortcut can only reclaim time already budgeted for an action that is still in the future. Required exit checks must remain. Guide copy reminds readers to preserve commitments when editing their selections.

On a multi-day trip, a final block of rest after the journey can extend into the following day. The journey itself still has a midnight boundary. A supplied window or maximum duration still applies to the full chain. In a conditional daily itinerary, an explicitly timed start on the next consecutive day bounds the previous night's rest. When that handoff is uncertain, a possible overnight spill stays conditional. An independent comparison option or a date separated by a gap cannot supply that cutoff.

A proved violation of a mode limit remains decisive even when another part of the chain already has an estimated overrun. An unverified departure from the accommodation can be proposed as a personal choice. A timetable, boarding clock or entry cutoff requires corroboration even when the claim spans the travel label and its condition.

[Timeline](src/timeline.ts) propagates lower and upper paths, waits for service, and works back from each deadline to the same starting point. A flexible start may absorb waiting before entry. On-site limits use elapsed time from actual entry to exit. A fixed instant stays fixed. A missed connection renders later calculations as hypothetical. An estimate alone cannot certify impossibility. A time-based rejection needs a proved conflict for each submitted alternative. A non-time rejection requires source evidence and semantic review.

[Decision timing](src/decision-timing.ts) supplies one rendering for the reader and for independent review. For advice with event anchors it shows each step between milestones and the time to reserve after activities, including the final return. Waiting at the next opening counts toward the approach. An unknown wait keeps the affected upper bound open. The validation tool exposes only numeric bounds, shortfall, position and status in `timelines`. `impossible` describes the inputs to that chain. A calculated departure threshold does not establish a published service. The reviewer checks the claimed endpoint, assignment of categories, inclusion of necessary steps, assumptions, relevance of evidence and actual fallback. The numeric checks cannot prove that a label describes a real service, associate every number with the correct action, or verify arbitrary natural-language arithmetic. Neither the private timing structure nor the research checklist enters the v3 reader.

## Reader handoff

Run `bun run handoff` to build `guide.md` and `guide.json` from the [Suzhou test fixture](test/fixtures/suzhou.ts) in `.local/handoff/`. The directory also contains a structural JSON Schema and a browser module. The [expected Markdown](test/fixtures/suzhou.md) records the historical scenario and simulated reservation. The check imports a copy of `reader.mjs` outside the source tree in Node.js. It checks the exported guide, edited selections, pending candidates and broken links. Browser interaction belongs to [Trip Guide H5](https://github.com/ole3021/trip-guide-h5). Keep a trusted copy of the reader with that application. Never execute code supplied inside an uploaded guide.

```js
import { guideSchema, choicesFor } from "./reader.mjs";

const result = guideSchema.safeParse(JSON.parse(content));
if (!result.success) throw new Error("Invalid travel guide");
const guide = result.data;
const firstGroup = choicesFor(guide, guide.groups[0]);
```

Handle malformed JSON at the file boundary. Validate the original guide before applying reader edits. The same schema runs before delivery writes either file. The browser entry in `src/guide.ts` includes feature labels and uses `src/reader.ts` to check ownership, sources, time constraints and linked substitutions. JSON Schema alone describes only the shape. Checking original excerpts, traveler commitments and private limits still requires `src/validate.ts` during planning.

### Writing for a reader

Planning, Review and Guide use these conventions. They guide the wording. Earlier format 3 guides can use other wording and a single practical note.

| Field | Reader use |
| --- | --- |
| `title`, `intro`, group `title` and `advice` | Use the short titles for navigation. The introduction and group summaries describe the original plan. Derive current counts, order and dates from the data. After edits, keep the original advice separate from a summary of the new choices. |
| `preparation`, `gaps` | Keep trip-wide advice and research limitations available. Derive reminders for the current selection from the affected activities and arrangements. |
| Activity `name` and `summary` | A short place and action such as “平江路 · 在巷口拍倒影” and one concrete impression work in the list, map and alternatives. Use the full name as supplied. A name can also omit the place or separator. |
| Activity `notes`, `why`, `how`, `risks` and `check` | Lead with the first one or two practical questions in order, using their labels as headings and bodies as answers. Keep the rationale, instructions, remaining notes and limitations available. Highlight one condition that could change the choice. |
| Arrangement `idea`, `returnReason` and timing | Explain the original sequence separately from reusable activity text. Keep dated notices, reservations and unresolved participation conditions with the individual arrangement. |

Use IDs to resolve the place, activity and arrangement. The same address can have different entry rules. A repeated activity can have a different session on another date. Short labels and translated names are display text and can repeat.

## Static guide v3

`src/contract.ts` defines the draft and the public data. `src/projection.ts` selects the shareable fields and `assemble` in `src/deliver.ts` adds the content digest. Version 3 requires a compatible reader and rejects v2 data. Regenerate earlier files from the original material. Prose alone cannot restore missing conditions reliably. `schemaVersion` describes the format. `version` identifies one exact package by a digest over the data before adding that field. Use the exported version as an opaque key for edits and keep the original immutable. Re-serializing parsed objects can change key order and the digest. The schema does not authenticate a file.

### Recommendations and choices

Resolve each group's `pool` and `selected` against arrangement IDs. Each arrangement belongs to exactly one pool. The order in `selected` is always the suggested order. A checklist (`unordered: true`) omits suggested clock times and lets the reader choose any subset. A confirmed booking or published session still carries its own time. A `day` guide uses either strictly increasing group dates or a positive `dayCount` equal to the number of undated groups. Array order defines day 1 through day N. Undated guides omit suggested times, sessions and dated announcements. A numbered day can retain an entry time or window supplied by the traveler. The `area` and `free` modes omit dates, day count and entry times or windows.

For numbered days the private brief has `dates: []` and `dayCount`. The optional `day` of each limit or fixed item starts at 1. A limit without a day applies separately to each day, intersected with any day-specific limit. For example, a daily walking limit and a late arrival on day 1 both constrain day 1. For ordered area groups an unscoped limit covers the combined route. A free list keeps optional visits independent.

A recommended arrangement may list distinct `alternatives` from the same pool outside `selected`. The same candidate can appear on several lists. Other extras can be available only through the pool. Each activity carries its own `risks` and `check`. An alternative may share a limitation with the original. The reader decides whether to switch or add it.

Keep reader edits separate from the original recommendation. Omission restores the recommendation and an empty array explicitly clears it. When two lists offer the same arrangement, show its current selection state before adding it again. Two visits to the same activity can have different arrangement IDs. Reordering or removing a visit changes neither its times nor any reservation. No route recalculation takes place. When the preceding visit changes, present transfer times and route-dependent advice as assumptions of the original plan. A shared candidate has no unique predecessor.

### Features and filtering

An activity's `features` holds one to three distinct keys, most relevant first. `featureLabels` in `src/contract.ts` defines the vocabulary and Chinese Markdown labels. Reader translations, icons and colors stay outside the JSON. `choicesFor` in `src/guide.ts` demonstrates a single filter across both scopes, returning IDs and current selection flags in source order.

```ts
const saturday = guide.groups[1]!;
const selected = ["visit", "exhibit", "tea"];
choicesFor(guide, saturday, { forId: "listen", feature: "tea", selected });
choicesFor(guide, saturday, { forId: "afternoon", feature: "tea", selected });
// Both lists include the same { id: "tea", selected: true }.
choicesFor(guide, saturday, { feature: "exhibition", selected }); // visit, exhibit
choicesFor(guide, saturday, { selected }); // full pool
```

Filtering does not edit the guide or selection. `forId` looks up links from the original recommendation, even after that item was removed. The `selected` argument controls the flags on the returned items. A reader offering to replace an item should check that it is still selected. A shared choice remains visible as selected. List and map clients can resolve the same IDs. Missing coordinates must leave details accessible. Version 3 retains the v2 point format.

### Offline locations

After editorial review, the `save` step calls `locate` in `main.ts`. It reads optional UTF-8 files ending in `.places.json` locally, one city per file. Keep these files available until delivery finishes. Their contents stay outside the planning material. For example, save the following as `suzhou.places.json`.

```json
{
  "city": "苏州",
  "region": "mainland",
  "points": [
    {
      "kind": "landmark",
      "name": "苏州博物馆本馆",
      "WGS84": {
        "lat": 31.32514,
        "lon": 120.62354,
        "url": "https://www.wikidata.org/wiki/Special:EntityData/Q998042.json",
        "license": "CC0-1.0",
        "attribution": "Wikidata contributors"
      }
    }
  ]
}
```

Each record describes one landmark. It needs a `name`, a `kind` and at least one of `WGS84` and `GCJ02`. Provide authorized coordinates with a public URL, license, attribution and optional ISO timestamp `retrievedAt` per pair. A row containing both must identify the same physical location. The supplier is responsible for the city, region, rights and identity. An unreadable file, invalid record or ambiguous match cannot supply a point.

`src/gazetteer.ts` matches a place's `city`. A single file also permits a city at the start of the trip overview when the place omits it. Multiple files require explicit cities and a match in only one file. Optional `district`, `aliases` and a numeric string `houseNumber` can distinguish names. A named `intersection` (东路与西路交叉口) or `address` in the directions takes priority over a `landmark`, then an exact `road`. Rules beyond exact names target Chinese directions. Equal matches are omitted unless they share a name and lie within approximately 40 m in a shared system. The first record is kept intact.

To create a local file from an [OpenStreetMap](https://www.openstreetmap.org/copyright) extract, use [uv](https://docs.astral.sh/uv/) and a city extract such as [Shanghai](https://download.geofabrik.de/asia/china/shanghai/). Run `python3 test/osm-places.py` separately to verify the importer on a synthetic city. The first invocation installs the script's pinned Python dependencies. Processing is local.

```sh
uv run scripts/osm-places.py shanghai-latest.osm.pbf shanghai.places.json --city 上海 --region mainland
```

Choose `--region other` outside mainland China. Use `--bounds WEST SOUTH EAST NORTH` to restrict a regional file to one city. Use a small extract because the importer keeps a node index in memory. It covers selected named nodes, buildings, bridge segments and road junctions with a shared node. It skips complex relations and does not locate entrances. The output is a local index of OSM data under ODbL 1.0. Retain attribution and follow [OSM licensing and attribution requirements](https://www.openstreetmap.org/copyright) when publishing.

### Public landmark lookup

A conflicting street number rules out a local match, including aliases. Both lookup paths reject partial names that drop a parenthesized site qualifier. A missing coordinate leaves the written directions intact.

Without any place file, `src/wikidata.ts` accepts only a city and a public landmark attested together in a public page already read by the Run. The draft's optional `reference` supplies the region and a name that also appears in the place's name or directions. This hint is private to planning. No coordinates from the model are accepted. The code submits each distinct public name separately to Wikidata, then fetches claims for the matching item IDs. The lookup has a separate limit of ten names and one batch, with a 15-second deadline. It skips lookups for answers and when no supporting web research is available.

A hit needs an exact name, a single best-rank Earth [coordinate](https://www.wikidata.org/wiki/Property:P625) of sufficient precision and a unique match within roughly 40 km of the city reference. These heuristics can miss suburbs, transliterations and aliases. They do not prove identity. The Suzhou test fixture uses saved [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) and [Wikipedia](https://zh.wikipedia.org/wiki/苏州评弹博物馆) references.

### Coordinate selection

The optional `places[].point` holds the matched `landmark`, `precision: "area"`, `preferredSystem` and `coordinates` keyed by datum. The regional preference is `GCJ02` for `mainland` and `WGS84` for `other`. The reader must always choose a coordinate compatible with the actual basemap. Keep the text and skip the marker if the required key is missing. Retain the selected source's attribution, license and conversion notice.

- For mainland landmarks with only WGS84, [gcoord](https://github.com/hujiulong/gcoord) supplies a local approximate GCJ02 display pair. It inherits the original source credits and includes `derived: { from: "WGS84", method: "gcoord@1.0.8" }`. It has no independent provider verification.
- A supplied pair takes precedence. There is no inverse conversion, cross-record merge or coordinate averaging. Bounds and coarse checks reject impossible values, identical pairs, pairs at least 1.5 km apart and mainland pairs over 250 m from the expected conversion. These thresholds screen errors and do not guarantee accuracy.
- The Loom produces a local data package. Map rendering and provider authorization remain separate concerns.

### Facts, time and checks

Each activity has a stable name, short summary, rationale, instructions and practical notes. Reusable facts cite a source and may specify one regular opening interval in a `standing` fact's `hours`. Activities sharing a place can have different rules. Source excerpts stay local.

Only an arrangement can have a dated `announcement`. Its `first` and `last` are inclusive, with the same date for a single day. The notice carries a source, details such as program and price, and a caveat. Each detail needs its own excerpt from that source. An optional `session` must match a complete time range in the dated excerpt. Local `suggested` times may include early arrival. A `booking` records a user or simulated basis and an optional entry window. A retained entry window without a booking uses `fixedWindow`. A single retained entry uses `arrangements[].entryTime` with or without a booking and excludes both kinds of window. The reader displays the time separately from `idea`. An activity’s standing `facts[].lastAdmission` is an exclusive arrival cutoff, distinct from closing time. Verified hours and cutoffs extracted from the cited excerpt survive even if omitted by the writer. The excerpt stays private.

### Validation boundaries

- `src/commitments.ts` compares the selected object, speaker, date, time and reservation status with the surrounding user statement and later corrections. It also checks for omitted explicit commitments. A single entry time stays a single instant. Checks distinguish numbered days from dates and recognize common Chinese and English clocks, weekdays and month names. Use explicit dates for ambiguous numeric forms. A partial change to one booking preserves the other time constraints. A named work can match a dated announcement when the claim and supporting excerpt both name it. Keep the reusable title general.
- `src/route.ts` checks the internal route for each ordered group. Each leg has a basis, time range and conditions. Inbound upper bounds reconcile with the visit's transfer allowance. A final leg reaches the return or overnight stop unless the route explicitly ends at the last activity. Unknown legs need a check and a fallback that fits. A published first or last departure needs a cited fact. Apply `notBefore` to the earliest departure and `departBy` to the last. A fixed service uses both. Waiting at a connection changes all later arrivals. Optional visits stay unselected. A reduced plan must retain core experiences and fixed visits.
- `src/schedule.ts` checks entry deadlines separately from closing times. A stated stop time excludes arrivals at or after the cutoff. For ordered groups it simulates the default and each linked substitution against the same neighbors, including transfers, visit duration and total walking. Flexible visits may start later to avoid counting idle time before the first fixed stop. Gaps between fixed stops count toward the time limit. An unordered checklist keeps optional visits independent. Whole-journey limits include the outbound and return legs. On-site limits exclude the initial approach and final exit. For example, 250 minutes on site plus a 60-minute station transfer and 180–240 minutes on the train takes 490–550 minutes. This exceeds a 300-minute whole-journey limit and fits a 300-minute on-site limit. No check predicts travel time or validates arbitrary combinations of reader edits.
- H5 v3 receives the original route advice in group text and sourced transport claims as labeled background facts on nearby activities. The internal route, decision history and evidence excerpts stay private. H5 activity totals exclude transfers. A different selection requires a fresh check of the journey.
- A candidate whose participation depends on an unresolved condition can remain in the pool. Read `arrangements[].pending` for the condition. The Markdown places it ahead of the visit description. The candidate cannot be a default or a linked substitute.
- `src/evidence.ts` checks excerpts, amounts, time ranges and local announcement context. `src/editorial.ts` checks titles in Chinese book-title marks copied from a dated announcement into another activity's advice or claims. Reusing that announcement excerpt as the only standing evidence fails the check. The model supplies text only. The draft parser drops coordinates from model responses. A readable location survives without a map point. These are bounded checks. They cannot establish the meaning of every sentence, infer unstated conditions or guarantee that an extracted commitment is complete.

### Public research

The Workflow supplies the current brief and its priorities. Agents choose the search timing and terms, including follow-ups. A run can make no searches. `researchTrip({queries})` accepts one to eight ordered public queries with a lookup category. It applies the existing privacy checks, URL filtering, source ranking, deduplication and page reading through CodeContext. All exploration iterations together have at most four web requests. All stages share 20, charged before dispatch including failures. A stop or unresolved traveler decision blocks new searches. An external fact left open during preflight can still be investigated within the remaining allowance. A batch with at least five requests left reserves three for targeted follow-up. Original reads from Storage cost no web requests.

For a multi-day guide with confirmed choices and open public checks, `studyRoute` investigates viable transfers and ways to preserve the selected experience before drafting. It uses the existing web allowance. Its findings are hypotheses. The writer must read the originals and support each affected route. Scenario-specific methods belong in the experience skills.

Use `surveyTopics({queries})` to cover several dependencies first. It fetches one usable page per question when available and retains up to 20 unspent leads, interleaved by topic. `openCandidates({picks})` accepts up to four of their opaque IDs. Neither tool accepts a caller-supplied URL. Separating the two signatures also keeps every tool argument required on the wire. A successful fetch gives a page an independent source ID. Only `readEvidence` creates a read receipt. Changing region drops outstanding leads. The index stops offering them when the current region has 12 pages or requests run out.

A blocked page, an empty navigation shell and a failed read all consume requests. The collector prioritizes topics without a usable page before looking for another page on a covered topic. Redirects share the final URL. Finding an experience page again in a rule lookup cannot reclassify it as authority. Discovery ranks titles and short previews by term coverage, including adjacent character pairs in unsegmented Chinese. Extract selection uses short overlapping terms for Chinese queries. Relevance and authority still require checking the original text.

`research-index` in Run Storage tracks source IDs, public URLs, topics, short extracts, provenance, dates, truncation, checks, gaps, diagnostics, remaining budget and per-step reads. The Workflow switches active pages by normalized public region. Rewording an overview leaves them active. Revisiting a region can restore its pages and checks. Budget use and source numbering span the Run. Read receipts are tied to the full step path, loop iteration and execution. A new writer, reviewer, edition or region cannot inherit another step's read. Original bodies remain at `source-{id}`. The index helps choose pages. `readEvidence({ids})` fetches one to twelve active originals and reports missing IDs. Code rejects missing, retired or mismatched sources. Planning and each independent review must separately read all sources they cite or check. Code loads originals privately for excerpt matching and location checks. Its own reads never count for an Agent. The project adds no Kernel lifecycle or host emulation.

For a long citation, an author may select text with `@span(first phrase|||last phrase)` in a source quote. Each end must contain at least six characters and occur exactly once in the same page already read by that author. The ends must be in order with no overlap. Code expands the whole passage including both ends, up to 350 characters. It preserves intervening exceptions, dates and negations. Unread, ambiguous, missing and oversize passages block review. The expanded text still goes through all evidence checks and the reviewer reads the source independently. This syntax applies only to source citations. It cannot expand user answers or rewrite claims.

Local research records distinguish a discovery query, a reference lookup and a search for firsthand experience. These labels describe how a page was found. The Agent still needs to check the publisher, subject, effective dates and exceptions. Experience lookups can support background observations. Official rules and announcements require independent evidence. Live availability remains unknown. Original pages, lookup labels and private statements stay outside the reader package.

The fixture in `test/fixtures/suzhou.ts` contains nine activities and nine arrangements. The afternoon street photographs and early morning empty lanes share a place and have distinct advice. The three pools of 2, 5 and 2 choices support 8,150 ordered selections including empty days when each arrangement is selected at most once. The test enumerates these combinations. The scripted Kernel test also exercises one activity reused across arrangements.

### Historical offline comparison against 340b65e

`test/tools.mjs` replays the same fictional lakeside photography request with eight pages, one cited fact and an unchanged Guide edition. Both versions make eight searches and eight page reads. Each builds a v3 guide with the same selected walk, claim and public source. The test also checks that unused page bodies and search snippets stay out of new model inputs and that the public package excludes private excerpts.

Median of five local runs per cell on Node 26.13.0 with Intloom 0.9.0, alternating which build runs first. Each process runs the short case first. Compare builds within a row pair because the second case benefits from warm-up. Page length below describes the synthetic filler per page.

| Filler | Build | Model requests | Agent tool calls | Estimated input tokens | Estimated output tokens | Local wall time |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 120 characters | 340b65e | 6 | 0 | 19,841 | 682 | 631 ms |
| 120 characters | ebede5c | 12 | 6 | 53,810 | 1,017 | 668 ms |
| 4,800 characters | 340b65e | 6 | 0 | 136,842 | 682 | 348 ms |
| 4,800 characters | ebede5c | 12 | 6 | 63,170 | 1,017 | 397 ms |

The six calls are three research batches, two independent reads of the cited page and one validation report. Repeated instructions, schemas and tool history outweigh the savings on short pages. On long pages, omitting seven unused bodies reduces estimated input by about 54%. The default stays index-only so each role selects its own evidence. The most useful future comparison is whether including a small cited excerpt up front can reduce short-source costs while preserving the context needed to check exceptions.

For reproduction, build both historical revisions with the same archives. From the ebede5c checkout, run the following commands with the baseline build path in `BASE_DIST`.

```sh
mkdir -p .local
TRIP_CAPTURE=.local/before.json node test/tools.mjs "$BASE_DIST" --baseline
TRIP_CAPTURE=.local/after.json node test/tools.mjs ./dist
```

Each capture contains only the two synthetic comparison Runs. For each Run, sum the lengths of `o200k_base.encode(JSON.stringify(round.body))` over `rounds` for requests and the corresponding `round.item` counts for replies, using npm `tiktoken` 1.0.22. This counts serialized payloads including repeated context. Provider accounting, caching and billing may differ. The elapsed time includes the local Kernel and scripted adapters. The fixtures establish contract behavior. They cannot measure a live model's research decisions, open-ended guide quality, live latency, external host compatibility or billed cost.
