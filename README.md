<p align="center">
  <img src="assets/brand/forefelt-mark.png" width="84" alt="Forefelt mark" />
</p>

# Forefelt

Know what to do. Practice how to do it.

Forefelt helps you prepare for real-world social situations, get a second opinion from people, rehearse conversations with AI, and reflect on how they actually went. Available for iOS and Android.

## Get Forefelt

[Download Android beta 4 (v0.1.0-b4-dev)](https://github.com/OmarVidar/Forefelt/releases/tag/v0.1.0-b4-dev)

The December 23, 2026 package is a developer preview with an embedded JavaScript bundle. It supports Android 7.0 (API 24) and later and is signed with an Android debug certificate. Install only the APK published on the official Releases page. A different signing certificate may prevent an in-place update from an earlier build.

iOS is available from the source project as a native development build. No App Store or TestFlight release is provided here.

## What it does

- **Ask:** Describe a situation, attach a photo or compare options, and ask people for their perspective.
- **Judge:** Give feedback on other people's decisions and see human responses to your own.
- **Practice:** Rehearse a conversation with an AI partner, prepare a real-world mission, and reflect afterward. Visual rehearsal is currently iOS-only.
- **Community:** Chat in real time across topic channels, with reactions, replies, mentions, attachments, message actions, unread counts, and notifications.
- **You:** Manage your account, choose a unique username, edit your display name, change your profile picture, and personalize your appearance and privacy settings.

## Development timeline

| Date (2026) | Update | Developer commentary |
| --- | --- | --- |
| Aug 9–10 | App foundation, trusted backend, accounts and live AI audio foundations. | The origin arc. We started cooking. |
| Aug 11 | Profile-aware rehearsal, voice and visual partners, practice insights, progress and startup fixes. | The rehearsal arc gained actual lore. |
| Aug 13–14 | Ask and Judge, photo comparisons, Human Preview, focused inputs, debrief, and email sign-in polish. | The decision canvas locked in. Keyboard side quests were plentiful. |
| Aug 14 | First Android pre-release (`v0.1.0-pre.1`). | Android entered the chat. |
| Sep 18 | Email verification and profile onboarding. | Account arc unlocked. |
| Nov 7, morning | Native projects, Android speech, camera controls, Android navigation, focused text fields, and AI model fallbacks. | The Android redemption arc was cooking. |
| Nov 7, afternoon | Community database, authenticated realtime channels, messaging, moderation and cross-platform UI. | The community lore became canon. |
| Nov 7, evening | Composer glass, keyboard behavior and coordinated chat scrolling. | The scroll-jump boss fight. |
| Nov 7, late evening | Unique usernames, editable social profiles, avatar upload and Community identity synchronization (source checkpoint). | Profile era unlocked. |
| Dec 23 | Android beta 3 developer preview, public-release documentation and repository hygiene. | The repo finally got its act together. |
| Dec 23 | Dependency security updates, GitHub check cleanup, and portable Android build configuration. | The dependency boss fight got patched. |
| Dec 23 | Android beta 4 developer preview: complete obsidian UI redesign, social Community feed, direct tap Judge, native voice notes, popout calls, and Ask controls. | The generational glow up arc locked in. |

Dates reflect the recorded source history and release artifacts. The beta 4 package was supplied on December 23.

## Technology

| Component | Stack |
| --- | --- |
| Mobile | Expo SDK 57, React Native, Expo Router, TypeScript |
| Native UI | Reanimated, native iOS tabs, Android floating navigation, platform speech module |
| Accounts and Community | Supabase Auth, Postgres, Realtime and Storage |
| Trusted API | Cloudflare Workers, Zod, AI and live audio services |
| Visual rehearsal | LiveKit and Beyond Presence |

## Local development

Use Node.js 22.19 or later, Android Studio/SDK and a compatible JDK for Android, or Xcode and CocoaPods on macOS for iOS. The native `android/` and `ios/` projects are tracked.

```sh
npm ci
cp .env.example .env.local
```

Fill in your own public client configuration in `.env.local`. Account providers stay hidden until configured. Configure the Supabase redirect `forefelt://auth/callback` and enable the appropriate `EXPO_PUBLIC_AUTH_*_ENABLED` flags. Email authentication uses verification codes and supports the existing callback flow.

The dependency installation applies a small query-string compatibility patch for Expo Router 57. Keep install scripts enabled when preparing a development environment. For Android, set `FOREFELT_ANDROID_NATIVE_STAGING` to an optional native build staging directory on an external drive. The project otherwise uses the standard Android build directories, and automatically preserves the previous T7 layout when mounted.

After updating native dependencies, install the matching iOS pods and rebuild your native development client when you are ready. Published APKs are separate release artifacts and retain the dependencies used when they were built.

```sh
# Android development client
npm run android

# iOS simulator development client
npm run ios

# Metro for an existing development client
npm run start:device
```

Use `npm run ios:device` for a physical iPhone and `npm run start:simulator` for an existing simulator build. Native development clients need a reachable Metro server. A bundled distribution build can run without Metro.

The project has local checks available through `npm run check`. Do not copy production credentials into Expo configuration.

### Backend and database

Forefelt's trusted Cloudflare Worker API, Supabase database migrations, RLS policies, and server-side datasets are closed source and maintained in a private repository. Point `.env.local` to your own compatible API and Supabase deployment when running a local development build.

## Privacy and security

The app uses public client credentials and server-side authorization. Permanent AI keys, privileged database credentials and session-signing secrets belong in the trusted backend. Local environment files, private signing keys, generated diagnostic logs, and installer binaries are excluded from Git.

See [SECURITY.md](SECURITY.md) for responsible disclosure and beta distribution limitations. Public source availability covers the mobile client only and does not grant a license to redistribute the app, branding, or bundled assets. Third-party components retain their own licenses.
