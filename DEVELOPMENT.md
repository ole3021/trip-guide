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

The check runs TypeScript, unit tests, Loom inspection and compilation, a CLI test and the static reader export. It uses temporary Kernel data and a loopback server for scripted model replies. It exercises both entries, a restart while awaiting an answer, revised choices, recovery from invalid drafts and refusing to deliver a fabricated booking. It uses no live model or web credentials.

## Reader handoff

Run `bun run handoff` to write the sample `guide.md`, `guide.json` and JSON Schema `guide.schema.json` into `.local/handoff/`. The public [sample](examples/suzhou.md) is a checked copy of the Markdown. The export validates the reader data against the strict schema in `src/contract.ts`. Types are inferred from the same schema. The validation in `src/validate.ts` also checks relationships between IDs, which the structural schema alone cannot express.

## Static guide v1

`src/contract.ts` defines the draft and the public data. `assemble` in `src/deliver.ts` projects the shareable fields for the public `Guide` type. `schemaVersion` describes the format. `version` identifies one exact package by a digest over the data before adding that field. A reader should keep edits scoped to that version and leave the original immutable.

- Resolve `groups[].pool` and `groups[].selected` against `arrangements[].id`. The former contains all available choices. The latter is the original recommendation. Omitted reader edits restore that recommendation. An explicit empty reader selection means no activities. A selection is a distinct subset in one group, stored in display order even for an unordered checklist.
- `mode` is `day`, `area` or `free`. Only day groups have dates. A group with `unordered: true` displays picks without implying a schedule. Times are local wall times for the visit. `suggested` is a recommendation, `session` has its own announcement and date range, and `booking.basis` distinguishes user statements from the historical simulation. A booking window describes entry. A retained time constraint without a booking is carried as `fixedWindow`. Walking estimates include time on site. Removing an arrangement changes no reservation.
- Each arrangement identifies a reusable activity. An optional `alternative` points to another arrangement in that group and names both the problem it avoids and remaining constraints. Extra choices need no replacement target. Notes and facts belong to the activity. Facts reference public sources by ID. Availability is always unknown.
- Activities can refer to the same place and still have independent rules. Coordinates are optional and include the coordinate system. A point with area precision must never be presented as an entrance. Keep list details accessible when a map pin is absent.
- `checkCommitments` checks supplied evidence against user statements. `checkGuide` verifies references, the original recommendation's timing, walking limits, returns, stated risks and source excerpts. It cannot establish the accuracy of travel estimates, independently entail every claim from prose or infer omitted constraints. Search snippets never establish facts. After discovering local opportunities, the Loom follows up on the chosen activities and alternatives, including revisions. Unsupported details remain uncertain. Search and reading use a bounded set of public pages. A checked excerpt establishes provenance, not live availability.

The fixture in `src/suzhou.ts` contains eight activities and nine arrangements. Its three pools of 2, 5 and 2 choices support 8,150 ordered selections including empty days. The test enumerates them without implementing a reader, sharing service or short-code protocol.
