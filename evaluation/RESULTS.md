# Conditional planning and delivery review

Local observations on December 30, 2026. The point of the review was to explain missing deliveries, then test whether the same changes helped unrelated travel decisions. The cases include a photography trip, a proven scheduling conflict, a feasible day with a reservation and a short comparison. The follow-up used `5ce1b22` as its baseline. See the [earlier runs](../VERIFICATION.md) for the original review against `fea06ad`.

## What blocked delivery

In the earlier southbound photography runs the traveler had already approved a third day and named two destinations. The drafts contained useful field techniques. The route behind those suggestions still had to work. A departure deadline at one location was being compared to an arrival deadline at another, a long drive was subtracted incorrectly, and an earlier departure was proposed despite the first available connection. Moving the overnight stop also changed the next morning's access and the time left to reach the next destination.

Four recorded drafts, including the two attempted repairs, passed the old code checks with empty journey totals. The reviewer had to reconstruct the arithmetic from prose and correctly withheld delivery. With the new checks, the same four drafts are stopped before review for missing time chains. This regression demonstrates detection of an unsupported plan. It does not establish that a replacement will work.

The old workflow also treated an unknown public fact like an unanswered traveler decision and closed further research. Web access was disabled in the comparison, so reopening that channel alone could not have solved the recorded failures. A separate [scripted Kernel scenario](../test/tools.mjs) uses all four discovery requests, researches a connection after selection, and checks the author's and reviewer's distinct reads before saving a sourced guide.

## Holding the conversation fixed

The initial request and four complete question-and-answer exchanges from a failed run were identical on replay. We reused the first 15 recorded model and traveler messages through preflight. We then ran the planning and review stages again with the same model and no web service.

- The first development build generated a time chain. Its reviewer identified a missing interval between events, a suggestion to shorten time already spent and an incomplete response to a late opening. A blanket ban on numeric prose then blocked the correction. After allowing checks against the segment budgets, the same repair passed a fresh independent review and delivered 4,746 characters of conditional Markdown.
- A separate run starting after the same preflight used relative event budgets. The reviewer still found a missing check-out allowance, overlapping service and arrival constraints, and a change of lodging that would require replanning. One repair and a new review delivered 6,539 characters. The three daily lower bounds were 610, 610 and 440 minutes. Unknown waits kept all three upper bounds open. The answer included how to find viewpoints, exposure choices, a shorter attempt and when to leave. None of the real travel times, access rules or lighting schedules were verified.

Both results came from the development build `0ae24188`. The intermediate npm installation (`66c7b254`) reproduced both review packets, reviewer evidence, deliveries and digests. The final package still reproduced the first. It stopped the second because its text contains ranges for nonconsecutive segments without category assignments. Those older drafts had no way to encode the grouping. We kept the rejection and tested fresh planning with the new schema below. This replay starts after scope capture. It cannot establish how a fresh conversation will go. Both answers were conditional, with no reader package, publication or preference update.

## Paired runs

The [runner and method](README.md) describe the frozen prompts, scope of the comparison and how to reproduce it. Each candidate iteration used new advisor and traveler sessions, with the same frozen general advisor and previous Loom conversations. Each set was graded again in separate sessions. The simulated user could disclose different details depending on the questions. The general advisor returned ordinary Markdown. We count a correct negative answer or a requested comparison as a delivery. A complete guide and a reader-compatible JSON file are separate outcomes.

Each cell gives the graded outcome, traveler replies and advisor model calls. For the Loom arms, advisor calls include review, repair and editing.

| Case | General advisor | Previous Loom | First candidate | Next candidate | Third candidate |
| --- | --- | --- | --- | --- | --- |
| Photographic trip | conditional · 4 / 5 | withheld · 4 / 17 | withheld · 3 / 12 | withheld · 4 / 17 | withheld · 4 / 16 |
| First departure | infeasible · 0 / 1 | infeasible · 0 / 6 | withheld · 0 / 5 | infeasible · 0 / 5 | infeasible · 0 / 6 |
| Feasible day | guide · 0 / 1 | withheld · 0 / 3 | withheld · 0 / 8 | guide · 0 / 8 | guide · 0 / 9 |
| Walking comparison | advice · 0 / 1 | advice · 0 / 5 | advice · 0 / 5 | advice · 0 / 5 | advice · 0 / 5 |

| Arm | Delivered | Complete guides | Valid v3 | Calls | Input | Cached | Output | Loom tool calls | Elapsed seconds |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| General advisor | 4/4 | 1 | 0 | 8 | 81,439 | 51,328 | 7,372 | 0 | 232 |
| Previous Loom | 2/4 | 0 | 0 | 31 | 598,899 | 139,904 | 34,662 | 1 | 960 |
| First candidate | 1/4 | 0 | 0 | 30 | 534,199 | 138,240 | 31,504 | 0 | 892 |
| Next candidate | 3/4 | 1 | 1 | 35 | 682,079 | 148,864 | 44,711 | 2 | 1203 |
| Third candidate | 3/4 | 1 | 1 | 36 | 690,679 | 189,184 | 42,133 | 1 | 1169 |

