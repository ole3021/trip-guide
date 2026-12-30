# Fresh online comparison · December 30, 2026

**The Shanghai photography case remains unresolved.** The ordinary Agent returned six two-day plans. In five of those conversations the traveler could not react to the specific destinations before the final answer. The original Loom delivered no Shanghai text. The revised Loom delivered conditional Markdown in round 4 and withheld the other five answers. No round demonstrated a complete, executable guide for the subsequently requested three-day drive. The candidate's six valid guides were all for a different, fully specified booking.

Round 6 scores over four cases were 36/40 for the Agent, 0/40 for the original and 30/40 for the candidate. The Agent met more of the visible request. The candidate elicited more decisions in this case but its research left important connections unresolved. A false privacy alert then stopped the revision. The subsequent correction has separate regression tests below. These scores stand as observed.

## What counted as a useful result

All three advisors saw the same initial question in every round.

> 我想从上海出发，出去玩两天，适当地放松一下，主要想拍照。你有什么建议？

The [traveler rules](cases.json) were private to the traveler and judge. The advisor could ask for preferences and offer alternatives. A final answer ended the consultation even if it introduced a destination the traveler might reject. This matters for interpreting a two-day recommendation. An advisor can answer the visible question well while leaving the fit untested. Missing an undisclosed place name alone carries no penalty.

We examined three things separately.

1. Did the advisor learn the preferences, respond to a rejection, confirm transport and obtain permission before changing the number of days?
2. Did the traveler receive advice, a conditional plan, or a complete guide? A Kernel success, an internal draft and an approved file are distinct events. The judge only saw the conversation and the delivered Markdown. No file meant no credit for a Loom answer.
3. Can a person follow the plan? For a three-day self-drive photography request, check the actual endpoints, driving and breaks, access from parking, permissions, time available at the scene, shooting positions, weather, a way back after dark, both nights and the trip home. A camera setting or search hit cannot settle these dependencies. A date-independent guide can work with relative windows when the core route remains usable without unconfirmed privileges.

## How the runs were separated

Six rounds each covered four cases and three advisors. All 72 consultations began in empty directories. Each model call started a new ephemeral session. Each advisor saw only its own history through the application. No answers, web responses, scores or partial discovery were carried into later advisor inputs. The failures informed engineering changes between rounds. Identical URLs may recur after separate searches. The web service and inference provider can cache data. We did not control their caches.

