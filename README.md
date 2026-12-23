<div align="center">

<img src="assets/brand/forefelt-mark.png" width="88" alt="Forefelt mark" />

# Forefelt

**stop fumbling your life in the notes app. let strangers judge you first and let an AI cook you on a fake phone call.**

iOS & Android · obsidian aesthetic · zero corporate slop · built while losing sleep

<br />

**[Download Android Beta 4](https://github.com/OmarVidar/Forefelt/releases/tag/v0.1.0-b4-dev)** &nbsp;·&nbsp; **[What even is this](#what-even-is-this)** &nbsp;·&nbsp; **[The 5 Tabs](#the-5-tabs)** &nbsp;·&nbsp; **[The Lore](#the-lore)** &nbsp;·&nbsp; **[Run It Locally](#run-it-locally)**

</div>

<hr />

## What even is this

be honest. right now you have three screenshots sitting in your camera roll, a half typed paragraph in your notes app, and a big convo tomorrow that you are currently rehearsing in the shower while losing arguments to shampoo bottles.

your group chat is either asleep, lying to protect your feelings, or typing `lmao idk bro do what makes u happy` which has ruined more lives than crypto.

**Forefelt** fixes that.

1. **Drop the receipts** on real humans and get brutally honest photo takes and voice notes before you actually send the text, wear the fit, or ruin your weekend.
2. **Call the AI** and practice the hard convo out loud like a real phone call where it actually speaks first, says your name, and tests your composure before you step into the real thing.
3. **Come back after** and log whether you cooked or got folded.

No weird productivity graphs. No LinkedIn hustle quotes. Just dark mode, real photos, human voices, and mild emotional damage prevention.

## Grab the APK

> [!IMPORTANT]
> **[Download Android Beta 4 (`v0.1.0-b4-dev`)](https://github.com/OmarVidar/Forefelt/releases/tag/v0.1.0-b4-dev)**
>
> Standalone signed APK with the whole JS bundle stuffed inside. Runs on Android 7.0 (API 24) and newer. Install straight over beta 3 and keep your stuff.

| Spec | Details |
| --- | --- |
| Build | Android Beta 4 (`v0.1.0-b4-dev`, Dec 23, 2026) |
| Size | ~183.5 MiB |
| Signing | Official project preview key (grab it only from Releases or Android will beef with the cert) |
| SHA256 | `bfa4fa984ce14eabb8a1253c081cba7cf8c84ccfb94ca369c41ce73d88c3731e` |
| iOS | Compile from source as a native dev build. Apple tax and App Store review can wait. |

## The 5 Tabs

| Tab | Position | What happens in here |
| --- | --- | --- |
| **Community** | 1 | Your new doomscroll home. Flip between **For you** and **Following**, browse image led **Topic cards**, stalk real posts with photos and voice notes, drop likes, argue politely in written or voice comments, and pop into **Inbox** whenever you want the live chat lounge and notifications. |
| **Judge** | 2 | Zero corny poll buttons. You literally just tap the photo that hits harder, watch clean translucent percentages slide onto the pics, and leave a text or voice take telling the author the truth their friends were too scared to say. |
| **Ask** | Center (`+`) | Giant warm ivory plus button sitting right in the middle like a main character. Type your dilemma, fire off silent camera shots with real working flash or jump straight into Compare mode, drop a native voice note with live waveforms, set your topic and privacy, and inspect, pause, resume, or nuke your own Asks whenever you panic. |
| **Practice** | 4 | Your private panic room (locked private by default, never leaks to the feed). Type or speak what you are walking into, start a live AI voice call where it locks in first using your actual name (speaker on by default, cellphone audio crunch, screen sleeps on your ear, and popout background mode so you can keep talking while leaving the screen), prep your game plan, and debrief afterward. Visual rehearsal is currently iOS only. |
| **You** | 5 | Actual social profile instead of a boring settings drawer. Avatar, display name, unique handle, asks, takes, followers, following, and your credit stash (fresh signups spawn with **1,000 free credits** immediately), plus public user profiles and a clean **Settings** screen for account, look, and privacy. |

## The Lore

| Date (2026) | What actually happened | Toilet commentary |
| --- | --- | --- |
| Aug 9 to 10 | App skeleton, trusted backend, auth, and live AI audio pipes. | Stove turned on. Nobody knew what we were cooking yet. |
| Aug 11 | Profile aware rehearsal, voice and visual partners, insights, and startup fixes. | Rehearsal arc unlocked real plot. |
| Aug 13 to 14 | Ask and Judge, photo comparisons, Human Preview, focused inputs, debrief, and email sign in polish. | Decision canvas locked in. Spent 40 percent of our lifespan fighting mobile keyboards. |
| Aug 14 | First Android developer preview (`v0.1.0-pre.1`). | Android kicked the door open. |
| Sep 18 | Email verification and profile onboarding. | Welcome to the account arc. |
| Nov 7, AM | Native projects, Android speech, camera controls, Android nav, focused inputs, and AI fallbacks. | The Android redemption arc began. |
| Nov 7, PM | Community database, authenticated realtime rooms, messaging, moderation, and cross platform UI. | Community lore became official canon. |
| Nov 7, dusk | Composer glass, keyboard choreography, and synced chat scrolling. | Survived the scroll jump boss fight. |
| Nov 7, late | Unique handles, editable profiles, avatar uploads, and live identity sync. | Profile era achieved. |
| Dec 23, AM | Security dependency purge, GitHub check cleanup, portable Android builds, fresh Ask slate, and 1,000 signup credits. | Patched the dependency boss fight and handed out stimmy credits to the whole server. |
| Dec 23, noon | **Beta 3:** AI speaks first using your real name on a genuine phone call UI with cellphone DSP, ear proximity sleep, Android idle lag fixes, and unsticking situation loading. | AI finally stopped sitting in awkward VC silence and Android stopped running at 3 FPS after a nap. |
| Dec 23, now | **Beta 4:** Complete obsidian and Inter Tight UI glow up, social Community feed + Topic cards, direct tap Judge, native voice notes, silent shutter + working flash, My Asks controls, popout background calls, and Android GPU fixes. | Generational aura upgrade. Still typed this README while sitting on porcelain. |

## Under the hood

| Piece | What is actually holding it together |
| --- | --- |
| Mobile app | Expo SDK 57, React Native, Expo Router, TypeScript, Inter Tight |
| Native UI & audio | Reanimated, custom 5 tab bar, native Android & iOS speech module, live voice note metering, cellphone call DSP, Android foreground call service |
| Auth & social | Supabase Auth, Postgres, Realtime, Storage |
| Trusted API | Cloudflare Workers, Zod, Gemini Live, AI orchestration |
| Visual rehearsal | LiveKit, Beyond Presence |

## Run It Locally

You will need **Node.js 22.19+**, Android Studio / SDK with a matching JDK for Android, or Xcode + CocoaPods on macOS for iOS. Both native `android/` and `ios/` folders live right here in the repo.

```sh
npm ci
cp .env.example .env.local
```

Stuff your own public client config into `.env.local`. Extra login providers stay hidden until wired up. Add `forefelt://auth/callback` as your Supabase redirect and flip on whichever `EXPO_PUBLIC_AUTH_*_ENABLED` flags you actually want. Email auth runs verification codes out of the box.

> [!NOTE]
> Keep install scripts enabled when running `npm ci` because they patch a tiny Expo Router 57 query string quirk automatically. On Android, set `FOREFELT_ANDROID_NATIVE_STAGING` to offload build artifacts onto an external drive (if your T7 drive layout is already mounted, Gradle detects it automatically).

```sh
# boot Android dev client
npm run android

# boot iOS simulator dev client
npm run ios

# attach Metro to an existing dev client
npm run start:device
```

Use `npm run ios:device` for a real iPhone and `npm run start:simulator` for an existing simulator build. Anytime native deps change, reinstall iOS pods and rebuild your dev client. Dev clients need Metro; published release APKs run completely solo.

Run `npm run check` before pushing so you do not break the build. Do not paste prod secrets into Expo config unless you enjoy speedrunning a security incident.

### Where is the backend?

Locked in the private vault. Forefelt's Cloudflare Worker API, Supabase migrations, RLS policies, and server side datasets stay closed source. Point `.env.local` at your own compatible API and Supabase setup when running locally.

## Privacy & Security (don't be weird)

The mobile app only touches public client keys. Every sensitive move runs through server side checks, while permanent AI keys, privileged database creds, and session signing secrets stay locked inside the trusted backend. Local env files, signing keys, crash logs, and APK binaries stay ignored by Git.

Read [SECURITY.md](SECURITY.md) for responsible disclosure and beta rules. Public source covers the mobile client only and does not give you a license to clone the app, steal the brand, or resell bundled assets. Third party packages keep their own licenses.

<br />

<div align="center">

<sub>go touch grass after you test the build. star the repo if it saved you from sending a terrible text.</sub>

</div>
