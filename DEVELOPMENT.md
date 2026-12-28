# Local verification

Use Node.js 26.4 or later on macOS or Linux with Intloom CLI and SDK 0.9.0. Provide the matching SDK archive to npm directly if the release is unavailable in your registry. The generated declarations also reference Zod.

```sh
npm install
npm test
intloom loom inspect --json
intloom loom build --json
intloom loom info ./dist --json
npm run test:kernel
```

The Kernel test uses a temporary data directory with no inherited provider settings. It starts a loopback server for scripted model replies and stops its isolated Kernel before cleanup. It exercises two identical sample Runs, the file-only question and revision path, a bad recommendation followed by correction, and a prompt-only path with no web provider. To test another installation, pass its package directory to `node test/kernel.mjs`. No live model quality or provider behavior is implied.

## Static guide v1

`src/contract.ts` describes the draft. `assemble` in `src/deliver.ts` projects the shareable fields and exports the resulting `Guide` type. `schemaVersion` describes the format. `version` identifies one exact package by a digest over the data before adding that field. A reader should keep edits scoped to that version and leave the original immutable.

- Resolve `groups[].pool` and `groups[].selected` against `arrangements[].id`. The former contains all available choices. The latter is the original recommendation. Omitted reader edits restore that recommendation. An explicit empty reader selection means no activities. A selection is a distinct subset in one group, ordered unless `mode` is `free`.
- `mode` is `day`, `area` or `free`. Only day groups have dates. Times are local wall times for the visit. `suggested` is a recommendation, `session` has its own announcement and date range, and `booking.basis` distinguishes user statements from the historical simulation. A booking window describes entry. Removing an arrangement changes no reservation.
- Each arrangement identifies a reusable activity. An optional `alternative` points to another arrangement in that group and names both the problem it avoids and remaining constraints. Extra choices need no replacement target. Notes and facts belong to the activity. Facts reference public sources by ID. Availability is always unknown.
- Activities can refer to the same place and still have independent rules. Coordinates are optional. A point with area precision must never be presented as an entrance. Keep list details accessible when a map pin is absent.
- `checkCommitments` checks supplied evidence against user statements. `checkGuide` verifies references, the original recommendation's timing, walking limits, returns, stated risks and source excerpts. It cannot establish the accuracy of travel estimates, independently entail every claim from prose or infer omitted constraints. Search snippets never establish facts. Revised choices reuse the current research and must mark unsupported changes as uncertain.

The fixture in `src/suzhou.ts` contains eight activities and nine arrangements. Its three pools of 2, 5 and 2 choices support 8,150 ordered selections including empty days. The test enumerates them without implementing a reader, sharing service or short-code protocol.
