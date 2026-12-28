# Trip Guide

Turn a travel idea or an existing itinerary into a guide you can keep on your device. Each activity explains why to go, what to do when you arrive and which details still need checking. You can choose a different activity or leave a day empty.

## Try the offline example

With Intloom 0.9.0 and a local build, choose **Explore Suzhou offline**. In these commands, `./dist` is the path to the Loom Build. Use an existing working directory.

```sh
intloom run ./dist --entry sample --work-dir .
```

This Chinese example follows three days in Suzhou, June 5–7, 2026. It uses saved historical references, a **simulated** museum reservation and a separately announced performance. No model, network connection or booking is involved.

## Plan your own trip

Choose **Plan a trip**. This operation requires a configured default model with tool support. Model and public web providers may charge for requests. A Run can ask you to choose between ideas, confirm what to keep or resolve a consequential conflict. You may combine suggestions, reject them all or describe a revision.

```sh
intloom run ./dist --entry main --work-dir . --prompt '苏州三天，想拍街景、听评弹，下午走慢一点。'
intloom run ./dist --entry main --work-dir . --file ./plans.md
intloom run ./dist --entry main --work-dir . --file ./ideas.txt --prompt '保留已订项目，补几个下雨时的备选。'
```

Use plain text or UTF-8 Markdown. Give a departure area only if it matters. Include dates and fixed entry windows when you know them. An undated guide can be organized by area or as an unordered list. Headings, reminders and the example are in Chinese.

Leave out identities, booking numbers, credentials, private links and home addresses. The model receives the planning material, including file contents after basic filtering, and excerpts from public pages. The web provider receives search terms and page URLs. The local Run retains its history and source material. Automatic filtering cannot recognize every sensitive detail. Review both files before sharing.

## Read the result

A successful Run saves two files in `trip-guide-<run-id>/` under the working directory.

- **guide.md** presents the recommendation, alternatives, practical notes and sources.
- **guide.json** contains the same guide as a versioned static package for a reader or map. It leaves out research excerpts, reservation credentials and alternative full itineraries.

If public web access is unavailable, expect explicit gaps. A page can establish a published rule or event. Check live availability, weather and closures directly with the venue. Timing and walking estimates are approximate. Trip Guide does not publish files, make or cancel bookings, track visits or adjust the schedule while you travel.

If checks still fail after revision, the result lists outstanding issues and withholds the guide. A failed write can leave a readable Markdown file. Repeating a Run creates a separate directory. Resuming an interrupted delivery preserves existing files and stops if their contents have changed.
