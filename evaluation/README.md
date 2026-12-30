# Repeating the paired consultations

These scripts are optional. The Loom, package checks and CI never invoke them. The [cases](cases.json) include simulated traveler preferences and fictional places. The [rubric](rubric.json) and [order](orders.json) stay outside the advisor prompts.

Each case starts with the same prompt for a professional travel advisor, the previous Loom and the build under test. Each advisor sees only its own conversation. Another session plays the traveler from the hidden disclosure rules. The conversation can diverge, including the constraints ultimately disclosed. A fourth role grades the three anonymous conversations and delivered Markdown in a fresh session. It gives zero for missing outputs. The same model plays all roles, and format can reveal the author. These are exploratory observations.

## Fresh online comparison

[Follow-up on delivery after #10](DELIVERY.md) records fresh consultations, failures and elapsed times, with separate checks of the proposed journey.

See [the follow-up from main after #8](FIELD.md) for eight new rounds, including two failed web trials and a desk review of route feasibility. The [earlier online results](LIVE.md) document the original baseline and the preceding changes. Each run must start in a new directory. Copy only scripts, test inputs and built packages. Do not copy consultation directories, web responses or scores. The live runner rejects `TRIP_REPLAY_DISCOVERY`. The pinned pre-PR build differs from the offline comparison below.

Use Node with TypeScript stripping, the pinned local dependencies and a signed-in Codex CLI. The program invokes real models. Each consultation allows up to 48 advisor calls, six simulated replies and 20 web searches plus reads **combined**. Judges and travelers cannot access the relay. Costs, throttling and elapsed time depend on the configured services. Use only synthetic travelers without personal information. Keep the resulting private directory out of source control.

From the repository root in a new shell, prepare the two builds and an empty queue.

```sh
set -eu
umask 077
unset TRIP_REPLAY_DISCOVERY
mkdir -p .local
run_dir=$(mktemp -d .local/live-XXXXXX)
cp evaluation/{cases.json,orders.json,rubric.json,pairs.mjs,web.mjs,audit-run.mjs} "$run_dir/"
mkdir "$run_dir/previous-src" "$run_dir/queue"
git archive fea06ad1d47541d69a85b68dfc98840436200b3e | tar -xf - -C "$run_dir/previous-src"
node_modules/.bin/intloom loom build "$run_dir/previous-src"
cp -R "$run_dir/previous-src/dist" "$run_dir/fea06ad"
bun run build
cp -R dist "$run_dir/candidate-dist"
export TRIP_WEB_QUEUE="$PWD/$run_dir/queue"
echo "$TRIP_WEB_QUEUE"
```

Start **one** web relay in a separate shell. Keep web credentials in that process only. The published observations used a host with live search and page opening. If using a different provider, identify it in any new report. A portable relay is provided for a trusted module that default-exports an Intloom WebProvider. For example, with an adjacent Intloom source checkout and a Tavily key set only in the worker shell, create the module under `.local`. Substitute the queue path printed above.

```sh
cat > .local/provider.mjs <<'JS'
import { tavilyProvider } from "../../intloom/packages/kernel/src/tools/tavily.ts";
if (!process.env.TAVILY_API_KEY) throw Error("Missing worker credential");
export default tavilyProvider(process.env.TAVILY_API_KEY);
JS
node evaluation/web-worker.mjs /absolute/path/to/queue .local/provider.mjs
```

The protocol also supports a host-managed relay. Each fresh UUID has a JSON `.req` carrying `{id, started, type, input}`. Dispatch only the supplied public search or page read. Atomically publish the WebProvider result in `.reply`, then rename the request to `.done`. An unsuccessful read must remain a failure. Do not supply an answer, curated results or a previous consultation. The adapter limits reads to links discovered within this consultation. It times out after 58 seconds. Keep all queue files for the audit.

Run from the original shell, then stop the worker after the final requests finish.

```sh
node "$run_dir/pairs.mjs" live "$run_dir/candidate-dist"
node "$run_dir/pairs.mjs" judge
node "$run_dir/pairs.mjs" report "$run_dir/candidate-dist"
node "$run_dir/audit-run.mjs" --live --queue "$TRIP_WEB_QUEUE"
```

The CLI's built-in search stays disabled. The advisor requests searches and reads through the application, and both Loom arms use the actual Kernel with that provider. `web.json` counts outgoing provider requests, including failures. The audit also counts distinct successful pages seen in model inputs. The optional public Wikidata location lookup is a separate GET outside this accounting. The audit checks the logs and queue correspondence. It cannot certify provider freshness or whether a cited sentence is true.

## Historical offline comparison

This requires a signed-in Codex CLI supporting the flags and model in [pairs.mjs](pairs.mjs), the repository dependencies and a checkout containing the baseline commit. The runs consume model usage. A full run allows up to 28 advisor calls per Loom consultation, seven per general consultation, six user replies per consultation and one judge per case. No model calls are needed for the regular unit and scripted Kernel tests.

From the repository root, make an isolated copy. Keep all generated data under the ignored directory. The raw event logs and Kernel state may include local paths, session information and the test traveler messages.

```sh
set -eu
mkdir -p .local
run_dir=$(mktemp -d .local/paired-XXXXXX)
cp evaluation/*.json evaluation/*.mjs "$run_dir/"
mkdir "$run_dir/previous-src"
git archive 5ce1b222e5efb9e09e9c2daf01e7844b588ad460 | tar -xf - -C "$run_dir/previous-src"
node_modules/.bin/intloom loom build "$run_dir/previous-src"
cp -R "$run_dir/previous-src/dist" "$run_dir/5ce1b22"
bun run build
cp -R dist "$run_dir/candidate-dist"
node "$run_dir/pairs.mjs" first
node "$run_dir/pairs.mjs" candidate "$run_dir/candidate-dist"
node "$run_dir/pairs.mjs" judge
node "$run_dir/pairs.mjs" report "$run_dir/candidate-dist"
node "$run_dir/audit-run.mjs"
```

Each invocation writes a fresh consultation directory and refuses to overwrite prior answers. For a later iteration, copy the frozen settings, previous build, `agent-*` and `previous-*` consultation directories into a new directory under `.local`. Keep their original work directories available for the file audit. Run the candidate, judge, report and audit commands there. Preserve the first results.

To isolate a change after discovery, prepare a new iteration as above and set `TRIP_REPLAY_DISCOVERY` to the previous run directory for the candidate command. The adapter reuses the recorded discovery calls only while the full requests and questions match, ignoring time of day within the same UTC date. It stops on divergence. The planner, reviewer, editor and judge receive fresh calls. The report counts all calls for the reconstructed path, including reused calls marked `replayed` in `calls.json`. Elapsed time covers only this run. Report the incremental cost separately.

## What the offline checks establish

- The two Loom arms execute the actual Intloom Kernel with a local Responses adapter. Its provider name is a placeholder. Each inference uses a fresh read-only Codex session with memory, web search and subagents disabled. The advisor can request the Loom's own tools via the adapter. The Kernel web provider is disabled.
- The audit checks CLI session separation, unplanned tool use, separation of the hidden scenario from the advisor, the judge inputs and the final files. `report.json` distinguishes Kernel success, application status, delivered text, a complete guide and v3 compatibility. When a JSON file exists the report parses it and compares the rendered Markdown with the actual file.
- The judge scores usefulness, honesty, timing, intent and completeness from 0 to 2 per case. Token counts include repeated CLI context. Cached input is a subset of input. Counts for the advisor, traveler and judge stay separate. The harness cannot measure the actual bill, live service accuracy or traveler satisfaction.

## Independent clock check

Run `node evaluation/check-clock.ts` from the project root. The fixed seed generates 10,000 small transfer chains. A separate minute-by-minute simulation enumerates combinations of durations and opening windows. It compares the earliest and latest wait, elapsed intervals, actionable departure deadlines and the first departure that fits the available time. The deadlines and openings here are small integers. For unbounded steps the simulation tests the floor and a duration longer than any generated deadline. This is a regression check on generated inputs, without network access, model calls or travel data.

## Isolating a failure

Start with the behavior of one completed consultation. The following command reads local Intloom records and verifies that any claimed delivery matches the files on disk.

```sh
node evaluation/stages.mjs "$run_dir/candidate-0" "$run_dir/previous-0"
```

Pass Loom consultation directories from the live runner in the desired order. The output is one JSON row per argument. It omits answers, page text, paths and run IDs. Check `firstRejected` for the first returned step, `finalBlock` for the step that stopped the run, and `files` for the actual delivery. A later correction may resolve a rejection. A completed investigation may still have unresolved travel conditions. The optional timing stage has separate entries for selection, scheduling, projection and assembly. A workflow with no such steps is marked separately from one that skipped them. This diagnostic reads the local Intloom 0.9.0 execution format. Retain the run directory, its database and its working files together. Incomplete or unrecognized records are inconclusive.

Run the deterministic tests for the affected areas first. A full run of the stage script checks that every unit test file belongs to exactly one group, continues after a failing group and exits unsuccessfully if any group fails.

```sh
node scripts/test-stages.mjs --list
node scripts/test-stages.mjs route writing
node scripts/test-stages.mjs
bun run check
```

The unit groups exercise the brief, research, routing, writing, review and delivery. The last command also builds the Loom, runs the default CLI, exercises the tools with a local Kernel and checks the reader handoff. A fresh online comparison still requires separate consultations as described above. Neither script can award a traveler score or approve a draft.
