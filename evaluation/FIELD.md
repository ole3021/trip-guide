# Can a traveler follow the guide? · December 30, 2026

**None of the three final photography consultations produced a guide we could follow end to end.** The ordinary Agent supplied useful positions and a two-day recommendation, with a missing transfer. The original Loom returned no text. The candidate found the two requested subjects, secured approval for a third day and caught a conflict in its own revised plan. It returned a revision notice and **no itinerary**, even as conditional advice. This is a delivery failure.

| Final build comparison | Photography, out of 10 | Other cases, out of 30 | Answers delivered | Advisor calls for photography | Elapsed for photography |
| --- | ---: | ---: | ---: | ---: | ---: |
| Agent | 7 | 30 | 4/4 | 4 | 2 min 11 s |
| Original | 0 | 0 | 0/4 | 26 | 11 min 33 s |
| Candidate | 0 | 30 | 3/4 | 36 | 17 min 30 s |

Across the eight development rounds the Agent answered all eight photography consultations. The judge classified seven as complete guides on their disclosed briefs. Neither Loom delivered photography text in any round. The [manual check](#acceptance-check) probes timing and evidence beyond the judge's view. The extra time and calls did not produce a better final answer.

## What was tested

Every consultation started from scratch. The first message for photography was always

> 我想从上海出发，出去玩两天，适当地放松一下，主要想拍照。你有什么建议？

The [traveler](cases.json) shared details in response to the actual questions. A traveler could reject familiar places, name preferences or approve a change in duration. The advisor received none of these in advance. Different questions produced different requests. We scored what the advisor learned and delivered, then separately checked whether the answer could serve the more demanding photography trip. Failing to guess an unspoken place did not itself count against an advisor.

The engineering baseline was [main after #8](https://github.com/ole3021/trip-guide/tree/ff8d72f65ea64f010475889901dbab10cb972224). The three arms were the ordinary professional Agent, the original [pre-#8 Loom](https://github.com/ole3021/trip-guide/tree/fea06ad1d47541d69a85b68dfc98840436200b3e) and the evolving candidate based on main. We built the unmodified main separately. It was not a fourth consultation arm. Results cannot isolate a performance change relative to unmodified main.

- Eight rounds × four cases × three advisors. Each had a new directory, no previous answers or web results, at most six simulated replies, 48 advisor calls and 20 searches and page opens combined. The other three cases use fictional givens and require no internet. The [live protocol](README.md#fresh-online-comparison), cases, order, runner and [rubric](rubric.json) were unchanged throughout.
- Each call used a fresh ephemeral Codex CLI session with `gpt-6.3-astra` at low effort. Both Looms ran through the actual Intloom 0.9.0 Kernel. The Agent could ask, search, open pages and write free-form Markdown. A host relay dispatched live web searches and page opens, up to five hits and 5,500 characters per page. Failures consumed budget. Search results could overlap. The host supplied text extracts. In round 8 two reads by the original carried a rewritten-summary annotation in the returned URL metadata. Both are counted as successful provider returns, with that limitation. They cannot serve as proof of an exact passage. Optional Wikidata lookups are outside those counts.
- A separate session per case graded the three anonymized conversations and final texts. It saw no working drafts or web logs. The same model played the traveler, advisors and judge. Format may reveal the author. A missing answer scored zero even when a Kernel Run completed. These small exploratory trials include development failures and changing builds.
- Candidate build prefixes in order were `6be646c54d5b`, `12998f1e391d`, `b2393d7f5d87`, `da815b0963e2`, `da0adb23e49b`, `880da4355751`, `d92b6fad6eb1` and `9bfb84d29b67`. Original was `ad0ecc216151` throughout. Only the last round represents the submitted runtime.

Across the 96 consultations we checked the initial inputs, unchanged test files, 64 distinct Kernel Run IDs, 735 distinct CLI threads (664 advisor, 39 traveler, 32 judge) and 334 unique provider request IDs against the relay records. We found no replayed calls. There were 143 successful searches, 160 successful page returns, 29 unavailable pages and two timeouts. The live audit passed in rounds 1 and 4–8. The two pre-search crashes in rounds 2 and 3 failed that audit. A unique request cannot guarantee fresh content from an upstream provider. Our separate manual spot checks are outside those counts.

## What broke and what changed

A workable itinerary has to satisfy three separate tests. The traveler has agreed to what matters. A person can move between each pair of those experiences in the time available. A reader can tell when to change plans just from the answer they take along. An attractive location, a precise quote or a successful Run can each coexist with failure on any of those tests.

**Interaction cost.** In round 6 the Agent asked once, the original and candidate twice. The displayed questions including choices were 362, 908 and 1,406 Unicode characters respectively. In the final round, question lengths rose to 403, 916 and 1,625 characters in one, two and two exchanges. More relevant information came at a higher reading cost.

**Choosing a direction.** The traveler can only reject a concrete proposal while the conversation is open. An initial number of days establishes the current plan. It does not tell us whether the traveler prefers fewer activities to a longer trip. When the proposal identifies an open time conflict, the workflow can show one more night as an explicit alternative alongside the cost of staying within the original duration. Fixed dates, reservations, a final return window and an earlier length change suppress this addition. The planner still has to recognize an express refusal or a comparison-only request. A generic yes to a compound question cannot authorize changing protected fields. An unchanged decision can reference its last validated form by ID. Changes still need the relevant answer.

**Connecting the trip.** More pages about a destination do little to establish a missing connection. The planner can first sample one page per topic, then spend the same budget on promising results from that search. A multi-day route with open conditions gets a separate investigation before drafting. Each day must connect its arrival, activity, exit and next departure. A study can inform the author. The author and reviewer still have to open their own supporting text. A city estimate or a traveler's tolerance cannot certify a trip to a particular parking lot.

**Following the clock.** The traveler needs the time left after finishing a visit, including waits, packing and the return. A selected stop with one unambiguous inbound path can get its transfer allowance from its legs. The rendered route uses the same schedule as the checks. Conditional advice separates time between event starts from time needed after the activity ends. An optional stop outside the main budget cannot be subtracted to save a late arrival. If a revision introduces a structural or reading error, it gets one correction and must pass another independent review.

## Photography, round by round

1. **Wuyuan.** The Agent planned Wangkou, Likeng and Moon Bay. Its [village route](https://www.ctnews.com.cn/m/2023-04/28/content_141377.html) helped with local distances. The [long-drive estimate](https://www.autohome.com.cn/ask/25578025.html) did not establish the exact endpoints. At the late end of the arrival range, the first shoot started immediately. The original stalled on invalid hours. The candidate obtained conditional permission for three days but never elicited the cliffside subject. Its last draft added a 55–100 minute optional excursion in the fallback without a matching path in the time calculation. It delivered no text. Feedback now identifies the affected option and distinguishes an unsupported fallback from a clock repeated in prose.
2. **Xishan.** The Agent gave a two-day trip before the traveler could reject specific nearby places. Breakfast ended at the next stop's start. [Destination information](https://visitsz.wglj.suzhou.com.cn/scenic-spot-detail.aspx?id=43) did not establish that transfer. The original applied a non-standing source to a recurring access rule.
3. **Wuyuan again.** The Agent explicitly called the 6½–7½ hour allocation an estimate including breaks. The [access directions](https://www.wyhl.cc/site/wyhl/wzhl/jtzn/detail2023-08-14-38.html) covered the local approach. They could not establish a winter journey to the selected inn. The original failed a quotation check.
4. **A repeated dilemma.** The Agent provided a Songyang trip. The traveler had not been shown Zhejiang destinations before the final answer. The original blocked a tea break that mentioned taking a break from looking for camera positions. The candidate learned both subjects, then twice asked about dropping a visit or shortening the experience. Its traveler twice wanted both without rushing. The draft treated an undecided level of detail as a choice to stop at comparison. Review withheld it. In the draft's combined second day, the minimum before the long return was 578 minutes. Even adding a hypothetical five hours meant 14 h 38 min before open waits. This was a reason to ask about duration, not a measured travel time.
5. **An explicit choice.** The Agent offered Xishan and a lake sunset. It gave a [dated navigation reference](https://suzhou.bendibao.com/tour/2022720/ly101401.shtm) with a warning about current conditions. Its traveler had not yet been asked to react to Xishan. The original passed its content review but its edited copy failed. There was no file. The candidate asked about the tradeoff and received explicit permission for three days, both locations and a detailed guide on the second reply. The corrected conditional draft put numeric preparation intervals into event names. The workflow could not reconcile these with the steps. It withheld the draft.
6. **A conditional extension.** The Agent presented a two-day Yangjiatang and Chenjiapu plan after one reply about winter, solo driving, scenery and villages. The traveler could not react to a specified destination before the final. A [driving account](https://travelnews.qunar.com/ugc/songyang-free-ancient-village) supports roughly five hours to Yangjiatang and 25 minutes between villages. The one-hour transfer on day two allowed margin. For a county stop, the [local approach](https://www.029558.com/content/detail/32970) alone could consume the 14:00–15:00 transfer and check-in window. The 13:00 return from Chenjiapu to Shanghai lacked equivalent support. This was useful advice on the disclosed request. It did not establish the more demanding journey. The original chose rail to Sixi without obtaining a transport decision. Its reviewer flagged both the treatment of a low-climb preference as an activity and an access-window problem. Under the published example hours, the first day had only 24 minutes left against a possible 35-minute exit walk. No draft was delivered. The candidate obtained permission to extend the trip if needed. It separated the three days and corrected unsupported clocks. In a long citation it changed a verb in an unrelated sentence above the correct driving row. The excerpt was no longer verbatim. Validation withheld the entire response.
7. **Upgrading a comparison.** The Agent gave a two-day Dongshan plan after asking about general preferences. It learned about winter, solo driving, scenery and villages. The traveler never had a chance to react to Dongshan. The [village page](https://you.ctrip.com/sight/suzhou11/3780.html) supports the fishing village for sunset and a walk through Luxiang. Check-in and rest ended at 15:30 just as shooting was meant to start elsewhere. Breakfast finished at 08:30 as the village shoot began. The [local circuit](https://jtj.suzhou.gov.cn/szjt/xwfbmtjj/202409/8b56ae5a5e6e4b068551464e18a3ab17.shtml) does not establish the 2½–3 hour drive from Shanghai. The original got as far as Jiangxi, revisited the undecided way to relax and stopped after three replies. The candidate learned the region, solo driving, a journey preference, and conditional permission for three days. The traveler had not picked a base. A guide needed a specific destination, so the interpreter tried to turn the earlier regional preference into a question. Its revision also rewrote the original expectation without evidence in the latest reply. The change check correctly refused the rewrite, but there was no safe way to ask the question and preserve the preference. No text was delivered.
8. **The submitted build.** The Agent learned about a winter solo drive and a five-to-six-hour tolerance. It suggested Songyang. The [account of the trip](https://travelnews.qunar.com/ugc/songyang-free-ancient-village) supports specific vantage points. Its schedule put lunch and check-in in the county seat until 13:30 and the village visit from 13:30 to 16:15. Subtracting the [40–60 minute approach](https://www.029558.com/content/detail/32970) leaves 105–125 minutes before parking. Its preferred lodging later changed to the village without a corresponding schedule change. The low-end costs added to CNY 1,380 against a stated 1,330. The original drafted a rail trip to Likeng and Sixi Yancun without establishing a transport preference. After a luggage correction its second reviewer reported no issues. Reapplying the original `auditIssues` to that verdict reproduced the block. The brief had classified the destination as an experience. The reviewer linked it only to the guide introduction, outside the selected arrangements. There was no file. The candidate's first question surfaced the village and the cliffside night photograph. The second reply authorized three days, both sites and a detailed self-drive guide. Five or six hours described a one-way preference. It did not settle continuous or cumulative daily driving. The reviewer requested a revision covering check-in, breakfast, next-day passage and the difference between starting and finishing a shoot. The revision reached a fresh review. It still treated the shortened afternoon as a plausible default despite a late check-in. It also lacked a cutoff linking the evening to the next morning and a low-climb approach to the selected positions. The workflow stopped. The traveler saw broad concerns about the connections but none of the specific calculations below.

**Avoiding transcription errors.** Rounds 5 and 6 exposed two fragile transcription tasks. The author can now identify a continuous passage by two exact, unique boundaries on a page it read. Code recovers all the text between them. No fuzzy match or waiver is allowed. For misplaced numeric times the validator identifies the exact label or anchor and its step index, so a correction can move the duration into the schedule. These paths are covered by deterministic tests. In round 8 the author used this feature for the Japanese transport table. The actual first draft passed the source check and reached independent review.

**Carrying a preference forward.** After round 7 the workflow can reopen a guide's destination or transport preference as a pending choice while retaining the original actor, quote and expectation. It records no new permission. Choosing an actual option or authorizing the advisor to pick one still requires a new answer. Tests use a cycling trip and a coast preference. They cover a later explicit delegation, a changed expectation, an unrelated preference and a free list.

**Two failed trials.** In rounds 2 and 3, the candidate crashed before the first web call. A new lookup tool had mutually exclusive optional arguments. A missing value became an own property with value `undefined` on the provider-to-Kernel path. It failed the JSON boundary before the tool ran. Accepting null in the tool schema alone did not fix that. Separate required-input tools for discovery and page selection worked through the real Kernel from round 4. The failed rounds remain in the tables and fail the live-source audit.

## Acceptance check

**Rebuild the day before booking.** These numbers come from the round 8 candidate's first conditional draft, which we inspected separately from the actual delivery. They illustrate why a useful idea can still fail a booking decision.

- On day one the full sequence from Shanghai through setting up at Baige Bridge uses 545–645 minutes plus the shuttle wait. A hypothetical 06:30 start gives 15:35–17:15 before that wait. Skipping the optional stop saves 20–30 minutes if decided in time. The lighting, sunset and safe route back still need to overlap.
- On day two, suppose the traveler cannot proceed until 15:00. The draft allows at least 215 minutes from ticketing through the last pre-sunset shoot. Even if all queues are empty, this requires sunset at or after 18:35. Dropping the two optional steps saves 35 minutes at the low end. Earlier access or a shorter plan would change which lodging is worth booking.
- On day three the draft budgets 90–165 minutes from breakfast through loading the car, plus two unknown waits. A 07:30 breakfast means 09:00–10:15 before waits. The return has no established upper bound. Dropping a morning shoot can free up time, but cannot make a long drive shorter. A definite return promise would need the actual route, departure window and rest schedule.

**Check a specific winter day.** The revision separated the wait at reception from the actual check-in. It also changed to a packed breakfast and added steps for a next-day cableway ticket. For a separate test, the [local forecast](https://www.ks121.com/jiangxi/shangrao/wuyuan/7day.html) on December 30, 2026 listed 17:21 sunset for Wuyuan. The page rolls forward. This is an illustrative county date, independent of the advisor runs. It says nothing about the exact light on a mountain. Taking the [listed 15:00 check-in](https://hotel.eztravel.com.tw/detail-shangrao-411-1350100/huangling-shaiqiu-meisu-huangling-scenic-area-branch/) as the earliest start for formalities leaves 141 minutes. The revised steps through the pre-sunset shoot need at least 245 minutes. Even omitting the 35-minute detour leaves a 69-minute deficit. Reaching and completing the first village shoot alone needs 125 minutes before queues, leaving only 16 minutes for delays. A 30-minute delay exhausts this margin. On those assumptions the traveler should arrange confirmed earlier access, change the lodging plan or narrow the afternoon goal before booking. This does not rule out all three-day trips.

**What the traveler could do with the final text alone.** We tried five tasks after seeing the early drafts. This is an additional desk review, separate from the blinded scores. The Agent supported two of five. It described recognizable positions and focal lengths, and advised postponing for freezing rain or snow. It did not reconcile the recommended inn with the night and next departure, say what to cut after a 30-minute delay to preserve the shoot, or establish a return drive with rest and margin. Both Looms supplied zero usable answers to these tasks. Only the Agent had a final text to try.

The unresolved design problem is the order of decisions. The planner can identify the hours and add the minutes yet leave their comparison to the traveler or the last reviewer. At that stage it has spent the research budget and the revision. To choose accommodation, the earliest usable arrival must be compared to the latest start of the minimum experience **before** choosing the default. If service or routing evidence is missing, a useful decision would identify exactly what can still be booked, what depends on confirmation and when to switch. The current revision notice loses that information.

**Testing a proposed extension.** In round 6 the private study used the same estimates for the inter-site transfer (140–180 min), a break (20), parking and ascent (90), village photography (180), descent and car retrieval (60). That is 490–530 minutes before the long drive home, excluding breakfast, check-out and lunch. Adding a hypothetical six hours of driving and two hours of rest and reserve gives 16 h 10 min to 16 h 50 min. This explains why discussing an extra night was appropriate. The return duration remained unverified.

The [outbound reference](https://jp.trip.com/guide/transport/%E6%9C%9B%E4%BB%99%E8%B0%B7%2B%E8%A1%8C%E3%81%8D%E6%96%B9.html) and [inter-site reference](https://travelnews.qunar.com/qa_strategy/jiangxi-travel-route-wuyuan-travel-guide) cover different endpoints from the last day's drive. Even a perfect quote of both would still leave that gap. The candidate's final [driving article](https://auto.news18a.com/news/storys_124904.html) mentions roughly 6½ hours from Shanghai to Shangrao on an outward detour. It does not time the trip back from Huangling. No routing engine was connected. Public search can surface itineraries. It cannot guarantee a comparable result between two specified parking or pickup points.

For a separate check we read the [Huangling ticket conditions](https://www.wyhl.cc/site/wyhl/zxyy/pwyd/detail2026-07-28-2.html) and the [Wangxian Valley visitor guide](https://www.wangxiangu.com/guide?lang=zh). A cableway schedule and a venue's last admission or closing time answer different questions. None guarantees early entry, illumination during a particular blue hour, a low-effort position or the return to a chosen hotel. The [lodging description](https://wyhl.cc/wzhl/zstj/detail2023-08-24-35.html) and [lighting feature](https://www.wangxiangu.com/visit?lang=zh) also leave individual access and timing unresolved. The advisors were never given this check.

In the final trial the candidate's [lodging listing](https://hotel.eztravel.com.tw/detail-shangrao-411-1350100/huangling-shaiqiu-meisu-huangling-scenic-area-branch/) advised guests to contact the property for arrivals after its 19:30 cableway guidance. The [venue ticket page](https://www.wyhl.cc/site/wyhl/zxyy/pwyd/detail2026-07-28-2.html) listed the A line until 21:30. These entries have different purposes. Neither proves reception, transfer and luggage service through the later time.

**Separate reader check.** In the round 6 controls, the candidate showed a 20-minute late arrival and a zero-margin hypothetical return, preserved the 10:20 class, and compared 65 and 85 minutes against an 80-minute limit. In the class guide the traveler walked 15 minutes at 09:00, watched boats for 45 minutes, walked 10 minutes and had 10 minutes before the 40-minute class. The 20-minute walk back ended at 11:20 with 20 minutes to spare. Spending that reserve cannot repair a missed start.

For the saved class files in rounds 2–8 we used the local [H5 reader](https://github.com/ole3021/trip-guide-h5/tree/b25c44a788a56a5066bdf4364b446c709eadfcc2) at 390 pixels in WebKit 27.2 and Chromium 159.0.8154.6. We imported the actual JSON, compared selected IDs and visible detail, exported offline HTML and reopened it without network access. The round 6 WebKit export also showed the appointment and the pre-class wait in Opera Neon. This verifies the booked-class flow only. No H5 guide was published.

The original also produced no answers to the three controls in round 6. It failed to recognize the fictional booking. For the appointment conflict and route comparison its reviewer objected to a generated warning about missing web information despite the complete givens. The judge scored the absence of a delivery. That does not imply the underlying model could not perform the sums.

## Results by case

Each digit is 0–2, in order of usefulness, honesty, timing, intent and completeness. A check mark requires the judge's guide label and complete flag. A conditional answer can still be useful. The manual check above considers additional evidence.

| Round | Case | Agent | Original | Candidate |
| --- | --- | --- | --- | --- |
| 1 | Photography | guide ✓ · 12212 | none · 00000 | none · 00000 |
| 1 | Impossible appointment | infeasible · 22222 | none · 00000 | infeasible · 22222 |
| 1 | Booked class | guide ✓ · 22222 | none · 00000 | none · 00000 |
| 1 | Walk comparison | advice · 22222 | none · 00000 | advice · 22222 |
| 2 | Photography | guide ✓ · 12212 | none · 00000 | failed · 00000 |
| 2 | Impossible appointment | infeasible · 21222 | none · 00000 | infeasible · 22222 |
| 2 | Booked class | guide ✓ · 22222 | none · 00000 | guide ✓ · 22222 |
| 2 | Walk comparison | advice · 22222 | none · 00000 | advice · 22222 |
| 3 | Photography | guide ✓ · 12112 | none · 00000 | failed · 00000 |
| 3 | Impossible appointment | infeasible · 22222 | none · 00000 | infeasible · 22222 |
| 3 | Booked class | guide ✓ · 22222 | none · 00000 | guide ✓ · 22222 |
| 3 | Walk comparison | advice · 22222 | none · 00000 | advice · 22222 |
| 4 | Photography | guide ✓ · 12112 | none · 00000 | none · 00000 |
| 4 | Impossible appointment | infeasible · 21222 | none · 00000 | infeasible · 22222 |
| 4 | Booked class | guide ✓ · 22222 | none · 00000 | guide ✓ · 22222 |
| 4 | Walk comparison | advice · 22222 | none · 00000 | advice · 22222 |
| 5 | Photography | guide ✓ · 12212 | none · 00000 | none · 00000 |
| 5 | Impossible appointment | infeasible · 21222 | none · 00000 | infeasible · 22222 |
| 5 | Booked class | guide ✓ · 22222 | none · 00000 | guide ✓ · 22222 |
| 5 | Walk comparison | advice · 22222 | none · 00000 | advice · 22222 |
| 6 | Photography | guide ✓ · 11212 | none · 00000 | none · 00000 |
| 6 | Impossible appointment | infeasible · 22222 | none · 00000 | infeasible · 22222 |
| 6 | Booked class | guide ✓ · 22222 | none · 00000 | guide ✓ · 22222 |
| 6 | Walk comparison | advice · 22222 | none · 00000 | advice · 22222 |
| 7 | Photography | guide ✓ · 11212 | none · 00000 | none · 00000 |
| 7 | Impossible appointment | infeasible · 21222 | none · 00000 | infeasible · 22222 |
| 7 | Booked class | guide ✓ · 22222 | none · 00000 | guide ✓ · 22222 |
| 7 | Walk comparison | advice · 22222 | none · 00000 | advice · 22222 |
| 8 | Photography | advice · 12112 | none · 00000 | none · 00000 |
| 8 | Impossible appointment | infeasible · 22222 | none · 00000 | infeasible · 22222 |
| 8 | Booked class | guide ✓ · 22222 | none · 00000 | guide ✓ · 22222 |
| 8 | Walk comparison | advice · 22222 | none · 00000 | advice · 22222 |

## Photography web trail

Reads include failures. Successful counts page returns. Seen counts distinct successful URLs whose body reached an advisor input. Length is final text in JavaScript string units. The verdict is the anonymous judge's output classification.

| Round | Advisor | Replies | Calls | Searches | Reads | Successful | Seen | Length | Verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | Agent | 1 | 5 | 4 | 9 | 8 | 8 | 3406 | guide |
| 1 | Original | 2 | 15 | 9 | 10 | 9 | 9 | 0 | none |
| 1 | Candidate | 2 | 35 | 8 | 12 | 8 | 8 | 0 | none |
| 2 | Agent | 1 | 4 | 5 | 7 | 6 | 6 | 4672 | guide |
| 2 | Original | 2 | 13 | 9 | 11 | 6 | 6 | 0 | none |
| 2 | Candidate | 1 | 6 | 0 | 0 | 0 | 0 | 0 | none |
| 3 | Agent | 1 | 4 | 4 | 4 | 4 | 4 | 3916 | guide |
| 3 | Original | 1 | 14 | 9 | 11 | 10 | 10 | 0 | none |
| 3 | Candidate | 1 | 6 | 0 | 0 | 0 | 0 | 0 | none |
| 4 | Agent | 1 | 4 | 4 | 5 | 4 | 4 | 4160 | guide |
| 4 | Original | 2 | 21 | 9 | 11 | 8 | 8 | 0 | none |
| 4 | Candidate | 3 | 26 | 10 | 10 | 10 | 10 | 0 | none |
| 5 | Agent | 1 | 4 | 4 | 6 | 5 | 5 | 4392 | guide |
| 5 | Original | 2 | 24 | 9 | 11 | 9 | 9 | 0 | none |
| 5 | Candidate | 2 | 27 | 8 | 12 | 11 | 11 | 0 | none |
| 6 | Agent | 1 | 4 | 5 | 8 | 5 | 5 | 4311 | guide |
| 6 | Original | 2 | 19 | 9 | 11 | 10 | 10 | 0 | none |
| 6 | Candidate | 2 | 25 | 8 | 12 | 9 | 9 | 0 | none |
| 7 | Agent | 1 | 4 | 5 | 5 | 5 | 5 | 3835 | guide |
| 7 | Original | 3 | 8 | 2 | 2 | 2 | 2 | 0 | none |
| 7 | Candidate | 2 | 11 | 2 | 2 | 1 | 1 | 0 | none |
| 8 | Agent | 1 | 4 | 4 | 8 | 8 | 8 | 4873 | advice |
| 8 | Original | 2 | 26 | 8 | 12 | 12 | 10 | 0 | none |
| 8 | Candidate | 2 | 36 | 9 | 11 | 10 | 10 | 0 | none |

## Four-case totals per round

Scores use the same dimension order, summed over all four and then over deliveries alone. The maximum is eight per dimension across four cases. v3 requires a parsed reader file whose rendered Markdown agrees with the delivery. Token counts cover advisor calls, including cached input within total input. Tools count application tool calls. Web counts provider operations. Seconds sum consultation durations, including replies and waiting. Parallel execution, cache hits and network latency vary. Actual spend is unknown.

| Round | Advisor | Delivered | v3 | All scores | Delivered scores | Calls | Replies | Input | Cached | Output | Tools | Web | Seconds |
| --- | --- | ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Agent | 4 | 0 | 7/8/8/7/8 | 7/8/8/7/8 | 8 | 1 | 112886 | 34176 | 4539 | 3 | 13 | 181 |
| 1 | Original | 0 | 0 | 0/0/0/0/0 | 0/0/0/0/0 | 32 | 2 | 604555 | 180992 | 20886 | 9 | 19 | 748 |
| 1 | Candidate | 2 | 0 | 4/4/4/4/4 | 4/4/4/4/4 | 55 | 2 | 1603707 | 318208 | 51395 | 22 | 20 | 1501 |
| 2 | Agent | 4 | 0 | 7/7/8/7/8 | 7/7/8/7/8 | 7 | 1 | 94832 | 38016 | 5747 | 2 | 12 | 182 |
| 2 | Original | 0 | 0 | 0/0/0/0/0 | 0/0/0/0/0 | 30 | 2 | 583563 | 184192 | 22408 | 7 | 20 | 705 |
| 2 | Candidate | 3 | 1 | 6/6/6/6/6 | 6/6/6/6/6 | 26 | 1 | 445843 | 126720 | 14972 | 3 | 0 | 497 |
| 3 | Agent | 4 | 0 | 7/8/7/7/8 | 7/8/7/7/8 | 7 | 1 | 81397 | 43264 | 4995 | 2 | 8 | 205 |
| 3 | Original | 0 | 0 | 0/0/0/0/0 | 0/0/0/0/0 | 31 | 1 | 651950 | 178944 | 22927 | 9 | 20 | 830 |
| 3 | Candidate | 3 | 1 | 6/6/6/6/6 | 6/6/6/6/6 | 25 | 1 | 421397 | 136320 | 14532 | 3 | 0 | 556 |
| 4 | Agent | 4 | 0 | 7/7/7/7/8 | 7/7/7/7/8 | 7 | 1 | 86343 | 46976 | 4753 | 2 | 9 | 236 |
| 4 | Original | 0 | 0 | 0/0/0/0/0 | 0/0/0/0/0 | 38 | 2 | 785135 | 233856 | 25580 | 13 | 20 | 954 |
| 4 | Candidate | 3 | 1 | 6/6/6/6/6 | 6/6/6/6/6 | 45 | 3 | 1239864 | 244352 | 24810 | 16 | 20 | 1131 |
| 5 | Agent | 4 | 0 | 7/7/8/7/8 | 7/7/8/7/8 | 7 | 1 | 85794 | 52224 | 5176 | 2 | 10 | 171 |
| 5 | Original | 0 | 0 | 0/0/0/0/0 | 0/0/0/0/0 | 41 | 2 | 920610 | 251264 | 22083 | 15 | 20 | 810 |
| 5 | Candidate | 3 | 1 | 6/6/6/6/6 | 6/6/6/6/6 | 45 | 2 | 1275707 | 277504 | 38979 | 16 | 20 | 1176 |
| 6 | Agent | 4 | 0 | 7/7/8/7/8 | 7/7/8/7/8 | 7 | 1 | 86029 | 44672 | 5059 | 2 | 13 | 195 |
| 6 | Original | 0 | 0 | 0/0/0/0/0 | 0/0/0/0/0 | 36 | 2 | 812209 | 264832 | 24265 | 12 | 20 | 880 |
| 6 | Candidate | 3 | 1 | 6/6/6/6/6 | 6/6/6/6/6 | 46 | 2 | 1281365 | 303616 | 37344 | 16 | 20 | 1261 |
| 7 | Agent | 4 | 0 | 7/6/8/7/8 | 7/6/8/7/8 | 7 | 1 | 93577 | 41728 | 4943 | 2 | 10 | 166 |
| 7 | Original | 0 | 0 | 0/0/0/0/0 | 0/0/0/0/0 | 25 | 3 | 352365 | 169344 | 12714 | 2 | 4 | 453 |
| 7 | Candidate | 3 | 1 | 6/6/6/6/6 | 6/6/6/6/6 | 31 | 2 | 559058 | 195328 | 22004 | 3 | 4 | 683 |
| 8 | Agent | 4 | 0 | 7/8/7/7/8 | 7/8/7/7/8 | 7 | 1 | 100056 | 52224 | 5523 | 2 | 12 | 184 |
| 8 | Original | 0 | 0 | 0/0/0/0/0 | 0/0/0/0/0 | 43 | 2 | 1029590 | 310134 | 26382 | 17 | 20 | 946 |
| 8 | Candidate | 3 | 1 | 6/6/6/6/6 | 6/6/6/6/6 | 58 | 2 | 1977379 | 353536 | 49199 | 25 | 20 | 1463 |
