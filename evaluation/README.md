# Repeating the paired consultations

These scripts are optional. The Loom, package checks and CI never invoke them. The [cases](cases.json) include simulated traveler preferences and fictional places. The [rubric](rubric.json) and [order](orders.json) stay outside the advisor prompts.

Each case starts with the same prompt for a professional travel advisor, the previous Loom and the build under test. Each advisor sees only its own conversation. Another session plays the traveler from the hidden disclosure rules. The conversation can diverge, including the constraints ultimately disclosed. A fourth role grades the three anonymous conversations and delivered Markdown in a fresh session. It gives zero for missing outputs. The same model plays all roles, and format can reveal the author. These are exploratory observations.

## Run locally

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

## What the checks establish

- The two Loom arms execute the actual Intloom Kernel with a local Responses adapter. Its provider name is a placeholder. Each inference uses a fresh read-only Codex session with memory, web search and subagents disabled. The advisor can request the Loom's own tools via the adapter. The Kernel web provider is disabled.
- The audit checks CLI session separation, unplanned tool use, separation of the hidden scenario from the advisor, the judge inputs and the final files. `report.json` distinguishes Kernel success, application status, delivered text, a complete guide and v3 compatibility. When a JSON file exists the report parses it and compares the rendered Markdown with the actual file.
- The judge scores usefulness, honesty, timing, intent and completeness from 0 to 2 per case. Token counts include repeated CLI context. Cached input is a subset of input. Counts for the advisor, traveler and judge stay separate. The harness cannot measure the actual bill, live service accuracy or traveler satisfaction.
