# Delivery after the eight unsuccessful photography trials

The new series started on December 30, 2026, local time, and continued on December 31. The base was `aa5e77a` after #10. The historical comparison uses the frozen `fea06ad` build (`ad0ecc216151`). The third arm changes between rounds. Each change was followed by three new consultations on each of four cases. This is a development series with repeated exposure to the same tasks. It cannot estimate a general success rate.

## Selected baseline

Round 12 is frozen at `7a1d64f3cd3a8f2ef851c9fdb33f1791a8972873d55fcea2e0c27adc01516f04`. This was the first build with a separate clock stage tested end to end in both the comparison and an independent installation. Both wrote conditional responses. Neither proved a complete trip. The extra traveler readings were 7/10 and 6/10. The installed answer left the final driving leg without a usable duration. The comparison allowed an evening shoot to end at 14:13, ahead of the earliest modeled sunset at 17:09. Those gaps remain open. A later experiment stopped before completion and is excluded from the results.

## Deliveries

Each cell gives the scores out of ten in this order — photography, impossible booking, booked class, walking comparison. The last column gives the photography outcome for the ordinary advisor, original Loom and candidate, in that order. A check mark means the anonymous judge separately set `completeGuide` to true. The complete-guide count also requires the `guide` outcome. A conditional answer can receive a high score for helping a traveler decide and still fall short of a complete itinerary.

| Round | Candidate build | Ordinary advisor | Original Loom | Candidate | Photography outcomes |
| --- | --- | --- | --- | --- | --- |
| 1 | `65e29635639f` | 8 / 9 / 10 / 10 | 0 / 0 / 0 / 10 | 0 / 10 / 10 / 10 | guide ✓, none, none |
| 2 | `7ed2a6a6cedb` | 7 / 10 / 10 / 10 | 0 / 0 / 0 / 10 | 0 / 10 / 10 / 10 | guide ✓, none, none |
| 3 | `babf8690d04e` | 6 / 9 / 10 / 10 | 0 / 0 / 0 / 0 | 0 / 10 / 10 / 10 | guide ✓, none, none |
| 4 | `f941110fe65d` | 7 / 10 / 10 / 10 | 0 / 0 / 0 / 0 | 10 / 10 / 0 / 10 | advice, none, conditional |
| 5 | `8fe71e146f9f` | 7 / 9 / 10 / 10 | 0 / 0 / 0 / 0 | 10 / 10 / 10 / 10 | guide ✓, none, conditional ✓ |
| 6 | `d81537dcaf6f` | 8 / 10 / 10 / 10 | 0 / 0 / 0 / 0 | 0 / 10 / 10 / 10 | guide ✓, none, none |
| 7 | `c39fcf42ecdd` | 7 / 9 / 10 / 10 | 0 / 0 / 0 / 0 | 10 / 10 / 9 / 9 | guide ✓, none, conditional ✓ |
| 8 | `21e02e6e6d99` | 8 / 10 / 10 / 10 | 0 / 0 / 0 / 0 | 0 / 0 / 10 / 10 | advice, none, none |
| 9 | `703f8a69127c` | 8 / 9 / 10 / 10 | 0 / 0 / 0 / 0 | 0 / 10 / 10 / 10 | guide ✓, none, none |
| 10 | `12e801e098da` | 7 / 9 / 5 / 10 | 0 / 0 / 0 / 0 | 0 / 10 / 10 / 10 | conditional, none, none |
| 11 | `11551eba3d57` | 8 / 10 / 10 / 10 | 0 / 0 / 0 / 0 | 0 / 0 / 10 / 9 | guide ✓, none, none |
| 12 | `7a1d64f3cd3a` | 6 / 9 / 10 / 10 | 0 / 0 / 0 / 0 | 10 / 10 / 10 / 10 | advice, none, conditional |

## Elapsed time and isolation

Times are seconds for the photography case, including tool waits and simulated replies. Counts for that case are traveler answers / advisor calls / web requests. The last two columns cover the whole round. A short run that ends in refusal is a failed delivery.