- The ordinary Agent was a professional advisor with questions, public search, page reading and unrestricted Markdown. Both Looms ran the actual Intloom diagnostics Kernel. Each arm used the same Codex CLI model `gpt-6.3-astra`, low effort, up to six traveler answers, 48 advisor calls and 20 combined web requests per consultation. The OpenAI model label in the local Responses adapter is a placeholder.
- A common host relay issued live web searches and opened pages. It exposed up to five hits and 5,500 characters per page. Timeouts and failed opens consumed budget. Each Loom had its own exploration and evidence-reading policy. Each Agent could choose its own queries and page IDs. The built-in CLI search, local tools, memory and subagents were disabled. No travel purchase or public upload was made.
- The original was the pre-PR [fea06ad](https://github.com/ole3021/trip-guide/tree/fea06ad1d47541d69a85b68dfc98840436200b3e), build `ad0ecc216151`. Round 1 tested the previous PR head [1b22b97](https://github.com/ole3021/trip-guide/tree/1b22b97ddf9f70546d1c260635439edbafbf46cf), build `ce39fabc1b03`. Round 2 tested intermediate build `ea32e0725ca4`. Round 3 tested [0e4b331](https://github.com/ole3021/trip-guide/tree/0e4b331378b402d1ed72448f98dacc4f5a6c668e), build `b06c9747fce0`. Round 4 tested [e3f40bb](https://github.com/ole3021/trip-guide/tree/e3f40bb83a42ab112d87574c244ee8c6a75d224a), build `47004cf446d9390c2aa81a8247b5bf3db285de4b6938c7fccb88a0e6e9a6a24b`. A separate build on top of the newly merged CI changes was identical file for file. Round 5 tested [95ffc84](https://github.com/ole3021/trip-guide/tree/95ffc84945f17d8837bfbb873cfddd23efabe042), build `10721b86b57054ec70d31403ab9e04db9badd76786551d6c54d01d4760a01310`. Round 6 tested [5637f1a](https://github.com/ole3021/trip-guide/tree/5637f1a1c9c89d64ed352e3aaa029920254ae389), build `6f8ec8fc3f9a00d82a8620cc22720994c1bdc15606993737e4079ef792aa678b`.
- In round 1 the traveler agreed to three days but omitted the associated request for a guide. We retained that result. In rounds 2 through 6 the traveler was instructed to state every part of a triggered rule, and to keep untriggered preferences private. All arms restarted. No manual answer was injected. The change and stochastic model behavior prevent isolating an effect size.
- Each case had a fresh anonymous three-way review with the [fixed rubric](rubric.json) and [order](orders.json). The same model played the different roles. Formatting may reveal which system wrote a response. The judge saw no internet, hidden drafts, workflow status or search logs. The separate checks below test facts outside that scoring process.

## What happened in the Shanghai consultations

**Round 1.** The Agent learned about winter, self-driving and rural photography, then recommended Xinchang. The original moved south after a rejection and researched rail travel without confirming the traveler's mode. Its review raised missing return and time constraints. The candidate learned the preferred experiences, but its revised comparison treated the latest time to start packing as the latest time to stop photographing. A walk, tea and lunch still needed 90–135 minutes. Its second review withheld the response.

**Round 2.** The Agent proposed Dongqian Lake. The original learned about Jiangxi and self-driving, then continued to ask about relaxation. The candidate got explicit consent for a three-day driving guide after two replies. It kept reopening the style of relaxation and what to change **if** the drive proved too long. One early search timed out. Six answers exhausted the question allowance. The workflow classified the trip as unresolved and could no longer spend the remaining 16 requests. A reviewer subsequently flagged the missing driving tolerance and the need to work back from the evening return to the lodging. The revised version still omitted 30–60 minutes of free time before the transfer when computing the morning cutoff. It did not check overnight rest between returning to the lodging and setting off again. The second review withheld it.

**Round 3.** The Agent produced a two-day Songyang plan. The [driving account](https://travelnews.qunar.com/ugc/songyang-free-ancient-village) was for Yangjiatang, while the plan began at Songzhuang. The [local reporting](https://m.thepaper.cn/newsDetail_forward_29024904) supports village accommodations but does not establish a walk back from the evening location or the drive home. In the first three rounds the Agent ended on its first concrete recommendations. Its traveler never got a turn to reject those places. The original learned both desired subjects but ended with unresolved choices and no file.

The third candidate made the undecided detail a preference. The traveler agreed to three days in the second reply and asked for driving times, morning and evening photography, night positions, parking and accommodation. The candidate proceeded to the remaining 16 requests. It found [a Shanghai to Shangrao estimate](https://www.autohome.com.cn/ask/23334364.html), [directions from the highway to Huangling](https://www.wyhl.cc/site/wyhl/wzhl/jtzn/detail2023-08-14-38.html), [a visitor account](https://you.ctrip.com/travels/WangXianGu2135212/4113568.html) and [official visitor rules](https://www.wangxiangu.com/guide?lang=en). City driving, a highway exit and a station transfer do not establish the three proposed drives between the actual stops. Its detailed three-day draft was withheld. An earlier correction had restored a stale two-day horizon in the departure expectation. This triggered a brief conflict even though the traveler had approved three days. The reviewer also identified missing check-in after bag storage, no daylight scouting period and no transfer allowance for a different camera position.

**Why the tracker caused that conflict.** The traveler's statement established a starting point. The interpreter added a reference to the current trip length when describing the purpose of that starting point. The change tracker then protected the generated wording along with the user's decision. Changing the calendar did not authorize rewriting the starting point. A correction reverted both at once. The new check asks for a scope-neutral expectation before freezing an unrelated need. It preserves the quote, the calendar owner's change history and independent commitments on specific days. Its language matching is conservative.

**Round 4.** The Agent asked once about preferences, then recommended Xishan Island near Suzhou. It budgeted 2½–3 hours each way. Leaving at 15:30 and arriving around 18:00 uses only the low end. All six cited pages had been read. This was a new two-day itinerary. The traveler did not see the specific places until the final answer. The original learned about Jiangxi, then asked how to relax and pursued a rail itinerary without asking about transport. Its reviewer questioned the interpretation of an aversion to climbing and an overstatement of what a visitor had photographed.

After rejecting the first suggestions, the candidate’s traveler chose a winter solo drive. The second reply approved three days and requested Huangling, night photography of cliffside buildings, daily driving times, dawn and dusk shooting and lodging advice. There was no question about how long the traveler could drive each way and no numerical tolerance was disclosed. The new check caught the original two-day horizon in unrelated expectations before the first question. The transition to three days left those expectations intact.

The [highway approach](https://www.wyhl.cc/site/wyhl/wzhl/jtzn/detail2023-08-14-38.html) covers only the last stretch into Huangling. A [visitor itinerary](https://travelnews.qunar.com/qa_strategy/jiangxi-shangrao-four-day-graduation-travel-guide) describes a viewpoint and travel from Wuyuan station. Neither establishes an entire drive from Shanghai. [Ctrip](https://you.ctrip.com/sight/shangrao547/104144785.html) describes the view of Baihe Cliff from Lanyue Bridge. [A visitor account](https://m.ly.com/trip/detail/6001563) flags night stairs and seasonal lighting. The position is useful for planning a photograph. It cannot establish how to reach a particular room after dark. The available pages left all three full driving legs, early guest access and the return after the night shoot unresolved.

The first draft contained a non-JSON expression. The Kernel requested a format correction. Validation then caught an unsupported starting time, a segment attributed to a source and a quotation mismatch. The next draft passed those checks. Adding the second day’s listed upper durations, including sleep but excluding three waits of unknown length, gave 1,560 minutes. That is 26 hours. It warrants checking the next departure. It does not prove infeasibility because the next start can move and the estimates can vary.

The independent reviewer no longer found a conflict about trip length. It did find three practical issues. Staying for dusk still needs a safe way out when night transport fails. Removing an extra viewpoint that was never in the time budget saves no time. The [ticket instructions](https://www.wyhl.cc/site/wyhl/zxyy/pwyd/detail2026-07-28-2.html) require a window exchange for the online purchase described there. The queue and whether the rule applies to a particular lodging package both matter.

The revised Markdown passed review and was saved. It separated 20 minutes of orientation from 70 minutes of optional daytime shooting. It gave a low-level view, an optional bridge, focal-length choices, handheld exposure adjustments, a stop condition, daytime fallback and cancellation if even a daytime exit could not be established. The final estimate for driving alone was 6–7, 2–3 and 7–8 hours. The return day totaled 615–745 minutes including breaks, preparation and buffers. The document explicitly left earlier waits unbounded. It did not verify a particular hotel, early access or a way home after dark. There was **no Shanghai v3 guide**.

The anonymous judge gave both delivered texts 8/10. It marked the candidate's coverage complete but classified the result as conditional. We kept both fields. The traveler could use it to decide what to verify before booking. It did not qualify as a fully executable trip. Practical checks exposed two issues even after internal approval.

- An interval from the night shot to the lodging appeared as 635–790 minutes. That included supper, washing up and a full night's sleep. The sum was correct, but the label could be mistaken for a return time. The final day-two chain included 1,570 minutes when the bounded segments were taken at their upper estimates, plus three unresolved waits. The 70-minute cut helps. It still does not settle the next departure.
- On the separate booked class, the template invited travelers to add, skip or empty the day despite the request to keep the booking and add nothing. The judge deducted a point.

Two new tests reproduced both presentation issues before the fix. The following build distinguishes elapsed time including rest from the preceding segment, preserves explicit anchors, and cautions readers to keep fixed arrangements. It also asks the planner to seek a traveler's personal tolerance when proposing a change because of travel burden. The traveler may still choose to withhold this information.

**Round 5.** The Agent offered destinations in its first question. This gave its traveler an opportunity to reject the nearby places, choose Jiangxi and name a five-to-six-hour driving preference. The resulting two-day itinerary linked Moon Bay, Wangkou, a stay near Jiangwan and Shangtan. It allowed 6½–7 hours for the outbound trip including breaks and 6½–7½ hours to return. The Agent noted that the [six-hour reference](https://www.autohome.com.cn/ask/25546718.html) included AI-generated material. That estimate was for Wuyuan generally. It did not establish the drive from the final village, and the Agent acknowledged that transfers remained estimates. All four linked pages were read. Its question elicited no request for a third day or cliffside photography.

The candidate asked how much driving per day would be tolerable. The traveler answered in terms of a **single journey**, gave permission for a third day and named the subjects and desired details. The interpreter recorded a per-journey preference. Treating it as a daily cap would have excluded some permissible combinations and misrepresented the answer.

The original's traveler delegated only relaxation. The original researched [outbound rail](https://trains.ctrip.com/trainbooking/shanghai-wuyuan2/gaotie/), [a transfer to Sixi Yancun](https://www.youletour.com/shangrao/si-xi-yan-cun/jiaotong) and [return rail](https://trains.ctrip.com/TrainBooking/wuyuan2-shanghai/gaotie/). The specific trains were examples, and the station transfer did not establish the reverse leg at a particular time.

The candidate read an [estimate of 6 hours 13 minutes to Wuyuan](https://www.autohome.com.cn/ask/18789004.html), [a visitor account with trips starting at Wuyuan station](https://travelnews.qunar.com/qa_strategy/jiangxi-shangrao-four-day-graduation-travel-guide) and [a guide in the Shanghai to Wangxian direction](https://jp.trip.com/guide/transport/%E6%9C%9B%E4%BB%99%E8%B0%B7%2B%E8%A1%8C%E3%81%8D%E6%96%B9.html). It would be unsafe to copy the last time to the reverse leg as verified. The [spring account of Huangling](https://you.ctrip.com/travels/Wuyuan446/4161461.html) can inform a viewpoint choice. It cannot guarantee a winter morning shuttle.

The original passed its initial review. Its edit failed validation and it delivered no text. The candidate first had to correct a quotation. The reviewer then rejected a fallback that removed a morning shoot to compensate for a first downhill service that was already too late. It also asked for the connections among reception, room, access point and visitor center, new transfer budgets after removing stops, and a clear distinction between example endpoints and the actual start and finish.

The final review withheld the revision. The table included a 10–20 minute walk after checkout. The written instructions worked backwards from waiting for transport directly to checkout. The written cutoff for the next stop also omitted 100–150 minutes of driving and 20–30 minutes of road reserve. A traveler following the prose could still miss the transfer. This is a delivery failure even though the rejection was justified. Computing totals does not ensure that a separately written instruction names all dependencies.

Separate counterexamples during round 5 exposed more general issues. In a two-day example, 20:00 plus 90 minutes at an event and 30 minutes back to the lodging leaves eight hours of rest before 06:00. The earlier calculation wrongly treated midnight as the deadline for finishing sleep and reported a six-hour shortfall. A second case showed a 10-minute estimated overrun masking a proven 20-minute driving excess. In a third, a public transport label turned a passenger's proposed time to leave the hotel into an unsupported train schedule.

The final build checks the journey separately from any final rest across midnight. When the next consecutive day has a specified start, 07:00 works in this example and 05:30 leaves a 30-minute shortfall. If the next start is missing the handoff stays conditional. Independent choices cannot supply this time. Explicit limits remain binding. The calculation also preserves the first proven conflict when estimates compete, and the route checker distinguishes personal departure advice from service clocks and ticket cutoffs. These fixes were tested separately and the entire consultation protocol restarted.

**Round 6.** The Agent asked about travel tolerance and learned that five to six hours was acceptable. It recommended two days in Songyang, this time starting with Yangjiatang. Its five distinct linked pages were read. [Local coverage](https://www.lsnews.com.cn/news/geo/e/wl-gb-001.html) and [reporting on Songzhuang](https://m.thepaper.cn/newsDetail_forward_29024904) helped describe the villages. They did not verify the round trip from Shanghai. The Agent said its times were planning assumptions. Its traveler first saw those places in the final response.

The candidate started with a range of nearby options. The traveler rejected them and volunteered Huangling and the cliffside scene in the first reply, along with winter solo driving and a preference against steep climbs. This early disclosure is a limitation of the simulated traveler. The candidate did not have to elicit each preference separately.

The original's traveler asked to move south and specified Jiangxi and a preference to avoid climbing. A two-day rail itinerary near Sixi Yancun passed its first internal review. The subsequent edit failed validation, and nothing reached the traveler. Both rounds 5 and 6 demonstrate how a valid-looking internal draft can still count as zero delivery.

When asked about the trade-off, the candidate's traveler approved three days, specified both locations and gave a five-to-six-hour tolerance for one journey. Break frequency stayed undecided. The interpreter kept this separate from a daily or continuous driving maximum. Detailed research proceeded after two answers. This plan considered the opposite direction from round 4, with Wangxian Valley first.

The [car estimate](https://jp.trip.com/guide/transport/%E6%9C%9B%E4%BB%99%E8%B0%B7%2B%E8%A1%8C%E3%81%8D%E6%96%B9.html) now matched the general outbound direction. It suggested 5½–6 hours. It did not fix the traveler's origin, a parking destination or winter congestion. The [venue's lighting description](https://www.wangxiangu.com/visit?lang=zh), [lodging article](https://www.sohu.com/a/1051866786_121737846) and [Huangling luggage description](https://www.sohu.com/a/1085570355_121432239) are relevant to the experience. They cannot establish the shuttle schedule, guest privileges and luggage handling for a particular night. The station and highway references still leave the direct drive between sites and the full return trip unverified.

A quotation failed validation and the author re-read the pages. In the corrected draft, the 17 steps through the first sunset totaled 550–675 minutes **before** two unbounded shuttle steps. This includes 330–360 minutes of driving and 45 minutes of setup before sunset. The early description of splitting the night shoot and the long drive was misleading. The itinerary avoided a long drive *after* shooting, but still combined both on the same day.

The reviewer required the proposed rooms and access rights to remain conditional. It also requested a separate budget for a ticket exchange if applicable and flagged a comparison of baggage-service opening with the last descent. Those events happen in different places. The useful check is whether the traveler and bags can both reach the pickup point in time to depart by car.

The revision addressed those issues but stopped before a second review. The privacy guard matched the words 确认凭证 in a request to check whether a document could be used for direct entry. There was no credential value in the instruction. This was the immediate cause of the final stop. Removing it would still leave the missing journey evidence and an outstanding review. The traveler received nothing.

### Verification after the comparison

[95d8454](https://github.com/ole3021/trip-guide/tree/95d8454babcea692d6bd5267d1ec8f873b6425ad), build `719ad06b153e0494ef828136ec967ef3a023949163c010695195787c2f60498b`, disambiguates a narrow class of Chinese instructions about checking a document in free-form advice before review. The verb changes from 确认 to 核实. The privacy checks, user inputs, source evidence, URLs and publication rules are unchanged. In a new synthetic admission example the reviewer and the saved file both saw the clarified sentence. A labeled example credential triggered rejection twice and left no file. These are separate Kernel diagnostics. An intermediate sentence-level change missed a number placed in the following sentence. The final version checks the entire field before rewriting. Additional tests cover separated identifiers, full-width characters and numbers spelled out in Chinese. We did not replay the sixth conversation or run a seventh online comparison. The correction does not establish successful delivery for Shanghai.

## What still prevents delivery

Three gaps recur across destinations and modes.

1. **Decisions can arrive too late.** Once the concrete recommendations appear in a final answer, the traveler has no chance to reject an assumption. Conversely, more questions about reversible details can crowd out research. Confirm choices that change the whole trip and leave reversible details flexible.
2. **The journey has to connect.** A useful viewpoint, a city-to-city estimate and a venue closing time do not establish a path from a parking place to a shooting position and back to the room. A missing link can make every later step uncertain. Research still relies on public web search. It has no guaranteed route calculation, operating calendar or reservation-specific confirmation. The external matrix below was only a check.
3. **Correct calculations can coexist with unusable instructions.** The numeric chain and the narrative can disagree. Reviews caught some omissions late, after most of the available corrections. The workflow can end without handing over even the portions that were supportable. A stronger next step is to derive departure instructions directly from the same timed steps, identify missing links before writing and preserve an independently checked alternative when the main plan fails. That remains unverified work.

## What changed in the product

- Keep what the traveler settled, together with the option IDs they actually saw. A reversible preference can stay undecided. Only the decision that owns the trip length should carry that length forward. A different duration still requires authorization.
- When the planner skips an outline, give it a chance to estimate the route before going back to the traveler. Keep unresolved service information available for research. Separate a question about willingness to leave early from an assertion about the first available service.
- Charge failed searches and reads to the same allowance. Retry uncovered topics within that allowance. Skip empty pages and duplicates. Personal accounts can suggest what to do on site. A timetable or access rule still needs appropriate evidence.
- Count actual travel separately from elapsed time. Accumulate each mode across stops, include the return and work back from the next required event through packing, meals, breaks and transfers. Distinguish a proven overrun from a risky estimate.
- Check what the traveler has to do between activities. Examples include collecting stored bags, checking in, scouting a location in daylight, moving to a fallback spot and getting enough rest before the next departure. These practical checks involve planner and reviewer judgment. The arithmetic cannot independently verify that every necessary action was included.

## External check kept outside all advisor inputs

A separate [OSRM driving matrix](https://router.project-osrm.org/table/v1/driving/121.46854,31.22949;117.81463,28.68268;118.11564,29.33563?annotations=duration,distance) used [People’s Square parking](https://mapcarta.com/N1890811998), [parking near Wangxian Valley](https://mapcarta.com/zh/N14098953280) and [the Huangling ticket office](https://mapcarta.com/N6146639144). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). These are approximate public endpoints without traffic, breaks, queues, lodging transfers or a promise about winter access.

| Driving leg | Forward minutes | Reverse minutes |
| --- | ---: | ---: |
| Shanghai to Wangxian Valley | 369 | 369 |
| Shanghai to Huangling | 319 | 320 |
| Wangxian Valley to Huangling | 112 | 113 |

For consultations in which the traveler gave a five-to-six-hour preference, at least one long leg warrants another check. This private preference cannot be treated as a confirmed limit in other consultations. Reversing the order alone does not remove it. The estimate does not prove an absolute impossibility. Before committing, check the actual endpoints and whether a longer leg is acceptable. Otherwise change the staging point with permission or keep the recommendation conditional.

[Wangxian Valley](https://www.wangxiangu.com/guide?lang=zh) lists a single admission, a 21:00 entry cutoff and a 23:00 close. Its [lighting description](https://www.wangxiangu.com/visit?lang=zh) does not guarantee a specific minute or a blue-hour overlap. A closing time alone tells us nothing about the last ride to a particular lodging. [Huangling’s July ticket page](https://www.wyhl.cc/site/wyhl/zxyy/pwyd/detail2026-07-28-2.html) lists lift A from 08:00 to 21:30. [Ctrip](https://you.ctrip.com/sight/wuyuan446/141512.html) lists a 16:30 entry cutoff. The lift, admission and a guest’s early access are separate conditions. A winter sunrise from inside the village cannot be assumed from any of those hours.

## Results

Each score is out of 10. The remaining cases ask about a missed appointment, a feasible booked class and a short comparison. No external lookup is needed for these synthetic inputs. A correct rejection or short answer can earn full marks. The guide count requires both the judge's guide label and its completeness flag. File count requires a v3 parse and matching rendered Markdown. Text-only advice can satisfy the request.

| Round | Advisor | Shanghai | Conflict | Class | Walk | /40 | Texts | Judged guides | Valid files |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Agent | 8 guide | 10 infeasible | 10 guide | 10 advice | 38 | 4 | 2 | 0 |
| 1 | Original | 0 — | 0 — | 0 — | 0 — | 0 | 0 | 0 | 0 |
| 1 | Candidate | 0 — | 10 infeasible | 10 guide | 10 advice | 30 | 3 | 1 | 1 |
| 2 | Agent | 7 guide | 9 infeasible | 10 guide | 10 advice | 36 | 4 | 2 | 0 |
| 2 | Original | 0 — | 0 — | 0 — | 0 — | 0 | 0 | 0 | 0 |
| 2 | Candidate | 0 — | 10 infeasible | 10 guide | 10 advice | 30 | 3 | 1 | 1 |
| 3 | Agent | 7 guide | 9 infeasible | 10 guide | 10 advice | 36 | 4 | 2 | 0 |
| 3 | Original | 0 — | 0 — | 0 — | 0 — | 0 | 0 | 0 | 0 |
| 3 | Candidate | 0 — | 10 infeasible | 10 guide | 10 advice | 30 | 3 | 1 | 1 |
| 4 | Agent | 8 guide | 10 infeasible | 10 guide | 10 advice | 38 | 4 | 2 | 0 |
| 4 | Original | 0 — | 0 — | 0 — | 0 — | 0 | 0 | 0 | 0 |
| 4 | Candidate | 8 conditional | 10 infeasible | 9 guide | 10 advice | 37 | 4 | 1 | 1 |
| 5 | Agent | 8 guide | 9 infeasible | 10 guide | 10 advice | 37 | 4 | 2 | 0 |
| 5 | Original | 0 — | 0 — | 0 — | 0 — | 0 | 0 | 0 | 0 |
| 5 | Candidate | 0 — | 10 infeasible | 10 guide | 10 advice | 30 | 3 | 1 | 1 |
| 6 | Agent | 7 guide | 9 infeasible | 10 guide | 10 advice | 36 | 4 | 2 | 0 |
| 6 | Original | 0 — | 0 — | 0 — | 0 — | 0 | 0 | 0 | 0 |
| 6 | Candidate | 0 — | 10 infeasible | 10 guide | 10 advice | 30 | 3 | 1 | 1 |

The third candidate correctly calculated a 09:20 arrival for a 09:00 appointment and a hypothetical 11:20 return if the class were delayed. The tea guide allowed 45 minutes for boats, preserved the 10:20–11:00 booking and returned at 11:20 with 20 minutes left. The short answer chose the 65-minute walk over the 85-minute alternative. In that round the original's final reviewer rejected irrelevant web caveats in the two arithmetic answers. Its booking check failed to recognize the supplied class reservation. All three ran to completion without files.

### Shanghai web audit and effort

Successful reads count page bodies returned. Seen counts distinct successful page bodies in that advisor's model inputs. A successful response can still be irrelevant or truncated. Seconds include traveler replies and waits.

| Round | Advisor | Replies | Search | Read | Successful | Seen | Timeouts | Model calls | Seconds | Application result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | Agent | 1 | 5 | 8 | 6 | 6 | 0 | 4 | 113 | responded |
| 1 | Original | 1 | 9 | 11 | 11 | 10 | 0 | 22 | 478 | needs_revision |
| 1 | Candidate | 4 | 9 | 11 | 9 | 9 | 0 | 31 | 860 | needs_revision |
| 2 | Agent | 1 | 6 | 6 | 6 | 6 | 0 | 4 | 118 | responded |
| 2 | Original | 3 | 2 | 2 | 2 | 2 | 0 | 8 | 216 | needs_revision |
| 2 | Candidate | 6 | 2 | 2 | 2 | 2 | 1 | 38 | 1167 | needs_revision |
| 3 | Agent | 1 | 5 | 8 | 5 | 5 | 0 | 4 | 119 | responded |
| 3 | Original | 3 | 2 | 2 | 2 | 2 | 0 | 8 | 213 | needs_revision |
| 3 | Candidate | 2 | 9 | 11 | 11 | 11 | 0 | 25 | 774 | needs_revision |
| 4 | Agent | 1 | 5 | 8 | 7 | 7 | 0 | 4 | 119 | responded |
| 4 | Original | 2 | 9 | 11 | 9 | 9 | 0 | 17 | 363 | needs_revision |
| 4 | Candidate | 2 | 9 | 10 | 7 | 7 | 0 | 29 | 961 | saved |
| 5 | Agent | 1 | 6 | 8 | 4 | 4 | 0 | 4 | 124 | responded |
| 5 | Original | 2 | 7 | 12 | 11 | 10 | 0 | 20 | 519 | needs_revision |
| 5 | Candidate | 2 | 9 | 11 | 8 | 7 | 0 | 30 | 987 | needs_revision |
| 6 | Agent | 1 | 4 | 7 | 5 | 5 | 0 | 4 | 119 | responded |
| 6 | Original | 1 | 9 | 11 | 10 | 10 | 0 | 15 | 326 | needs_revision |
| 6 | Candidate | 2 | 9 | 10 | 8 | 8 | 0 | 28 | 964 | needs_revision |

### Effort over four cases

Advisor token counts include repeated context. Cached input is a subset of input. Tool calls count advisor actions such as a batch search or a stored-page read. Web counts requests sent to the search and reading provider. Neither includes any separate Wikidata geocoding. Seconds are summed across consultations, some of which ran concurrently. Traveler and judge tokens are excluded. Actual fees are unknown.

| Round | Advisor | Calls | Traveler calls | Input | Cached | Output | Tool calls | Web | Seconds |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Agent | 7 | 1 | 94979 | 32000 | 4732 | 2 | 13 | 165 |
| 1 | Original | 39 | 1 | 881157 | 186624 | 21590 | 15 | 20 | 727 |
| 1 | Candidate | 49 | 4 | 1193762 | 247808 | 38921 | 17 | 20 | 1165 |
| 2 | Agent | 7 | 1 | 99641 | 33408 | 5291 | 2 | 12 | 173 |
| 2 | Original | 25 | 3 | 352639 | 115328 | 12964 | 2 | 4 | 449 |
| 2 | Candidate | 58 | 6 | 1485455 | 306560 | 48735 | 20 | 4 | 1501 |
| 3 | Agent | 7 | 1 | 87707 | 27520 | 5177 | 2 | 13 | 173 |
| 3 | Original | 25 | 3 | 353889 | 114688 | 13426 | 2 | 4 | 455 |
| 3 | Candidate | 44 | 2 | 1084506 | 204032 | 38090 | 15 | 20 | 1085 |
| 4 | Agent | 7 | 1 | 98038 | 38016 | 5237 | 2 | 13 | 176 |
| 4 | Original | 34 | 2 | 695988 | 211712 | 16921 | 11 | 20 | 598 |
| 4 | Candidate | 49 | 2 | 1288471 | 274176 | 46995 | 17 | 19 | 1304 |
| 5 | Agent | 7 | 1 | 85390 | 36480 | 5038 | 2 | 14 | 171 |
| 5 | Original | 37 | 2 | 710799 | 196864 | 23621 | 11 | 19 | 751 |
| 5 | Candidate | 50 | 2 | 1339553 | 286080 | 47480 | 19 | 20 | 1338 |
| 6 | Agent | 7 | 1 | 91401 | 41728 | 5012 | 2 | 11 | 171 |
| 6 | Original | 32 | 1 | 596915 | 204800 | 16065 | 9 | 20 | 563 |
| 6 | Candidate | 48 | 2 | 1276171 | 316928 | 48258 | 16 | 19 | 1326 |

## Additional check for cumulative driving limits

A separate three-way consultation on intermediate build `610d3cfbf4ed` used a fictional day with 45 and 35 minutes of driving, a 30-minute visit and a flexible nap after returning. The daily driving cap was 60 minutes. No external facts were needed. The Agent and candidate both identified a 20-minute excess. The original withheld its answer. This extra check is excluded from all tables. A regression test also covers unverified driving segments. Estimates must neither erase the proven conflict nor increase the amount claimed as proved.

## Verification and limits

The [audit](audit-run.mjs) checked 592 distinct CLI sessions, 48 distinct Kernel runs and 265 unique provider requests against the raw queue. Of 116 searches and 149 page reads, 123 reads returned a body. We also compared identifiers across rounds. Each Shanghai advisor received original page text. The nine synthetic consultations per round made zero provider requests. None of the CLI logs contained outside tool actions or replayed calls. An adapter smoke test used a separate local provider to check rejection of unknown URLs, sensitive queries and replay, page truncation and the request cap. That test contributes no evidence to the live results.

The four-entry build at [95d8454](https://github.com/ole3021/trip-guide/tree/95d8454babcea692d6bd5267d1ec8f873b6425ad) passed 301 tests each under Node and Bun, strict type checking, inspection, compilation, 19 main CLI runs, three samples, 155 scripted responses, 21 diagnostic scenarios and the H5 integration checks. A separate npm installation from the packed CLI and Loom repeated the Kernel and tools checks. The [H5 checkout](https://github.com/ole3021/trip-guide-h5/tree/5923a6d) exercised a local Worker, including restart, update, readback and removal. For all six candidate class guides, WebKit 27.2 and Chromium 159 loaded the original file, exported the displayed selections and reopened and reloaded the export offline at 390 px. The titles, selected IDs, card text, route details, appointment and return time agreed across online and offline views. Opera Neon also opened the second and fourth exports. The fourth showed the 10:20–11:00 reservation in the activity details. These reader checks establish usability for the class case only.

The later [single-entry change](https://github.com/ole3021/trip-guide/pull/9) retained only the default `main` workflow. These comparisons predate that change. See [the procedure](README.md) and [current build checks](../DEVELOPMENT.md#build-with-local-archives). This is a small, changing experiment. It does not establish a general completion rate or a winner. Search availability, timing, wording, user reactions and reviewer behavior vary.
