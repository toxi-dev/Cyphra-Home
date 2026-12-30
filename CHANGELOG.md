## 0.9.3

- Device sync now links and merges in one explicit action using a code that already carries its HTTPS server and profile. First-device setup, last successful sync, retry, copy and hide linking code are easier to find. Android conceals sensitive clipboard previews. Work/Personal and edition boundaries, invitation authorization, encryption and local-only private data remain unchanged.

## 0.9.2

- Security engine upgrade: LibreWolf 162.0.1-1 desktop and Mozilla GeckoView 162.0.2 Android, with the original identity and overlay retained.

## 0.9.1

- Android download progress now shows measured transfer speed, estimated remaining time for known-size transfers, and a waiting-for-data indicator if no bytes arrive for five seconds. Estimates never change the request or require extra background work.

## 0.9.0
- Local, case-insensitive tab, bookmark and history search on Android, with live results and existing group/folder boundaries. No search query is stored or sent elsewhere.
- Native desktop tab-search control stays reachable when shortcut rail or Focus view hides the rail.

## 0.8.9

- Copy a website link without known marketing tracking parameters from desktop Shields or Android page/link actions. Android can also share the cleaned link using the OS share sheet.
- Original URLs, query values, ordering, fragments, and unknown parameters remain untouched. Signed/token-like addresses are declined; existing ordinary copy/share remains available.
- Cleaning is explicit and local only, with no background requests or navigation rewriting. It does not certify a link as safe or remove every tracking technique.

## 0.8.8

- Local website threat checker and list freshness status on desktop and Android.
- Avoid duplicate URL parsing on every known-domain request check; no visited-host cache.
- Both Android package namespaces remain supported.

# Cyphra Home changes

## Desktop 0.7.3 / Android 0.1.2 — release candidate

- Adds a separate everyday edition for Windows, Linux and Android, with its own profiles, application IDs, releases and signing identity.
- Keeps Brave Search, real ad and tracker blocking, bookmarks, private browsing, downloads, customization, manual encrypted sync and signed updates.
- Uses one Personal profile and system DNS by default, with explicit resolver choices. Cybersecurity tools, Work mode and the security briefing are absent.
- Refines browser spacing, local bookmark shortcuts, settings and the Shields panel while preserving the original Cyphra logo.
- Adds live native Android appearance controls and an offline new tab with a clearer Home identity; connection errors explain the observed Gecko failure without treating every failure as a DNS problem.
- Uses LibreWolf 158.0.1-2 / Gecko 158.0.1 on desktop and pinned GeckoView 160.0 on Android. Desktop includes the refreshed, authenticated OneCRL snapshot fetched 26 October; Android does not port that offline maintenance system.
- Adds first-release Windows install/reinstall checks and Android's actual Home menu, filtering, customization, durable data and same-version reinstall checks. Home has no historical upgrade claim. Three Personal navigation trials and all three Personal lifecycle cases are required separately for its APK.

These notes describe the prepared source. Final native qualification and publication remain separate work for each platform; see the release evidence for completed checks and limitations.