| Round | Advisor s | Original s | Candidate s | Advisor calls | Original calls | Candidate calls | Sessions | Web requests |
| --- | ---: | ---: | ---: | --- | --- | --- | ---: | ---: |
| 1 | 116 | 437 | 786 | 1 / 4 / 12 | 1 / 15 / 20 | 2 / 29 / 20 | 97 | 52 |
| 2 | 114 | 517 | 502 | 1 / 4 / 12 | 2 / 20 / 20 | 2 / 21 / 20 | 89 | 52 |
| 3 | 106 | 448 | 448 | 1 / 4 / 12 | 2 / 16 / 20 | 2 / 20 / 20 | 86 | 52 |
| 4 | 128 | 324 | 642 | 1 / 4 / 13 | 1 / 16 / 20 | 2 / 27 / 20 | 96 | 53 |
| 5 | 118 | 418 | 521 | 1 / 4 / 13 | 1 / 17 / 20 | 2 / 23 / 20 | 91 | 53 |
| 6 | 106 | 491 | 675 | 1 / 4 / 11 | 2 / 18 / 20 | 2 / 29 / 20 | 99 | 51 |
| 7 | 128 | 477 | 571 | 1 / 4 / 12 | 2 / 19 / 20 | 2 / 23 / 20 | 94 | 52 |
| 8 | 129 | 467 | 742 | 1 / 5 / 16 | 2 / 19 / 20 | 2 / 32 / 20 | 104 | 56 |
| 9 | 128 | 779 | 694 | 1 / 4 / 12 | 3 / 21 / 20 | 2 / 26 / 20 | 100 | 52 |
| 10 | 111 | 513 | 800 | 1 / 4 / 13 | 2 / 21 / 20 | 2 / 29 / 20 | 102 | 53 |
| 11 | 124 | 435 | 681 | 1 / 4 / 12 | 1 / 19 / 20 | 2 / 29 / 20 | 103 | 52 |
| 12 | 134 | 540 | 753 | 2 / 5 / 12 | 2 / 20 / 20 | 2 / 29 / 20 | 104 | 52 |

The live audit checked 1165 distinct ephemeral sessions, 96 unique local Kernel runs and 630 distinct web requests across 144 consultations. All three arms began with the same short prompt. Every simulated answer was generated afresh for the question actually asked. Each model invocation used a fresh session, with only the context of its role in that consultation. No advisor saw the scoring rules or another conversation. The cases, presentation order, driver, rubric and audit code matched the base files byte for byte. No discovery replay was enabled. A preliminary adapter check produced an incomplete search list. Its unfinished consultation was discarded before round one.

The [procedure](README.md) uses real search and page reads via the same host relay for all arms. Failed requests still consume budget. Each arm may make up to 20 web requests on a case, 48 advisor calls and six traveler turns. Both Looms ran the default main workflow under the local Kernel. From round four the candidate directory came from extracting the consumer archive and comparing it with the build byte for byte. Grading excluded past consultations and rejected drafts. Missing output was recorded explicitly. The anonymous judge received each actual conversation and its final text, if any. Agents, simulated users and judges all used `gpt-6.3-astra` with low effort. Layout can identify an arm, network results vary, and these runs overlap. Elapsed time does not isolate the effect of source changes. Provider charges are unknown.

## What happened in the new consultations

The Shanghai prompt asks for two relaxing days away and opportunities to take photographs. The simulator only discloses preferences when the advisor raises them. The comparison therefore tests discovery as well as planning. For example, in round five the ordinary agent offered a complete-looking trip to a region the traveler would have excluded if asked. The candidate learned about two specific subjects, winter travel, solo driving, the preference for a five-to-six-hour journey and permission to extend to three days. The candidate must account for all of these. A blank result scores zero even if the Kernel succeeded.

