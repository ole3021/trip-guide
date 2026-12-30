# Trip Guide

Turn a travel idea or an existing itinerary into a guide you can keep on your device. Each activity explains why to go, what to do when you arrive and which details still need checking. You can choose a different activity or leave a day empty.

[Read the three-day Suzhou example in Chinese](examples/suzhou.md) · [Build and verify Trip Guide 0.1.0](DEVELOPMENT.md)

## Try the offline example

With Intloom 0.9.0 and a local build, choose **Explore Suzhou offline**. In these commands, `./dist` is the path to the Loom Build. Use an existing working directory. When the CLI is installed locally, use `./node_modules/.bin/intloom` in place of `intloom`.

```sh
intloom run ./dist --entry sample --work-dir .
```

This Chinese example follows three days in Suzhou, June 5–7, 2026. It uses saved historical references, a **simulated** museum reservation and a separately announced performance. No model, network connection or booking is involved.

Friday's boat trip remains a possibility to check. The saved source cannot establish that evening's departures. On Saturday, you can listen to Suzhou Pingtan or explore the exhibition at the same address. The exhibition has its own admission rules. A quiet tea break is listed once and works in place of either the performance or the afternoon photo walk. You can also add it separately.

## Plan your own trip

Choose **Plan a trip**. This operation requires a configured default model. Model and public web providers may charge for requests. A Run can ask you to choose between ideas, confirm what to keep or resolve a consequential conflict. When several important experiences are open, you can choose a direction for each in one reply. Combine suggestions, reject them all or ask Trip Guide to choose. Mention bookings that only matter as background and say which commitments belong in the guide.

```sh
intloom run ./dist --entry main --work-dir . --prompt '苏州三天，想拍街景、听评弹，下午走慢一点。'
intloom run ./dist --entry main --work-dir . --file ./plans.md
intloom run ./dist --entry main --work-dir . --file ./ideas.txt --prompt '保留已订项目，补几个下雨时的备选。'
```

If you only want ideas, ask for a comparison. You can rule out the entire first set, explain why or change one decision while keeping the others. For example, “这些地方去过了。只考虑自驾，还是两天。” If two days would mean losing a key experience, Trip Guide can offer a shorter route and ask whether another day is possible. A clear comparison or a specific question can finish without an interview.

When you have answered enough, enter `/stop` to request conditional advice with checks and next steps. The Run can collect up to six replies. It considers the last reply before deciding whether a guide is possible. A conditional answer stays local as Markdown. It cannot be published automatically or teach a new preference.

A missing public fact can still be researched after you choose a direction. If an important condition remains unverified, a day-by-day answer can show a trial route, its time budget and what to do if the condition fails. When you see an unknown upper bound, allow for more time before making a commitment. The trial stays in Markdown. Only a full guide gives you a route to edit in the reader.

Use UTF-8 files ending in `.txt`, `.md` or `.markdown`. Keep the prompt and notes together within 48,000 characters. Give a departure area only if it matters. Include dates and fixed entry windows when you know them. Ask for exact times where they help, or a simple list grouped by day or area. Even an untimed list has a suggested order you can ignore. Headings, reminders and the example are in Chinese.

If the dates are open, ask for a route by day, for example “苏州玩两天，日期未定。第一天下午才到，第二天最多走半小时。” The headings use numbered days. Daily time and walking limits apply separately. Say whether a limit covers the whole journey, including the return, or just time on site. Check the calendar and any performances when your dates are firm. You can still request a free list of independent ideas.

When copying a reservation, keep the venue, date and entry time together. Include the year if you know it. Use a numbered day for an undated trip. For example, “第二天已预约摄影课，上午9点入场” keeps that time on day two. For a change to one of several bookings, name the affected activity again. Omit reservation codes and identity documents.

The built-in web service uses Tavily when the Kernel starts with `TAVILY_API_KEY`. If it is running already, check `intloom runs --active` and restart the Kernel when idle. Keep the key in the startup environment and out of prompts, files and `--env`. Web access is optional.

The planner decides when to search and which conditions need another lookup. It can use up to four search and page requests across all rounds of exploration, within a shared allowance of 20 for the Run. It can also skip research. When public information is missing, check the reminders in the guide or answer before relying on it. Extra tool rounds can increase model usage, especially with short sources.

Leave out identities, booking numbers, credentials, private links and home addresses. The model receives the planning material, including file contents after basic filtering, a source index and selected page text on demand. The web provider receives search terms and page URLs. The local Run retains its history and source material. Automatic filtering cannot recognize every sensitive detail.

