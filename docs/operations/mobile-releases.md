---
title: iOS Releases
description: How an OpenKeep iOS build is produced, submitted to TestFlight, and released to the App Store.
---

# iOS Releases

The iOS app is built on Expo's servers (EAS Build) and uploaded to TestFlight from
CI. The workflow is `Release iOS` (`.github/workflows/release-mobile.yml`), and it
is shaped like the server release: manually triggered, refuses to run on anything
untested, and tags what it shipped.

Android is not wired up. The `production` profile builds it, but nothing submits
it, and the app has never been tested on a device.

## One-time setup

Four things, in this order. Nothing here is repeated per release, and none of it
puts an Apple credential in this repository — CI never sees your Apple account.

**Prerequisites:** an active Apple Developer Program membership on team
`6DTWU4679K`, and an Expo account that owns the project
(`extra.eas.projectId` in `apps/mobile/app.config.js`).

### 1. Expo access token

CI authenticates to EAS with a token, and nothing else.

1. Open **[expo.dev/settings/access-tokens](https://expo.dev/settings/access-tokens)**
   — the dashboard path is Settings → Access tokens.
2. **Create token**, name it for where it will live (`github-actions-openkeep`),
   and copy the value. It is shown once.
3. Put it in the repository:

   ```bash
   # Prompts with hidden input, so the value never reaches your shell history.
   gh secret set EXPO_TOKEN --repo pauli2406/openkeep
   ```

4. Check it works:

   ```bash
   cd apps/mobile
   EXPO_TOKEN='<paste>' pnpm exec eas whoami
   ```

A personal token acts on your behalf everywhere you have access. For a shared
project, prefer a **robot user** with a role scoped to builds (Expo dashboard →
account settings → robot users); it cannot sign in, only hold a token. Either kind
is revoked from the same access-tokens page without touching your password.

### 2. The App Store Connect app record

Nothing can be uploaded to an app that does not exist yet.

1. Make sure the bundle identifier is registered: **developer.apple.com →
   Certificates, Identifiers & Profiles → Identifiers → + → App IDs → App** with
   `com.openkeep.mobile`. (EAS registers it for you during the first build if you
   let it manage credentials — step 3 — so this is only needed if you would rather
   do it by hand.)
2. **App Store Connect → Apps → + → New App**: platform iOS, the name, primary
   language, the bundle identifier from above, an SKU of your choosing.
3. Read the app id off **App Information → General → Apple ID**. It is a number,
   not the bundle identifier, and it is not a secret:

   ```bash
   gh variable set ASC_APP_ID --repo pauli2406/openkeep --body '1234567890'
   ```

   Alternatively put it in `submit.production.ios.ascAppId` in
   `apps/mobile/eas.json`; the workflow accepts either and fails with an explicit
   message if it finds neither.

### 3. Signing credentials — let EAS generate them

```bash
cd apps/mobile
pnpm exec eas credentials --platform ios
```

Choose the **production** profile, sign in with your Apple ID (a 2FA code is asked
for once, interactively — this is why the step is not in CI), and let EAS create
and store:

- the **distribution certificate** — about you as a developer, not about the app
- the **provisioning profile** — about this app

Both then live on EAS. There is no certificate in git, no keychain to export, no
`match` repository to maintain.

#### The share extension

`OpenKeep Import`, the entry in other apps' share sheets, is a second iOS target with
its own bundle identifier, `com.openkeep.mobile.share-extension`. It hands files to the
app through the App Group `group.com.openkeep.mobile`. The release workflow builds
non-interactively, so it cannot register either with Apple. Do this once before the
first release that contains the extension:

1. **developer.apple.com → Certificates, Identifiers & Profiles → Identifiers → + →
   App Groups**: register `group.com.openkeep.mobile`.
2. Open the `com.openkeep.mobile` identifier, tick **App Groups**, and assign that
   group.
3. **+ → App IDs → App**: register `com.openkeep.mobile.share-extension`, tick
   **App Groups**, and assign the same group.
4. Run `pnpm exec eas credentials --platform ios` again and choose the **production**
   profile. EAS lists both targets, `OpenKeep` and `OpenKeepImport`. Let it create a
   provisioning profile for each, so the main app's profile is regenerated with the
   App Group in it.

Steps 1 to 3 are what EAS does by itself in an interactive `eas build`, so running
one build from a terminal instead is equally good. It costs one of the month's builds.

If the workflow's build stops at a provisioning profile that "doesn't include the
com.apple.security.application-groups entitlement", one of the identifiers is missing
the group. Fix it in the portal and regenerate that profile.

A development build (`APP_VARIANT=development`) uses `com.openkeep.mobile.dev` and
`group.com.openkeep.mobile.dev` in the same way.

### 4. App Store Connect API key — let EAS generate that too

In the same `eas credentials --platform ios` session:

1. **App Store Connect: Manage your API Key**
2. **Set up your project to use an API Key for EAS Submit**

EAS creates the key against your account and keeps it. That is all `--auto-submit`
needs.

If you would rather create the key yourself: App Store Connect → **Users and
Access → Integrations → App Store Connect API**, generate a team key with the
**App Manager** role, download the `.p8` **once** (Apple will not offer it again),
and note the Key ID and Issuer ID. Then either upload it in the same
`eas credentials` menu, or set `ascApiKeyPath`, `ascApiKeyId` and
`ascApiKeyIssuerId` under `submit.production.ios` in `eas.json` — in which case
keep the `.p8` out of git. Apple moves this part of the UI around; their
[API key documentation](https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api)
is the authority if the menu names have changed.

### 5. App Privacy and a TestFlight group

Before a build can be distributed, App Store Connect wants:

- **App Privacy** answers on the app record. OpenKeep stores documents on the
  archive the user connects to; the app itself collects nothing. Camera use is
  already declared in the binary (`NSCameraUsageDescription`), and
  `ITSAppUsesNonExemptEncryption: false` means there is no export-compliance
  question per build.
- an **internal TestFlight group** with at least yourself in it, so an uploaded
  build reaches a device.

### Check the setup without spending a build

The free plan allows fifteen iOS builds a month, so verify everything that can be
verified for free first:

```bash
cd apps/mobile
export EXPO_TOKEN='<paste>'

pnpm exec eas whoami                                        # token works
pnpm exec eas config --platform ios --profile production     # profile resolves
pnpm exec eas credentials --platform ios                     # cert + profile + API key are there
pnpm exec eas build:list --platform ios --limit 5            # project is reachable
```

Then take the first build with submission turned off — signing gets proven without
touching App Store Connect:

```bash
gh workflow run "Release iOS" --repo pauli2406/openkeep \
  -f version=0.1.0 -f ref=main -f submit=false
gh run watch --repo pauli2406/openkeep
```

`0.1.0` is what `app.config.js` says today, so the version check passes without a
bump.

### What ends up where

| Where | What |
|---|---|
| GitHub secret `EXPO_TOKEN` | the only credential in this repository's CI |
| GitHub variable `ASC_APP_ID` | the App Store Connect app id (not secret) |
| EAS | distribution certificate, provisioning profile, App Store Connect API key, and the iOS build number |
| This repository | the user-facing `version`, and nothing else about releasing |

## Verifying the Offline Copy Is Encrypted

The encryption cannot be proven in CI: Jest drives the store through Node's own
SQLite, which has no SQLCipher, so the unit suite covers the key handling and the
chunked storage but not the ciphertext on disk. Confirm that once per dev-client
build, on a simulator:

1. `pnpm --filter @openkeep/mobile eas:build:dev:ios` (a native build is required —
   op-sqlite is a native module, and Expo Go cannot load it).
2. Open a document in the app so it is cached.
3. Pull the container and check the database is not readable:
   `xcrun simctl get_app_container booted com.openkeep.mobile.dev data`, then
   `strings Documents/openkeep-cache-enc-*.db | head`. A document title or any
   recognised word appearing there means the build is not encrypted — stop and
   check that `op-sqlite.sqlcipher` is still `true` in `apps/mobile/package.json`
   and that the native build picked it up.
4. `sqlite3 <that file> .tables` must fail with "file is not a database".

## Releasing

1. **Bump the version in a PR.** `version` in `apps/mobile/app.config.js` — for
   example `0.1.0` → `0.2.0`. That one line is the whole bump: the Settings screen
   reads the version out of the config it was built with, so nothing else needs
   editing. The release workflow verifies this matches what you asked it to
   release; it deliberately does not rewrite the commit it is releasing.
2. **CI has to be green on the commit.** The workflow reads the `CI` check and
   waits for it if it is still running — releasing straight after a merge is the
   normal case, and the merge commit's CI is usually still in flight. It refuses a
   commit whose CI failed, and a commit with no CI run at all. A release build is
   not where you want to discover a failing test.
3. **Run the workflow.** Actions → `Release iOS` → Run workflow, with the version
   (`0.2.0`, no leading `v`) and optionally a specific commit. Leave `submit` on to
   have the build uploaded to TestFlight.
4. **Release from App Store Connect** when you want it public. The workflow stops
   at TestFlight on purpose: submitting for review is a decision, not a build
   step.

The workflow tags the commit `mobile-v0.2.0` and creates a GitHub Release with
generated notes. The `mobile-v*` prefix keeps the mobile line from colliding with
the server's `v*` tags.

### What the build number does

`eas.json` sets `appVersionSource: "remote"`, so `ios.buildNumber` lives on EAS and
`autoIncrement` raises it for every production build. Nothing in git tracks it, and
nothing needs to. Only the user-facing `version` is in the repository.

If you ever need to align EAS with a build number that already exists in App Store
Connect: `pnpm exec eas build:version:set`.

## Before you ship to anyone

`pnpm test` and `pnpm --filter @openkeep/mobile test:visual` are already covered by
the `CI` check the workflow requires. What follows is the part CI cannot do.

**Run the build on a device and walk this list.** Every item is here because a
browser cannot show it, and the first two shipped broken in 0.3.0 despite 34 green
screenshots:

- [ ] **Open a full-screen sheet** — review reader, field editor, tag sheet, search
      history. A `Modal` is its own native view hierarchy, so safe-area insets do
      not reach it and headers land under the status bar.
- [ ] **Open a PDF and an image.** `react-native-pdf` is stubbed as an empty sheet
      in the screenshot suite, so nothing about real rendering is covered.
- [ ] **Scan a document** through the OS scanner, and share a file out.
- [ ] **Share into the app**: from Mail or Files, share one PDF, then several,
      to `OpenKeep Import`. Do it once with the app closed, once with it in the
      background, and once while signed out.
- [ ] **Swipe to skip a review**, and confirm one — including taking it back inside
      the undo window.
- [ ] **Both themes**, including whatever the OS theme switch does to native
      controls.
- [ ] **Offline**: turn the network off, browse and search the copy, then turn it
      back on and confirm the app returns to live data by itself.
- [ ] **`Settings` → `Offline verfügbar`**: no "cannot encrypt" notice, and the
      counters move after opening a document. See
      [Verifying the Offline Copy Is Encrypted](#verifying-the-offline-copy-is-encrypted).
- [ ] **Long text**: a document with a long title, and a correspondent with a long
      name. Native text measurement is not Chromium's.

Anything found gets a fix and, where the defect has a testable shape, a test — the
modal insets became a `FullScreenModal` component rather than four patches.

## What the free EAS plan gives you

| | |
|---|---|
| iOS builds | 15 per month |
| Queue | low priority — minutes to hours at peak |
| Build timeout | 45 minutes |
| Concurrency | 1 |
| EAS Submit | included, unlimited |

That is comfortable for a release every week or two. The way people run out is
debugging the pipeline itself, where each attempt costs a build — which is why the
workflow does all of its checking before it starts one.

If the queue or the quota becomes the problem, the escape hatch does not need a
paid plan: standard `macos-latest` runners are free for public repositories, so
`eas build --platform ios --profile production --local` on a macOS runner produces
the same `.ipa` without touching the EAS build allowance. It costs you the runner's
wall clock and pinning an Xcode version instead. Note that this economics flips if
the repository ever becomes private, where macOS minutes are billed at 10×.


### Xcode 27 and iOS 27

An app built with the iOS 27 SDK that has not adopted the `UIScene` lifecycle is terminated by UIKit at launch. Expo SDK 54's `AppDelegate` has not, so a local build with Xcode 27 crashes on startup, whatever the code does. EAS picks the build image for the SDK, so releases are not affected today, but moving to the iOS 27 SDK means upgrading Expo first.

## Rollback

There is no rollback for a binary that has shipped. What you can do:

- **TestFlight:** expire the build so testers stop getting it.
- **App Store:** if the version is still in review, cancel the submission. If it is
  live, the only route is releasing a fixed version — App Store Connect can revert
  to the previous *release* for phased rollouts, but not to a previous binary once
  a version is fully released.

This is the strongest argument for keeping the TestFlight step separate from the
store step.

## When it fails

| Message | Meaning |
|---|---|
| `… is not an ancestor of origin/main` | You pointed the workflow at a branch or an unmerged commit. |
| `CI concluded 'failure' for …` | The commit's CI is not green. Fix it and release the fix. |
| `no CI run for … after 180s` | The commit never had a CI run — CI runs on pushes to main and on pull requests. |
| `CI was still 'in_progress' after 2700s` | CI is stuck or unusually slow; look at the run before releasing. |
| `app.config.js says X but you asked to release Y` | Bump the version in a PR first. |
| `no App Store Connect app id` | Set the `ASC_APP_ID` variable, or add `ascAppId` to `eas.json`. |
| `EXPO_TOKEN secret is not set` | Add it under repository secrets. |
| An EAS build failure | The link in the job summary goes to the build page with full logs. Nothing has been tagged at that point. |

## Related

- [Deployment Guide](./deployment-guide.md) for the server release
- [Mobile App](../user/mobile-app.md) for what is in the app
- [Testing and Validation](../technical/testing-and-validation.md) for what CI covers
