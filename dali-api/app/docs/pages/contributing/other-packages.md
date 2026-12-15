---
title: "Other packages"
description: "The inference service, iOS app, mobile app, desktop app and Chrome extensions that live beside the API."
questions: ["What lives beside the API in the repo?","How do I run the mobile app?","What does the inference service do?"]
---

Each package has its own README with full detail. This page is the map.

## inference

`inference/` holds two Modal apps. `dali-asr` (`modal_app.py`) does batch meeting transcription and speaker diarization on a T4 GPU that scales to zero. `dali-gallery-embed` (`embed_app.py`) makes gallery photo and search embeddings on CPU. It is Python managed with uv.

```bash
cd inference
uv sync
uv run modal deploy modal_app.py --env staging
uv run pytest    # pure logic only, no GPU needed
```

`deploy-inference.yml` deploys both apps on pushes to `staging` or `prod` that touch `inference/**`. The `DIARIZE_SECRET` in the Modal secret must match the one on the matching `dali-api` Fly app, and the endpoint URL goes into the Fly app as `DIARIZE_URL`.

## ios

`ios/` is a SwiftUI app. Today it is the iPad room door display: two rooms side by side, walk-up booking, and check-in stations scanned with DALI wallet passes. It needs Xcode 16 or later and iOS 18.

```bash
open ios/DaliOS.xcodeproj
```

Debug builds default to staging. Settings, Developer switches between production, staging and local. Release builds always use production. Displays pair from Core, Rooms and hold a token that works only on `/api/room-display/*`. Bump `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in every pull request that changes the app.

## mobile

`mobile/` is the Expo React Native member app for iOS and Android: Time, Project, Calendar, Notes and Pass tabs. It reads `/api/mobile/*` and records meeting notes through `/api/meeting-recordings/*`.

```bash
cd mobile
npm install
npx expo start
```

It runs in Expo Go for most work. Recording in the background needs a development or store build. Sign-in is device pairing, the same flow as the desktop app. Releases ship from `prod` through `mobile-release.yml`: bump `version` in `app.json` for anything native, and everything else goes out as an over-the-air update. The routes it calls are an [external contract](/contributing/external-contracts).

## desktop

`desktop/` is a Tauri v2 shell around the hosted web app. It adds device-pairing sign-in, native notifications, auto-update, and a tray panel. It builds for macOS, Linux and Windows, and releases when `version` in `src-tauri/tauri.conf.json` changes on `prod`.

```bash
cd desktop
npm install
npm run tauri:dev
```

It needs Rust (stable), Node 22, and the platform toolchain. The main window loads a remote origin and has no IPC access. See [External contracts](/contributing/external-contracts) for the routes it depends on and the signing rules.

## jobx-extension

`jobx-extension/` is a Chrome extension that fills the Dartmouth JobX timesheet from hours logged in DALI OS. It adds a **Fill from DALI** button on the JobX timesheet page, never submits the timesheet, and always talks to production. It calls `/api/timesheets/export`, so that route is an [external contract](/contributing/external-contracts).

## ems-extension

`ems-extension/` is a Chrome extension for Core and Admin that books Dartmouth EMS rooms for every session of a DALI OS course, then saves the rooms back to DALI OS. It adds a **Book rooms from DALI OS** button on the EMS Create A Reservation page. It calls `/api/ems/sources/*`, so those routes are an [external contract](/contributing/external-contracts).
