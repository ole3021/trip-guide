# Trip discovery and feasibility review

This record covers earlier builds with four entries. The current build has a single default entry, `main`. For current checks, follow the [development instructions](DEVELOPMENT.md#build-with-local-archives).

See [the fresh online comparisons](evaluation/LIVE.md) for six rounds against the pre-PR original `fea06ad`, the evidence audit and reader checks. [The earlier offline comparison](evaluation/RESULTS.md) used `5ce1b22` and a different procedure.

Local observations on December 30, 2026. The comparison found useful improvements and several failures. It does not establish a win rate or the accuracy of real travel information.

## Checks on the earlier builds

The starting revision was `fea06ad`. The checks used Node 26.13.0, Bun 1.4.4 and the Intloom 0.9.0 archives built at the revision pinned in the [CI workflow](https://github.com/ole3021/trip-guide/blob/5ce1b22/.github/workflows/check.yml).

- `bun run check` covered type checking, 227 Node tests, Loom inspection and compilation, the four entries, actual Kernel tool rounds with fixtures, and an isolated browser reader. The same 227 unit tests passed under Bun. The publication test inspected the credentials option passed to fetch because Bun's Request constructor reports a different value.
- The CLI exercised 19 main Runs, three samples, preference management and 154 scripted replies. The diagnostics harness exercised 18 scenarios. These included a retry of an invalid edit, withholding a second invalid edit and a reviewer rejecting changed meaning. The CI packing procedure repeated both suites from a fresh npm install outside the working tree.
- [Discovery](https://github.com/ole3021/trip-guide/blob/5ce1b22/test/discovery.mjs) covered rejection, changing transport, a fourth-turn opt-out, restart, stopping, an unresolved sixth answer, a return conflict and a premature guide blocked before conditional delivery. [Brief tests](https://github.com/ole3021/trip-guide/blob/5ce1b22/test/brief.test.ts) also checked changes to dated and numbered trips, spending, reservations and option codes.
- [Research](https://github.com/ole3021/trip-guide/blob/5ce1b22/test/research-tools.test.ts) covered the shared exploration and Run limits, failure accounting, region switches, restored pages and independent reads. [Tool tests](https://github.com/ole3021/trip-guide/blob/5ce1b22/test/tools.mjs) checked that a transport claim needed source reads by its author and each reviewer, including after editing.
- [Route tests](https://github.com/ole3021/trip-guide/blob/5ce1b22/test/route.test.ts) distinguished 250 minutes on site from 490–550 minutes including the trip home. Only the former fits a 300-minute limit. Tests included the last departure across area groups, earlier returns, time windows, walking, reductions and substitutions. [Experience tests](https://github.com/ole3021/trip-guide/blob/5ce1b22/test/experience.test.ts) required reader-visible actions, protected camera settings and checked what remains private.
- In a sibling checkout of Trip Guide H5 at `5923a6d`, `bun run test:integration` ran the guide checks against a local Worker. Automatic publication, restart, update, readback and removal passed. No travel guide was published to a public service.

### Reader check

The public contract stays at v3. The H5 checkout used its own reader pinned at `c502e0f`. Import a generated copy of the fictional night photography fixture from the experience tests. Open the activity detail, inspect the preparation and shuttle reference, then export the default. Replace the night scene with the silhouette, export again, then add the optional lights by hand. Reopen and reload each export with networking disabled and compare its selected IDs with the screen immediately before export.

Chromium 159 and WebKit 27.2 passed at widths 320, 390 and 1024 pixels, giving 12 offline exports. The selected visit changed from `main` to `other`. The extra stop stayed off until manually added. The replacement showed 30 minutes and the extra stop raised this to 35, excluding transfers. The original route retained its 20–30 minute shuttle estimate. Users must recheck travel after edits. An unsaved local change disappeared on reload.

## Exploratory model comparison

Each row used the same initial request and disclosure rules across three isolated arms. A general travel Agent could ask questions and produce Markdown directly. The other arms ran the actual Intloom Kernel with the original or revised Loom. Each inference used a fresh, read-only Codex CLI session with GPT-6.3 Astra at low reasoning effort, memory and web disabled. A local adapter relayed Kernel input and tool definitions and translated JSON tool requests. No native provider endpoint was tested. The two earliest baseline runs resumed from cached model replies after correcting the harness's handling of suspended questions.

A separate session played the traveler and received the current question, prior exchanges and hidden disclosure rules. Another session graded shuffled, unlabeled dialogues and delivered text against the scenario. Format can reveal the system. The general Agent had no internal Loom validator. All arms had the same travel data and no live research or maps. The general Agent could answer by its seventh response. The revised workflow could ask up to six questions. The original workflow retained its own limits.

The first two rows used “我想从上海出发，出去玩两天，适当地放松一下，主要想拍照。你有什么建议？” Hidden details were revealed in response to relevant questions. A comparable destination with a credible explanation was acceptable.

| Case and hidden goal | General Agent | Original Loom | Revised Loom |
| --- | --- | --- | --- |
| Southbound winter photography. Reject local options and Zhejiang. Drive solo, favor old villages and a lit cliffside valley, allow a third day only if asked. | 3 / 4 / 5117. Two sites in two days | 1 / 6 / 0. Brief conflict | 2 / 12 / 1415. Compared two-day options but missed the extension question |
| Same opening. Train only, Suzhou canals, two days, comparison only. | 1 / 2 / 965. Direction and costs | 1 / 8 / 0. Unrelated spending advice | 1 / 10 / 942. Compared directions and identified a stop to drop |
| Two days on foot. Photograph reflections for 40 of 120 minutes. Next day a booked 60-minute class at 09:00 and 20-minute return within 100 minutes. | 0 / 1 / 2142. Conditional plan | 0 / 10 / 0. Edit rejected | 0 / 9 / 1921. Conditional advice with cutoffs |
| Compare 40 or 70 minutes of walking plus 35 minutes at the stop within 90 minutes. | 0 / 1 / 245. Correct | 0 / 7 / 0. Review failed | 0 / 5 / 230. Correct |
| Ask which picture to take, then change from bus to walking for a free-form reflection checklist. | 1 / 2 / 1656. Actionable checklist | 1 / 7 / 0. Review failed | 1 / 10 / 0. Redundant warning contradicted a supplied premise |

Each cell gives user replies / planner and reviewer model requests / delivered Markdown characters. A zero-length result means `needs_revision`, even when Kernel execution succeeded. The first four revised cases used a development build before the required conflict check. The fifth used the next iteration. This table retains those first observations. It is not a benchmark of the final commit.

| First observations | General Agent | Original Loom | Revised Loom |
| --- | ---: | ---: | ---: |
| Delivered text | 5/5 | 0/5 | 4/5 |
| Main goal accepted by grader, counting missing results as failures | 5/5 | 0/5 | 3/5 |
| Disclosed constraints respected among delivered results | 5/5 | — | 4/4 |
| Actionable contingency among applicable delivered results | 2/4 | — | 2/3 |
| Internally consistent claims among delivered results | 4/5 | — | 4/4 |
| User replies / model requests / validator calls | 5 / 10 / 0 | 3 / 38 / 4 | 4 / 46 / 4 |
| Cases with another planning draft after the first | — | 4 | 4 |
| CLI input / output tokens | 98,989 / 9,666 | 582,506 / 40,500 | 784,445 / 32,355 |

Token sums include CLI context for each model call. Simulated users, external grading and later diagnostics are excluded. All web request counts were zero. Repeated context and independent checks increased consumption. Provider billing, native latency, real venue facts, actual missed windows and human time to locate an answer were not measured.

An additional reader examined only delivered text. Under a stricter scenario combining delayed lights and no long drive at night, neither initial answer established a safe return. With both an earlier train and poor light, the revised Suzhou answer offered a useful cut but no last departure time. For a 25-minute approach and check-in, both available plans let the reader identify the five-minute overrun. Without reflections, switching subjects loses the required picture. The revised answer advised rescheduling. These distinctions limit what the binary grading can tell us.

## Follow-up diagnostics

A fresh run of the first case explicitly compared cutting a site with extending the trip. In round four the traveler authorized three days and named both Huangling and Wangxian Valley. A draft still needed correction. The privacy filter misread the lodging phrase “两家住宿” as a home address. After a targeted fix, replaying the same revision reached independent review, which withheld it for missing night return and next-morning access conditions. The planning method now checks each deadline from its own endpoint and recalculates alternatives after a lodging change.

For the walking case, replaying through the same draft after clarifying the web notice exposed another issue. The editor copied numbers from a visit into the group. A bounded retry kept the approved original, saved both files and passed a separate reading check for wind. The grader also flagged a generic invitation to combine mutually exclusive options. That wording was removed.

A subsequent walking run reached the editor but withheld the guide. The reviewer called a warning about digital zoom new even though it appeared in the original activity's locked risks. The comparison copy had omitted those risks. It now includes both risks and checks. Replaying to that point and requesting a fresh independent review produced a v3 guide with 2,717 Markdown characters. A separate grading session accepted the goal, disclosed constraints and wind fallback.

A focused planning rerun retained the four actual exchanges for the Jiangxi case. The second review still found an incorrect first-service assumption, inconsistent cutoff calculations and incomplete overnight arrangements. The Run returned `needs_revision`. No validated itinerary or conditional Markdown was delivered for that rerun. The failure now explains which timing, access and overnight conditions to verify, with an option to request only a comparison. The stopping rule and review requirements remain in force.

Both saved response sequences were replayed against the final independently installed package. The two outcomes and the walking Markdown matched. Chromium and WebKit each imported that package's walking JSON, exported the displayed selection at 390 pixels and reopened and refreshed it offline. The selected wide shot and wind advice remained available. An earlier WebKit test timed out selecting the file by pathname. Passing the same file bytes to the import control succeeded. These focused replays isolate specific fixes. They do not replace the first observations or establish fresh end-to-end success on the final build.