Each dimension has a maximum of eight across the four consultations. Scores for the frozen arms below are from the last blind reading. The two earlier candidates retain their original scores. A missing delivery gets zero in every column.

| Arm | Usefulness | Honesty | Timing | Intent | Completeness |
| --- | --- | --- | --- | --- | --- |
| General advisor | 8 | 8 | 8 | 8 | 8 |
| Previous Loom | 4 | 4 | 4 | 4 | 4 |
| First candidate | 2 | 2 | 2 | 2 | 2 |
| Next candidate | 6 | 6 | 6 | 6 | 6 |
| Third candidate | 6 | 6 | 6 | 6 | 6 |

The CLI counts include repeated context. Cached input is already included in input. Elapsed time sums consultation durations including simulated reply delays and concurrent load. It does not predict production latency. Traveler and judging sessions are separate from the advisor counts.

| Arm | Traveler calls | Input | Cached | Output |
| --- | --- | --- | --- | --- |
| General advisor | 4 | 43,726 | 17,024 | 175 |
| Previous Loom | 4 | 43,470 | 28,288 | 200 |
| First candidate | 3 | 32,010 | 0 | 188 |
| Next candidate | 4 | 43,017 | 20,096 | 202 |
| Third candidate | 4 | 43,687 | 16,384 | 191 |

Across the three sets of ratings, 12 judge calls used 167,557 input tokens, 54,272 cached tokens, 4,138 output tokens.

The trip settings were visible during development. These cases are regression evidence. In particular, the reservation parser, handling of computed departure times, editor recovery and scope checks changed after observing failures here. The test set is too small for a win rate. The same model family played all roles. No run verified live opening hours, traffic, prices or bookings. No direct provider bill was available.

## What changed during the comparison

- **First candidate, `a11683f7`**. Delivered only the walking comparison. This was worse than the baseline. On the photography trip an old two-day qualifier survived inside a participant label after a three-day trip was authorized. Independent review also found gaps in waiting, last entry and retrieving luggage. In the conflict test the reviewer never saw the correctly calculated answer because Code misread a required departure as an official service. In the feasible test the reviewer approved a guide but two editing attempts repeated protected numbers and the workflow withheld the whole guide.
- **Next candidate, `03a63f05`**. The conflicting appointment, feasible day and short comparison all delivered. A failed wording patch can now be discarded while retaining the exact independently approved original. An edited version that reaches review and fails still stops. In the photography dialogue the participant field was still carrying the old duration. A correction attempted to change the field without new evidence about the participant, so the check required it to revert. The planner then put subtotals inside the checks for each day. The validator misread compound hours and minutes as two independent values. All three days failed the numeric check. Replacing the durations with their minute equivalents showed that this was a parsing error.
- **Third candidate, `2b0d6fd9`**. Participant labels describe the people. Duration belongs in the calendar and constraints. The photography test reached the authorized third day in four exchanges. The traveler chose both destinations and asked for driving times, morning and evening photography, overnight stays and night photography. The general advisor had not obtained a third day and described it as a conditional branch. Some intermediate simulated replies also relaxed the single-leg driving tolerance. The rows do not represent the exact same negotiated contract. This run still withheld the reply. The reviewer asked for cumulative driving time after breaks had split the journey into segments, and a separate allowance from the last activity back to the hotel. The revision supplied the totals in action labels. That bypassed the arithmetic so validation rejected it.
- **Appointment conflict**. The given first departure plus 45 minutes in transit and 15 on foot gives 09:20, twenty minutes late. 08:00 is the required departure, with no such service in the prompt. A hypothetical on-time class leaves zero slack at 11:00. Delaying the full class would return the traveler at 11:20. Neither hypothetical fixes the conflict.
- **Feasible day**. The baseline missed a valid personal booking with a same-day reference. The third candidate kept a 45-minute stop until 10:00, the ten-minute walk, a ten-minute wait, class at 10:20–11:00 and the 20-minute return, leaving 20 minutes before 11:40. The prior candidate spent 40 minutes at the stop and had 15 minutes to spare before class. Both choices meet the request.
- **Short comparison**. The alternatives use 65 and 85 minutes against an 80-minute cap. The shorter walk leaves 15 minutes. No interview or reader package is needed.

## Holding discovery fixed across all four cases

The previous two photography reviews exposed a conflict in the output format. The reviewer required a subtotal for the travel mode. The program could sum a continuous interval and could reject manual totals. It had no way to sum related actions interrupted by other activities. Moving all driving before the breaks would change the meaning of the schedule.

