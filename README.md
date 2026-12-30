# Trip Guide

Turn a travel idea or an existing itinerary into a guide you can keep on your device. Each activity explains why to go, what to do when you arrive and which details still need checking. You can choose a different activity or leave a day empty.

## Plan your trip

Use Intloom 0.9.0 with a default model on macOS or Linux and Node.js 26.4 or later. Trip Guide has one entry, `main`. The CLI selects it automatically. Set `--work-dir` to an existing directory for the results. Model and web providers may charge for requests.

Once Intloom 0.9.0 and Trip Guide 0.1.0 are available on npm, you can run the package by name.

```sh
intloom run @ole3021/trip-guide@0.1.0 --work-dir . --prompt '苏州三天，想拍街景、听评弹，下午走慢一点。'
```

To try it before release or work from source, [build Trip Guide](https://github.com/ole3021/trip-guide/blob/main/DEVELOPMENT.md#build-with-local-archives) and use `./dist` in place of the package name. If you installed the CLI locally, run `./node_modules/.bin/intloom` in place of `intloom`.

```sh
intloom run ./dist --work-dir . --prompt '苏州三天，想拍街景、听评弹，下午走慢一点。'
intloom run ./dist --work-dir . --file ./plans.md
intloom run ./dist --work-dir . --file ./ideas.txt --prompt '保留已订项目，补几个下雨时的备选。'
```

Include your preferences each time you plan a trip. Trip Guide uses the current request, attachments and replies. It may ask you to choose between ideas, confirm what to keep or resolve a conflict. You can answer several questions in one reply, combine suggestions, reject them all or let Trip Guide choose. Say which bookings are background information and which ones belong in the guide.

If you only want ideas, ask for a comparison. You can rule out the entire first set, explain why or change one decision while keeping the others. For example, “这些地方去过了。只考虑自驾，还是两天。” If two days would mean losing a key experience, Trip Guide can offer a shorter route and ask whether another day is possible. A clear comparison or a specific question can finish without an interview.

When you have answered enough, enter `/stop` to request conditional advice with checks and next steps. The Run can collect up to six replies. It considers the last reply before deciding whether a guide is possible. Trip Guide saves conditional advice as a local Markdown file.

A missing public fact can still be researched after you choose a direction. If an important condition remains unverified, a day-by-day answer can show a trial route, its time budget and what to do if the condition fails. When you see an unknown upper bound, allow for more time before making a commitment. The trial stays in Markdown. Only a full guide gives you a route to edit in the reader.

For a multi-day conditional answer, start with the daily decisions and stop conditions. The full timing calculations and supporting sources follow. If waiting has no known upper bound, a separate example may show what happens at the minimum wait. The actual arrival can be later.

A suggested departure is a planning assumption. Check it against actual opening times and transport before booking. On trips that depend on daylight, a sample range shows when light might change across the season. The sample uses a level horizon. Check the actual date and local terrain, especially in valleys. The estimate cannot tell you when a gate opens or lights switch on.

Use UTF-8 files ending in `.txt`, `.md` or `.markdown`. Keep the prompt and notes together within 48,000 characters. Give a departure area only if it matters. Include dates and fixed entry windows when you know them. Ask for exact times where they help, or a simple list grouped by day or area. Even an untimed list has a suggested order you can ignore. Headings and reminders are in Chinese.

If the dates are open, ask for a route by day, for example “苏州玩两天，日期未定。第一天下午才到，第二天最多走半小时。” The headings use numbered days. In an ordered route, the guide places each stop between the travel legs and shows how much time to reserve from that stop to the end. These estimates include the listed stops and transfers. Allow extra time for any unlisted wait, such as arriving before a service opens. Daily time and walking limits apply separately. Say whether a limit covers the whole journey, including the return, or just time on site. Check the calendar and any performances when your dates are firm. You can still request a free list of independent ideas.

When copying a reservation, keep the venue, date and entry time together. Include the year if you know it. Use a numbered day for an undated trip. For example, “第二天已预约摄影课，上午9点入场” keeps that time on day two. For a change to one of several bookings, name the affected activity again. Omit reservation codes and identity documents.

The built-in web service uses Tavily when the Kernel starts with `TAVILY_API_KEY`. If it is running already, check `intloom runs --active` and restart the Kernel when idle. Keep the key in the startup environment and out of prompts, files and `--env`. Web access is optional.

The planner decides when to search and which conditions need another lookup. It can use up to four search and page requests across all rounds of exploration, within a shared allowance of 20 for the Run. For multi-day trips with unresolved travel conditions it can check the connections between days before writing, including the way back from the last stop. It can read one page per question first and then select additional pages from the same searches. Only pages opened and read can support a claim. It can also skip research. When public information is missing, check the reminders in the guide or answer before relying on it. Extra tool rounds can increase model usage, especially with short sources.

Leave out identities, booking numbers, credentials, private links and home addresses. The model receives the planning material, including file contents after basic filtering, a source index and selected page text on demand. The web provider receives search terms and page URLs. The local Run retains its history and source material. Automatic filtering cannot recognize every sensitive detail.

Trip Guide keeps your constraints, preferences, choices, delegated decisions and open questions distinct. A separate reviewer checks the plan against your original request, actual replies and cited pages. A reviewer can request one revision. Both the first draft and that revision can be corrected once for validation errors or unread references before independent review. A guide editor can then improve the wording. Changed text goes back for review, while the route, bookings and cited facts stay locked. If the editor cannot preserve those details, Trip Guide discards the edit and can save the independently approved original. Check the delivered files before sharing.

## Find places on a map

The guide can include approximate landmark coordinates and source credits. With web research and no local place file, Trip Guide can look up public names in Wikidata without an API key. It sends only city and landmark names found together on an already read public page, then Wikidata item IDs. A failed or ambiguous lookup leaves the directions intact. No map service is needed to read the files.

For mainland China, a known international coordinate can also supply an approximate Chinese display coordinate through a local calculation. The guide marks converted values separately. Outside mainland China, the international coordinate is preferred. Use only coordinates compatible with your map.

### Use local data instead

You can attach local `.places.json` files with public landmarks, one per city. This disables Wikidata lookups for the entire Run. Include the city in your trip request. The [file format and example](https://github.com/ole3021/trip-guide/blob/main/DEVELOPMENT.md#offline-locations) describe how to prepare the file. Supply only coordinates you have permission to copy into a guide.

```sh
intloom run ./dist --work-dir . --prompt '苏州一天，去苏州博物馆本馆。' --file ./suzhou.places.json
```

Location matching runs locally at delivery and requires no map account or network requests. Keep the files available until the Run finishes. The model and public web service do not receive their paths or contents. The guide includes matched landmarks, coordinates and source credits. The attachment path can appear in local Run history.

Look for **地图参考** in the Markdown. A point represents an area around the named landmark. Follow the written instructions and signs for entrances, meeting places and photo positions. Without a clear match, your guide keeps the directions and omits the point.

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

## License

Trip Guide uses the [MIT License](LICENSE). Check the source credits in each guide for the terms that apply to third-party data.
