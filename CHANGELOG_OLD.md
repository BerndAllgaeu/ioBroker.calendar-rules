# Older changes
## 0.5.10 (2026-12-10)
- The 'Calendar rules' tab fits narrow screens: full-width fields, preview as cards, rule tabs with scroll buttons

## 0.5.9 (2026-12-08)
- The calendar cache moved to the instance data directory: before, the web adapter could deliver the whole calendar, without a login if authentication is off
- Invalid rules are rejected reliably; an error in one rule no longer stops the others
- Calendar downloads are limited to 20 MB; only `http`, `https` and `webcal` addresses; warning if credentials are sent over `http`
- An event that cannot be expanded (e.g. repeating every minute) is skipped instead of blocking the calendar
- "Keep past events" accepts 0

## 0.5.8 (2026-12-08)
- The calendar address is stored encrypted and shown only on request ("Show stored address"); existing addresses are moved on the first start

## 0.5.7 (2026-12-07)
- Translation files in short format; development uses `@iobroker/adapter-dev` and the release script

## 0.5.6 (2026-12-07)
- Object names are translated into all ioBroker languages; existing default names are completed on start
- Configuration tabs fit narrow screens

## 0.5.5 (2026-12-07)
- Rule IDs must be unique regardless of upper/lower case

## 0.5.4 (2026-12-07)
- Missing parent objects (`status`, `rules`, `next`, `previous`) are created
- Objects with custom settings (history, logging) are no longer deleted automatically
- Calendar addresses are removed from error messages; addresses with embedded credentials are rejected
- Rule syntax with English keywords (German keywords still work)
- Admin tab translated into all ioBroker languages; log and error messages in English
- Documentation moved to `doc/`, development notes to `DEVELOPMENT.md`

## 0.5.3 (2026-12-07)
- CI: uses the official ioBroker testing actions (check, adapter, deploy); the npm tarball is still attached to the GitHub release

## 0.5.2 (2026-12-06)
- Object and channel names are bilingual (en/de); log texts and error messages are in English
- README: links to RFC 5545 and the Nextcloud manual

## 0.5.1 (2026-12-06)
- Fix: the status is now written last, so details such as `calendar.eventCount` are already up to date when it changes
- CI: publishing via npm Trusted Publishing, tests on Node 22, 24 and 26 on Linux, Windows and macOS

## 0.5.0 (2026-12-06)
- Rule builder as admin tab "Calendar rules": condition tree with AND/OR/NOT, text view with error position, templates, plain-language summary, live preview as table with merged windows highlighted
- Preview covers 365 days and shows windows whose trail time is still running
- Clear error messages when the URL points to a CalDAV collection (`?export` missing) or a web page
- Admin texts and metadata translated into all ioBroker languages
- Fix: `supportedMessages.custom` was `false`, so `sendTo` commands got no answer

## 0.4.0
- One calendar per instance; objects under `calendar.*`; password and token stored encrypted
- Warning when the process time zone differs from `Europe/Berlin`
- Package and integration tests with `@iobroker/testing`, ESLint, Dependabot

## 0.3.0
- Text syntax for conditions, preview and diagnosis via `sendTo`, templates

## 0.2.0
- Rule engine: condition tree, lead/trail time, anchors, merging, `rules.*` states

## 0.1.0
- iCal sync with cache, failure tolerance, status objects, event expansion