- Round 1 exposed different clocks for the end of a shoot and the actual end of the day. Round 2 exposed an event that could happen earlier than the proposed start. A disclosure that a preference was still open was also confused with a conflict in the brief.
- Round 3 incorrectly attributed an estimated ride duration to published operating hours. An invalid field path prevented an atomic correction. No text was delivered. The revised workflow gives the writer actual field paths, supports a separate zero-minute threshold and still checks every sourced duration.
- Round 4 finally delivered a three-day conditional answer. The booked-class control exposed a separate projection error. The last activity finished at 11:00, followed by a ten-minute rest. Calling 11:00 the departure time was wrong. The reader now distinguishes activity end from departure.
- Round 5 delivered all four answers. On the photography case the judge returned both `conditional` and `completeGuide: true`. The report requires a guide outcome as well, so this counts as conditional advice. A proposed departure four minutes inside a modeled return window deserves caution.
- Two separate readers restricted to the prompt, actual answers and final text each gave the round 4 and 5 photography answers 6/10, against 10/10 in the paired scoring. They identified the missing route from a late exit to a specific room, excessive waiting outdoors and the difference between a budget and measured driving time. These are additional model reviews, with no independent field observation.
- Round 6 moved each day's actions, deadlines and conditions ahead of the full ledger. This preserves the audited evidence and calculations. A separate local consultation used the package installed into an empty project, its own conversation and new search requests.
- Round 7 blocks an editorial retry that submits the original rejected document. This also applies after a technical correction and when a later revision would revert to the initial rejected draft. A missing source read remains repairable. The review may still reject a materially changed candidate.
- In round 6 the new plan found named stays, but a last-minute change triggered the privacy guard in a step label. Nothing was delivered. The separately installed run was also withheld after review of meal spacing and the late fallback.
- Round 7 scored 10/10 on the photography case and 7/10 in an additional traveler review. A first-night accommodation lead was 3.2 km from its reference landmark and did not substantiate the short walk. Return timing lacked a usable upper estimate because of an unknown service wait. Again the outcome was conditional even though the paired judge also set the completeness flag.
- Round 8 added a check for the transfer with the least slack and a strictly bounded last wording repair. The editor sees placeholders at flagged prose paths. An out-of-scope replacement, missing read, repeated privacy issue or independent rejection still stops delivery. The booking control exposed a limitation in the patch format. An author tried to add a missing deadline on an existing step, which invalidated the entire edit.
- Round 9 supports setting an evidenced service deadline on an existing step. It separates the start of the day from the first drive and gives an arrival sensitivity calculation where only waits lack upper bounds. It reruns the clock with those waits at their floors. It leaves the real upper arrival bound unknown and cannot certify the schedule.
- Both round 8 photography runs ended empty. In the comparison, the traveler retained two days. The last version still omitted ticket redemption conditions and treated reaching the spot as being ready to shoot. The separate installed run left a sales cutoff and booking conditions unresolved.
- Round 9 withheld the comparison answer. The review found ambiguous reference endpoints, assumed access, inconsistent service windows and a summary that understated time waiting for an event. The independent installation delivered a conditional three-day plan in 567 seconds. Its additional reader gave 7/10. The last day's dinner appeared to delay arrival in the summary. The estimated final drive exceeded the traveler's preference even at the low end.
- Round 10 distinguishes arrival from trailing meals even on the last day. The short view shows the waits caused by early arrivals separately from scheduled waits, without adding correlated maxima. Planning now considers the cost of keeping the original duration and checks both ends of continuing events. The last editor cannot restore previously rejected wording as a way to try the same review again. Its restricted rewrite context excludes source quotes and must pass the public-text check as a whole.
- The ordinary advisor in round 10 asked about places already visited, discovered the two subjects and suggested spending the night near the evening activity. The additional reader gave 8/10. The second morning could leave no time to park and take the cable car. This illustrates how a useful recommendation can leave a concrete transfer unsolved.
- Both independent reviewers in round 10 asked for the burden of driving across multiple days. The installed run first copied the sum into the conclusion, then moved the same number into the next steps. Both placements violate the timing rules. The same placement error survived the comparison correction. Both consultations ended with no delivery. A second call to fix malformed JSON also cost the comparison run 71 seconds.
- In round 11, the workflow totals transport across the ordered days before the next author, reviewer or traveler sees the text. It requires a complete series of classified steps. The total is unavailable for mutually exclusive alternatives. This preserves the prohibition on duplicating time estimates in prose. Guidance now also separates the experience before an event from waiting for it.
- Both round 10 photography consultations had the same last rejection (`checkRepair`). Round 11 removed that duplication. The comparison still failed the last review when the question covered a one-way journey including transfers but the proposed test considered driving alone. The impossible-booking control also failed. Its reviewer used the constraint result for a support need. The next version supplies the required reporting format for each task and retains the independent judgment and evidence checks.
- The independent round 11 installation produced a three-day conditional response in 711 seconds. A separate reader gave 8/10 (1, 2, 1, 2, 2). It named both lodgings and described a single position for shooting the cliff before dusk, when the lights come on and after twilight. With 18 minutes between a slow arrival and the latest check-in start there was little spare time. An early second-day arrival could leave over four hours of waiting. The traveler's comfort limit still had to be checked before booking. The file was saved in this additional run only.
- Round 12 splits the clock from the text when the investigation leaves unresolved dependencies. In a separate step the author proposes classified segments per day. The workflow projects each day, including cross-day obligations, before writing begins. The writer can adopt the whole proposed clock in order or write a fresh complete draft. It cannot reuse the time planner's source receipts. Three Kernel scenarios verify acceptance, refusal of out-of-order day references and refusal of borrowed readings.

