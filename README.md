<p align="center">
  <img src="assets/brand/forefelt-mark.png" width="84" alt="Forefelt mark" />
</p>

# Forefelt

Know what to do. Practice how to do it.

Forefelt is where you stop overthinking in your notes app, get real takes from actual humans before you send it, rehearse tough convos with AI on a live phone call, and debrief how the whole thing actually played out. Built for iOS and Android with maximum obsidian aura and zero bloat.

## Get Forefelt

[Download Android beta 4 (v0.1.0-b4-dev)](https://github.com/OmarVidar/Forefelt/releases/tag/v0.1.0-b4-dev)

The December 23, 2026 beta 4 drop is a standalone developer preview APK with the full JS bundle baked right in. Runs on Android 7.0 (API 24) and up, signed with the project release key so you can install right over beta 3 in place. Grab the APK only from the official Releases page so you do not get cooked by a mismatched signing cert.

SHA256: `a2f1c339f1fd8930e5fdccfc3030b0ab97a4e7a90f78a032619c13829f7f19bf`

iOS runs straight from source as a native dev build. No App Store or TestFlight drop here yet.

## What it actually does

* **Community:** The main social discovery feed with For you and Following tabs, image led Topic cards, live avatars, real posts with photos and native voice notes, likes, follow toggles, and compact written plus voice comments. The real time topic chat lounge and notifications stay tucked cleanly inside Inbox.
* **Judge:** Pure vibe checks with zero corny poll buttons. Tap the photo you back directly to lock your take, reveal subtle translucent percentage overlays right on the images, and drop a written or voice comment underneath.
* **Ask:** Parked right in the center of the bar with the warm ivory plus button. Drop your question, shoot silent photos with real working camera flash or hop straight into Compare mode, record a native voice note with live waveforms, pick a topic and privacy level, and manage your own Asks anytime (inspect, pause, resume, or wipe).
* **Practice:** A quiet, private retreat that never leaks into the public feed. Type or speak what you are walking into, rehearse on a real voice call where the AI locks in first using your actual name (speaker on by default, proximity ear sleep, cellphone voice DSP, and popout background call mode with a floating control bar), prep a real world mission, and reflect once you are back from it. Visual rehearsal is currently iOS only.
* **You:** A full social profile showing your avatar, display name, unique handle, asks, takes, followers, following, and credit balance (fresh signups start with 1,000 credits automatically), plus public user profiles and a dedicated Settings screen for account, appearance, and privacy.

## Development lore

| Date (2026) | What got shipped | Dev commentary |
| --- | --- | --- |
| Aug 9 to 10 | App foundation, trusted backend, accounts, and live AI audio pipes. | The origin arc. We turned the stove on. |
| Aug 11 | Profile aware rehearsal, voice and visual partners, practice insights, progress, and startup fixes. | The rehearsal arc actually gained lore. |
| Aug 13 to 14 | Ask and Judge, photo comparisons, Human Preview, focused inputs, debrief, and email sign in polish. | The decision canvas locked in. Keyboard side quests were everywhere. |
| Aug 14 | First Android developer preview (`v0.1.0-pre.1`). | Android entered the chat. |
| Sep 18 | Email verification and profile onboarding. | Account arc unlocked. |
| Nov 7, morning | Native projects, Android speech, camera controls, Android navigation, focused text fields, and AI model fallbacks. | The Android redemption arc started cooking. |
| Nov 7, afternoon | Community database, authenticated realtime channels, messaging, moderation, and cross platform UI. | Community lore became canon. |
| Nov 7, evening | Composer glass, keyboard behavior, and coordinated chat scrolling. | The scroll jump boss fight. |
| Nov 7, late evening | Unique usernames, editable social profiles, avatar uploads, and Community identity sync. | Profile era unlocked. |
| Dec 23, early | Dependency security sweeps, GitHub check cleanup, portable Android staging, fresh Ask feed, and 1,000 signup credits. | The dependency boss fight got patched and everybody got stimmy credits. |
| Dec 23, mid | Android beta 3 refresh: AI speaks first using your name on a real phone call screen with cellphone DSP, proximity sleep, idle resume lag fixes, and unsticking situation loading. | AI finally stopped sitting in awkward VC silence and Android stopped acting like a slideshow. |
| Dec 23, latest | Android beta 4 glow up: complete obsidian and Inter Tight UI redesign, social Community feed with Topic cards, direct tap Judge, native voice notes, silent camera plus real flash, My Asks controls, popout background calls, and Android GPU polish. | Generational aura upgrade no cap. |

Dates track the recorded source history and release drops. Beta 4 dropped on December 23 with the full obsidian redesign, native voice notes, and background voice call overhaul.

## Tech stack

| Layer | What powers it |
| --- | --- |
| Mobile client | Expo SDK 57, React Native, Expo Router, TypeScript, Inter Tight |
| Native UI and audio | Reanimated, custom 5 tab navigation, native Android and iOS speech module, live voice note metering, cellphone call DSP, and Android foreground call service |
| Accounts and social | Supabase Auth, Postgres, Realtime, and Storage |
| Trusted API | Cloudflare Workers, Zod, Gemini Live, and AI orchestration |
| Visual rehearsal | LiveKit and Beyond Presence |

## Local dev setup

Bring Node.js 22.19 or newer, Android Studio / SDK plus a matching JDK for Android, or Xcode and CocoaPods on macOS for iOS. Both native `android/` and `ios/` projects live right in the repo.

```sh
npm ci
cp .env.example .env.local
```

Drop your own public client config into `.env.local`. Extra auth providers stay tucked away until configured. Wire up the Supabase redirect `forefelt://auth/callback` and flip on whichever `EXPO_PUBLIC_AUTH_*_ENABLED` flags you need. Email auth runs verification codes and supports the standard callback flow.

Install scripts apply a tiny query string compatibility patch for Expo Router 57, so leave install scripts enabled when setting up locally. On Android, set `FOREFELT_ANDROID_NATIVE_STAGING` if you want native build output staged on an external drive; otherwise Gradle uses the normal project build paths and still auto detects the T7 staging layout when mounted.

Whenever native deps change, refresh iOS pods and rebuild your native dev client. Published APKs are standalone release builds with their own baked bundle.

```sh
# Android dev client
npm run android

# iOS simulator dev client
npm run ios

# Metro for an existing dev client
npm run start:device
```

Run `npm run ios:device` for a physical iPhone and `npm run start:simulator` for an existing simulator build. Dev clients need a reachable Metro server, while release APKs run completely standalone without Metro.

Run local checks with `npm run check`. Never paste prod secrets into Expo config.

### Backend and database

Forefelt's trusted Cloudflare Worker API, Supabase database migrations, RLS policies, and server side datasets stay closed source in a private repository. Point `.env.local` at your own compatible API and Supabase deployment when running a local dev build.

## Privacy and security

The mobile client holds only public credentials while every sensitive action goes through server side authorization. Permanent AI keys, privileged database creds, and session signing secrets stay locked inside the trusted backend. Local env files, private signing keys, diagnostic logs, and APK binaries stay ignored by Git.

Check [SECURITY.md](SECURITY.md) for responsible disclosure and beta distribution notes. Public source covers the mobile client only and does not grant a license to redistribute the app, branding, or bundled assets. Third party packages keep their own licenses.