Trip Guide keeps your constraints, preferences, choices, delegated decisions and open questions distinct. A separate reviewer checks the plan against your original request, actual replies and cited pages. A plan can be corrected once before review and revised once after review. A guide editor can then improve the wording. Changed text goes back for review, while the route, bookings and cited facts stay locked. If the editor cannot preserve those details, Trip Guide discards the edit and can save the independently approved original. Check the delivered files before sharing.

## Find places on a map

The guide can include approximate landmark coordinates and source credits. With web research and no local place file, Trip Guide can look up public names in Wikidata without an API key. It sends only city and landmark names found together on an already read public page, then Wikidata item IDs. A failed or ambiguous lookup leaves the directions intact. No map service is needed to read the files.

For mainland China, a known international coordinate can also supply an approximate Chinese display coordinate through a local calculation. The guide marks converted values separately. Outside mainland China, the international coordinate is preferred. Use only coordinates compatible with your map.

### Use local data instead

You can attach local `.places.json` files with public landmarks, one per city. This disables Wikidata lookups for the entire Run. Include the city in your trip request. The [file format and example](DEVELOPMENT.md#offline-locations) describe how to prepare the file. Supply only coordinates you have permission to copy into a guide.

```sh
intloom run ./dist --entry main --work-dir . --prompt '苏州一天，去苏州博物馆本馆。' --file ./suzhou.places.json
```

Location matching runs locally at delivery and requires no map account or network requests. Keep the files available until the Run finishes. The model and public web service do not receive their paths or contents. The guide includes matched landmarks, coordinates and source credits. The attachment path can appear in local Run history.

Look for **地图参考** in the Markdown. A point represents an area around the named landmark. Follow the written instructions and signs for entrances, meeting places and photo positions. Without a clear match, your guide keeps the directions and omits the point. The offline example uses its own saved references.

## Use preferences across trips

Learning starts **off**. To opt in once, choose **Manage local preferences** with `enable`. This operation runs locally without a model. You can plan normally without enabling it.

```sh
intloom run ./dist --entry preferences --work-dir . --prompt show
intloom run ./dist --entry preferences --work-dir . --prompt enable
intloom run ./dist --entry main --work-dir . --prompt '以后喝茶都优先选安静的地方。这次想在平江路喝茶。'
intloom run ./dist --entry main --work-dir . --prompt '/private 帮朋友安排苏州一天。'
```

After enabling, describe what matters in the planning prompt or in replies to planning questions. A clear standing request can take effect on the next trip. A voluntary choice needs two separate successful Runs to become a weaker suggestion. Weak choices expire after 90 days without reinforcement. Attachments and a simple “option two” do not teach preferences. No separate interview is needed.

Your current goals take priority. For example, when resting, check whether you can sit undisturbed. When asking about separate orders, compare serving sizes and unit prices. Only a request for a song calls for checking how to choose one. A suggested service still needs confirmation.

Use the following prompts with `--entry preferences`. Run `show` to see the available keys, each saved choice, its basis and its latest date.

| Prompt | Effect |
| --- | --- |
| `replace quiet menu` | Correct a saved quiet tea preference to an interest in tea menus. |
| `forget menu` | Remove that preference. |
| `disable` | Stop using and learning preferences. Keep the saved choices until cleared. |
| `clear` | Erase all choices. The switch keeps its current setting. |

The ten supported topics cover a relaxed pace, local dishes, exhibition guides, performance synopses, photography angles and five tea house decisions (quiet seats, longer stays, total cost, menus and song requests). Recognition uses a limited set of mostly Chinese expressions. Ambiguous replies can be missed or misread. Check `show` after a change. Include `/private` in the prompt or any reply to skip learning and automatic publication. Use it from the start to avoid using saved preferences in earlier suggestions. A later opt-out cannot retract earlier requests. The offline example always skips.

The local Loom Store is shared across working directories for the same local build path and data directory. It does not identify individual travelers. It retains choice codes, evidence categories, dates and short markers for duplicate and stale updates. A relevant public topic may reach the configured model and public search provider. Clearing choices affects future Runs. It cannot retract earlier provider requests, delete Run history or alter saved guides. On a shared computer, keep learning off or use separate data directories.

## Share a guide online

Online sharing starts **off**. To publish automatically, choose **Manage online guides** once and supply the HTTPS origin of a Trip Guide H5 service you trust. Replace the example origin below. The optional time zone should match your destination.

```sh
intloom run ./dist --work-dir . --entry online --prompt 'enable https://guides.example.org Asia/Shanghai'
intloom run ./dist --work-dir . --entry main --prompt '杭州湖边摄影两天，日期未定。'
```

**Anyone with the link can view the entire guide**, including alternatives, dates, retained visits, place details, map credits and sources. Avoid identifying details in your request. Filtering can miss personal information in ordinary text. For a sensitive trip, start the prompt with `/private` to skip automatic sharing and preference learning. You can inspect the files before using `publish` manually.

A full guide is saved to disk first. Publication sends the checked version 3 data and optional time zone. The receipt gives the link, expiration and a local management reference equal to the original Run ID. A failed upload leaves both files available. The historical sample and answers without an itinerary always stay local.

Use `--entry online` for the commands below. Replace `RUN_ID` with the original ID. Add the indicated file with `--file`.

| Prompt | File | Effect |
| --- | --- | --- |
| `show` | — | Inspect the sharing configuration. |
| `show RUN_ID` | — | Read the last local receipt. |
| `publish` | `./trip-guide-RUN_ID/guide.json` | Publish, retry with the original file, or obtain a new link after expiry if the dates still qualify. For a moved file use `publish RUN_ID`. |
| `update RUN_ID` | A new, valid `guide.json` | Replace the guide at the same link, keeping its expiry. Use `/private` when generating the revision to avoid creating another link. |
| `delete RUN_ID` | — | Remove the online guide. Previously cached or downloaded copies can remain readable. |
| `disable` | — | Stop future automatic publishing and keep management access to existing links. |

The service retains a dated trip for seven full days after the last travel date. Undated trips expire 30 days after publication. The maximum lifetime is 90 days. If no time zone is specified, the service uses Asia/Shanghai for guides with only mainland map points and UTC otherwise. Run `enable` again before planning a trip in a different time zone.

Keep your Intloom data directory private. Management credentials stay in the local Loom Store and are needed to change or remove a guide. Use the same build path and data directory for management. The sharing setting applies across working directories for this build. Stop sharing on a shared machine.

## Read the result

Open the result in `trip-guide-<run-id>/` under the working directory. If you only asked for a comparison or a specific answer, read **guide.md**. If a key condition remains unknown, you may get a conditional answer with the consequence, a check and an alternative. When a constraint rules out every workable plan, the same file explains why and what would have to change. These answers have no itinerary to load into a map.

A full guide contains two files.

- **guide.md** presents the recommendation, alternatives, practical notes and sources.
- **guide.json** contains the same guide as a versioned static package for a reader or map. It leaves out research excerpts, reservation credentials and alternative full itineraries. Use a reader that supports guide format 3. Regenerate earlier guides before importing them into this reader.

Open **guide.json** in [Trip Guide H5](https://github.com/ole3021/trip-guide-h5) to browse the activities and adjust your list. Keep the original file if you share your choices. A travel companion needs the same guide version to use a selection code. Changing the list leaves reservations and published times in place. A shared guide cannot transfer a ticket.

For a day or area route, check the original departure, return or overnight stop and the transfer estimates in the group notes. An extra stop that only fits with time to spare starts unselected. H5 totals the activities you choose. After a change, check transfers, waiting time and the last ride again.

Look for short labels such as 看展 (exhibition) or 品茶 (tea) beside each summary. Read the activity on its own for tips on taking part and deciding if it suits you. A visit can include separate times for suggested arrival, an announced performance and a personal booking. Check the dates on a program or ticket notice before relying on it.

Firsthand reports and local guides help identify where to stand, what to notice and when an experience is worth the trip. Look at the cited sources for the conditions that affect your choice. An activity marked 确认后再考虑 stays in the activity pool until you can check an important condition. It is left out of the suggested route and direct replacements.

If public web access is unavailable, expect explicit gaps. A page can establish a published rule or event. Check live availability, weather and closures directly with the venue. Timing and walking estimates are approximate. Trip Guide does not make or cancel bookings, track visits or adjust the schedule while you travel.

Check the outcome and the paths it lists. If checks still fail after revision, the result lists outstanding issues and withholds the guide. A failed write can leave a readable Markdown file. Repeating a Run creates a separate directory. Resuming an interrupted delivery preserves existing files and stops if their contents have changed.