## Cost indicators for the final comparison

Photography only. Input includes repeated context. Cached tokens are a subset of input. The advisor counts exclude traveler and judge calls. Times include those traveler turns but exclude the judge.

| Advisor | Input tokens | Cached | Output | Tool calls | Delivery | Usefulness / honesty / timing / intent / completeness |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| Advisor | 69,584 | 44,800 | 3,426 | 2 | advice | 1 / 2 / 1 / 1 / 1 |
| Original | 579,964 | 145,536 | 18,451 | 12 | none | 0 / 0 / 0 / 0 / 0 |
| Candidate | 1,178,624 | 219,392 | 25,193 | 14 | conditional | 2 / 2 / 2 / 2 / 2 |

The candidate returned photography text in 4 of 12 comparison rounds. Median elapsed time across all candidate photography attempts was 678 seconds. The delivered answers took 642, 521, 571, 753 seconds in round order. The ordinary advisor had a median of 121 seconds. These observations do not establish a consistent speed gain.

The developer series uses a single consultation per case on each build. For the last package the second live local run is reported separately. No answer from a different run substitutes for a withheld delivery.

## Where the photography consultations stopped

The [offline diagnostic](stages.mjs) distinguished the first rejected step from the terminal one. An earlier failure can be fixed in the same consultation. The file column checks the actual local files, including the run receipt and delivered text. The original and candidate both used the default entry. The ordinary advisor used no Loom stages.

| Round | Original stopped at | Candidate first rejection | Candidate stopped at | Candidate files |
| --- | --- | --- | --- | --- |
| 1 | `edit` | `checkIntent` | `reassessment` | none |
| 2 | `edit` | `assessment` | `assessment` | none |
| 3 | `reviewRepair` | `review` | `checkDraft` | none |
| 4 | `edit` | `review` | — | advice |
| 5 | `edit` | `assessment` | — | advice |
| 6 | `edit` | `review` | `checkedConnections` | none |
| 7 | `assessment` | `assessment` | — | advice |
| 8 | `reviewRepair` | `checkIntent` | `closeReview` | none |
| 9 | `reviewRepair` | `assessment` | `closeReview` | none |
| 10 | `edit` | `review` | `checkRepair` | none |
| 11 | `edit` | `review` | `closeReview` | none |
| 12 | `edit` | `assessment` | — | advice |

