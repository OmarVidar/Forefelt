# Forefelt

Practice what is about to happen before it happens.

Forefelt is an iOS-first Expo application built with React Native, Expo Router, and strict TypeScript. Its core loop turns an upcoming human moment into rehearsal, one bounded real-world mission, a short debrief, and better future preparation.

## Local setup

1. Copy `.env.example` to `.env.local` and add only public client configuration.
2. Install dependencies with `npm install`.
3. Create or run the iOS Simulator development build with `npm run ios`. Metro
   remains reachable on local interfaces while the development client receives
   the Mac loopback address, so VPNs and changing Wi-Fi routes do not interrupt
   the simulator connection.
4. Start Metro for an already installed simulator build with
   `npm run start:simulator`, then press `i`.

For a physical iPhone, use `npm run ios:device` for the native build and
`npm run start:device` for later Metro sessions. The Mac and iPhone must be on
the same reachable network because a physical device cannot use the Mac's
loopback address.

Permanent AI provider credentials belong in Forefelt's trusted backend, never in the mobile client.

## Trusted backend

The Cloudflare Worker lives in `backend/`. It authenticates Supabase users and server-registered guests, provisions single-use Gemini Live credentials, validates structured Gemini responses, applies deterministic mission safety, and owns privileged guest migration. See `backend/README.md` for local commands and Wrangler secret setup.

## Account providers

Forefelt hides every account option until it is backed by a configured provider. Set the Supabase
URL and publishable key, configure the provider in Supabase, allow the `forefelt://auth/callback`
redirect, and only then enable its matching `EXPO_PUBLIC_AUTH_*_ENABLED` flag. Apple uses the native
iOS credential sheet; Google uses Supabase OAuth with the app callback; email uses a magic link.

Guest entry does not depend on Supabase. Guest identity and the active local situation are protected
with iOS secure storage. When a session is created, Forefelt copies eligible guest state to the user
owner before switching the UI, records an idempotent migration receipt, and retries optional backend
sync on a later launch if necessary.

Microphone and speech permission are requested only after the microphone inside the Home composer is
tapped. The iOS speech module requires on-device recognition and does not retain a raw audio file.

## Quality checks

Run `npm run check` before handing off changes. The simulator UI flows live in `.maestro/`; run one
with `maestro test .maestro/guest-entry.yaml` while the development build and Metro are running.
Generated `ios/` and `android/` projects are intentionally ignored; Expo configuration is the source
of truth.

## Community

Community uses the existing Supabase account, Postgres, Realtime, and Storage infrastructure. Apply
the checked-in migrations before opening the Community tab against a remote project:

```sh
npx supabase db push
```

The Community migration creates private Realtime authorization policies. In the Supabase dashboard,
Realtime may also be configured with **Allow public access** disabled so every channel in the project
must opt into Realtime Authorization. Forefelt's Community client always connects with authenticated,
private topics regardless of that project-wide setting.