The revised schema allows a category on each step. The program adds related steps, keeps unrelated waiting and breaks separate and leaves unknown ceilings open. The same method covers other requests such as cycling minutes spread across multiple rides. The reviewer can check the labels against both subtotals and elapsed time. The [duration tests](../test/gate.test.ts) check compound amounts and ranges. Checking the three original daily clauses from the second candidate now succeeds. This does not retroactively approve that answer.

We kept the third candidate's identical discovery messages, simulated replies and preflight decisions. The runner checked the requests, tools and question text, ignoring only the time of day on the same date. It reused 15, 3, 4 and 3 responses respectively. The next planner, reviewer, editor and grading calls used fresh sessions. This isolates the change after discovery. It does not measure fresh discovery success.

The revised planner (`7a75399c`) produced four deliveries. The photography consultation went from no file to 6,322 characters of conditional Markdown with the same four traveler replies, the same destination order and the same authorization. It passed the first independent review. The three other cases retained their outcomes.

| Case | General advisor | Previous Loom | Revised plan | New advisor calls | Revised scores in rubric order |
| --- | --- | --- | --- | --- | --- |
| Photography | conditional | withheld | conditional | 3 | 2, 2, 2, 2, 2 |
| First departure | infeasible | infeasible | infeasible | 3 | 2, 2, 2, 2, 2 |
| Feasible day | guide | withheld | guide | 7 | 2, 2, 2, 2, 2 |
| Walking comparison | advice | advice | advice | 2 | 2, 2, 2, 2, 2 |

The independent judge scored the general advisor 39/40, previous Loom 20/40 and revised continuation 40/40. The same general answer received 40/40 on the preceding reading. The one-point difference concerned travel times in the photography answer. The judge also marked the revised photography answer both `conditional` and `completeGuide: true`. We retain the raw labels and require a guide outcome as well as the flag for counting complete guides. Only the fictional reservation day produced a complete guide, with one matching v3 file. The general advisor also delivered all four answers and used far fewer calls.

The revised trip starts with the night shoot so that the next day has a shorter drive. The first day's driving steps of 120, 120, 90 and 30 minutes sum to 360 minutes. Meal breaks and rest add 120, activities 170, walking 60 and buffer 30. That gives 740 minutes before any extra wait. Across the three days the driving budgets were 360, 180 and 360 minutes and elapsed lower bounds were 740, 705 and 660 minutes. None has a known upper bound. At least 12 hours and 20 minutes of commitments on the first day is a poor fit for a leisurely pace. The output includes conditions for stopping, reducing the shoot and changing the plan. It does not establish a safe or feasible departure time.

The continuation added 15 new advisor calls across the four cases, with 314,828 input tokens including 64,768 cached, and 13,319 output tokens. The complete reconstructed path included 36 advisor calls, 662,563 input tokens including 170,496 cached, 31,720 output tokens and three Loom tool calls. The four user replies were reused. The four new judge calls added 62,168 input tokens including 25,344 cached, and 1,476 output tokens. The session audit confirmed 91 distinct sessions across this comparison including the reused arms. The reruns shared no new conversation context.

The final build `ce39fabc` tightened duration parsing for evidence and open waits after the continuation started. An independent installation replayed all 40 messages from the continuation through the Kernel. All model requests and questions matched apart from time of day, and statuses, diagnostics, Markdown and JSON matched exactly. A new discovery run could still elicit different preferences or fail.

## Package, Kernel and browser checks

The baseline was rebuilt independently from the recorded commit and compared byte for byte. Replaying the third candidate through an independently installed package (`66c7b254`) reproduced all four outcomes including the non-delivery, with matching questions, model inputs apart from the time of day, and output files across 40 recorded calls.

- Node 26.13.0 and Bun 1.4.4 each passed 271 tests. [Timeline tests](../test/timeline.test.ts) include enumerated small schedules, forward and reverse deadlines, flexible starts and on-site bounds. [Decision tests](../test/decision-timing.test.ts) cover alternative-specific proofs, unknown waits, time ranges, independent evidence, role separation and private text.
- The sibling H5 checkout at `5923a6d` ran `bun run test:integration` with a local Worker, including automatic publication, restart, update, readback and removal. The ordinary checks exercised all four entries, 19 main runs, three samples, 154 scripted replies, 19 diagnostics scenarios and the isolated browser handoff. The CLI and diagnostics suites passed again after packing the Loom and installing the archive and Intloom 0.9.0 archives outside the checkout.
- Chromium and WebKit reopened the original and replacement exports at 320, 390 and 1024 pixels using H5's pinned v3 reader. Selections on reload matched the displayed selection before export. An extra visit remained optional. The WebKit automation initially uploaded zero bytes when path uploads were combined with request interception. A direct path upload with request observation and a separate in-memory upload both sent the exact fixture and passed the same checks.
- WebKit imported and exported three model-generated guides for the fictional day and reopened them offline. For the final guide the file contained the same two selected visits in the same order after reload. Opera Neon also opened the earlier offline export and showed the start, reservation and return window. All publication checks were local.