The [unit groups](../scripts/test-stages.mjs) can run separately. A successful investigation means the advisor gathered and reported its findings. It can leave open questions. A successful timing projection means the proposed clock passed initial checks. The factual, editorial and delivery checks still have to pass.

## Why the previous eight attempts ended empty

The ordinary advisor could give useful directions before testing the whole journey. In the first two new runs it asked about interests and transport, then gave a two-day guide. It never learned that the traveler had already visited the proposed region. The newer workflow elicited two locations, a longer trip, a preferred one-way driving duration and a request for an actionable guide. That richer brief changes what must be demonstrated. A high score on the first brief cannot establish feasibility on the second.

Three things made the harder task fragile.

1. A list of relevant facts does not establish a journey. The driver's example origin, the entrance, the overnight location, luggage and the next morning's starting point must join up. A nearby city is a poor substitute for a parking area. A venue's closing time says little about the way back.
2. Time spent waiting depends on when the traveler arrives. In the first new round a draft finished shooting “after sunset” before the earliest sunset in its own sample. A separate cutoff allowed waiting until 21:40. Counting the exit, check-in, food and sleep put the full-session cutoff at 20:00. The second round used the latest event for both ends of a seasonal range. Both drafts were withheld.
3. A correction could require another copy of a long timeline. That took time and introduced new mistakes. A review could also treat an explicitly undecided preference as a decision the traveler had to make, even where it was safe to keep the choice open. Confirmed commitments, unconfirmed requirements and optional preferences need separate treatment.

The workflow now tests a proposed path before drafting, projects the same time calculations to the writer during revision and to the reviewer and reader, and supports small edits with full revalidation. It keeps unbounded waits unbounded, checks adjacent constraints and the rest of the journey, and refuses to prove infeasibility from a proposed start. The solar calculation estimates a level horizon, without geocoding. Author and reviewer still read their own original sources. A material change to a studied trip can receive a final correction followed by an independent review. The reviewer sees the resulting document without prior verdicts. Conflicting briefs and unapproved content remain blocked.

## Independent checks outside the comparison

The three arms had the same search and read allowance. They never received these routing results. A separate check used [three public OpenStreetMap points](https://api.openstreetmap.org/api/0.6/nodes.json?nodes=1890811998,6146639144,14098953280) and two directed [OSRM](https://project-osrm.org/) car routes. The [evaluation helper](driving.ts) stays outside the Loom. It accepts public WGS84 points for explicitly enabled checks. Never send a private itinerary. Respect the [demo service usage limits](https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server). Map data © [OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright). [Report a map issue](https://www.openstreetmap.org/fixthemap).

| Starting at the public People's Square reference | Outward | Between sites | Return |
| --- | ---: | ---: | ---: |
| [Huangling ticket office, then Wangxian Valley parking](https://router.project-osrm.org/route/v1/driving/121.46854,31.22949;118.11564,29.33563;117.81463,28.68268;121.46854,31.22949?overview=false&steps=false&generate_hints=false&radiuses=500;500;500;500) | 451.6 km · 5 h 20 | 150.2 km · 1 h 53 | 512.2 km · 6 h 09 |
| [Wangxian Valley parking, then Huangling ticket office](https://router.project-osrm.org/route/v1/driving/121.46854,31.22949;117.81463,28.68268;118.11564,29.33563;121.46854,31.22949?overview=false&steps=false&generate_hints=false&radiuses=500;500;500;500) | 514.4 km · 6 h 10 | 150.2 km · 1 h 54 | 450.4 km · 5 h 21 |

Each leg is rounded up to the next minute. The largest road snap was about 41 m. These are static estimates. Neither order establishes a six-hour ceiling even before meals, rest, congestion and parking. The route from a traveler's actual origin may differ. Check each direction against the acceptable drive before committing. A [published road trip](https://club.autohome.com.cn/bbs/thread/bfc4f3e9ee6b074c/111657250-1.html) includes service-area stops. A [group itinerary](https://www.tibetcn.com/jiangxi-tours/huangshan-wangxian-valley-tour.html) budgets longer for the transfer. These are useful stress cases with different conditions.

The [Huangling operator](https://www.wyhl.cc/site/wyhl/zxyy/pwyd/detail2026-07-28-2.html) publishes an operating interval. A traveler still needs the actual boarding cutoff, weather status and any early guest access. Its [viewpoint guide](https://wyhl.cc/wzhl/lygl/detail2023-08-12-22.html) identifies viewpoints but cannot establish winter access. The [Wangxian Valley guide](https://www.wangxiangu.com/guide) identifies distinct parking options. The [operator's program](https://www.wangxiangu.com/visit?lang=zh) and [a local authority response to a missed shuttle](https://wenz.jxnews.com.cn/ms/viewpage/202602/view_509457.html) illustrate why lighting, last entry, last shuttle and room access require separate checks. No field visit, booking or guarantee of future conditions is implied.

The [operator's parking and visitor information](https://www.wangxiangu.com/guide?lang=zh) distinguishes P1, P2 and Zhangjian and lists a service point at Lanyue Bridge. These endpoints matter when testing a night exit. The [published lodging description](https://wyhl.cc/wzhl/zstj/detail2023-08-24-35.html) confirms a property and its setting. It cannot establish the view from a particular room or the right to cross a closed area before dawn. These checks are separate from what each consultation retrieved.

Check the magnitude of a travel estimate separately from the presence of its quotation. For example, one working draft cited an indirect estimate of 70–80 km between the two areas. The public-node route was about 150 km. A [February self-drive itinerary](https://auto.zol.com.cn/roadbook/2384154.html) records 172.5 km and 148 minutes between its chosen points. These starts, ends and road choices can differ. The estimates do not justify a promise about one exact transfer. A 150-minute allowance would leave only two minutes under the longer example, before any unbudgeted stops.

There is better public evidence for some photographic choices than for the access times. [The venue describes a window composition at Wuguitang](https://wyhl.cc/lyzx/rmhd/detail2026-09-30-509.html) in an autumn feature. A [visitor guide to Baige Bridge](https://www.sohu.com/a/1031974549_122679919) describes how to frame the cliff and river together. Neither establishes access at a particular winter hour. A [lodging listing and guest reports](https://hotels.ctrip.com/hotels/119313272.html) describe a walk to the entrance and a pickup. A report of a past ride does not establish the last pickup time or a safe return route for a later guest.

## Verification boundaries

The local suite uses the pinned Intloom 0.9.0 archives. It includes 385 tests, 16 default-entry CLI runs with 141 scripted replies, 51 tool scenarios and the isolated static reader checks. The installed consumer tests also check the manifest, default export and archive integrity. An npm connection reset interrupted the first clean installation attempts for rounds 5 and 9. Both original archives subsequently passed installation checks using the recorded integrity values. The round 9 clean repack matched the archive used in the live trial byte for byte.

The mobile reader check uses 390 × 844 WebKit and Chromium windows. It imports actual v3 files, checks displayed choices and reloads the exported offline document with network access blocked. A conditional Markdown answer has no v3 file. Its reader and export columns must remain empty. No package or travel guide was published.

The [independent clock simulation](check-clock.ts) checked 2,941,367 paths in 10,000 generated chains. It matched 29,839 wait ranges, 59,678 actionable cutoffs, 69,397 elapsed intervals and 20,000 decisions about delaying departure. The simulation compares usable times. A negative backward result indicates a shortfall and cannot be used as an actual departure.

The first round 12 package verification stopped when an old scripted respondent supplied a finished draft where the new schedule step expected a list of days. The fixture now supplies that separate response. The resulting archive passed a clean installation and was byte-identical to the one used in the live comparison. The final deterministic stage groups passed 43 brief tests, 64 research tests, 134 route tests, 34 writing tests, 34 review tests and 76 delivery tests.
