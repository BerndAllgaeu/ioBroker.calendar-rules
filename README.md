# ioBroker.calendar-rules

![Logo](admin/calendar-rules.png)

Read an iCal calendar, filter its events with rules, and publish derived events with lead and trail time as ioBroker states.

Typical use: heating or lighting that must start **before** a booking begins and stop **after** it ends (holiday home, meeting room, rental).

Deutsche Beschreibung: [docs/README.de.md](docs/README.de.md) · Design notes (German): [docs/konzept.md](docs/konzept.md)

**Status 0.5.3.** One calendar per instance; use more instances for more calendars. The adapter is young and has so far only run in a local test instance.

## Further information

- iCalendar specification: [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545)
- Nextcloud Calendar (export address, app passwords): [Nextcloud user manual](https://docs.nextcloud.com/server/latest/user_manual/en/groupware/calendar.html)

## Features

- Fetch via `https://` / `webcal://` with Basic auth or Bearer token, fixed interval, ETag / If-Modified-Since, cache in the instance file storage.
- Fault tolerant: single fetch errors give `degraded`, only after a threshold `error`; cache and rules keep working.
- Events with `RRULE`, `EXDATE`, `RECURRENCE-ID`, time zones and all-day events.
- Rules with a condition tree (`and` / `or` / `not`), lead/trail time, time anchors for all-day events, and merging of adjacent windows.
- Admin tab **Calendar rules**: visual rule builder, text view of the same rule, templates, plain-language summary, live preview (table, merged windows highlighted, reason for every non-match).
- No guest data in states unless "output title" is switched on per rule.

## Configuration

| Field | Meaning |
|---|---|
| URL | `https://…` or `webcal://…` address of the ICS file. For Nextcloud use the export address: `…/remote.php/dav/calendars/<user>/<calendar>/?export` |
| User / password | Basic auth (stored encrypted). Nextcloud: create an app password |
| Token | Bearer token instead of user/password |
| Interval | fetch interval in minutes (default 15; do not poll more often than needed) |

The adapter needs the process time zone to be the local time zone (all-day events are placed on local midnight). In containers set `TZ`, e.g. `Europe/Berlin`; the adapter logs the detected time zone at start.

## Objects

| Object | Meaning |
|---|---|
| `info.connection` | `false` only in status `error` |
| `status.summary` | worst calendar status: `ok`, `degraded`, `error` |
| `status.lastEvaluation`, `status.nextBoundary` | last evaluation, next window boundary |
| `calendar.status` | `ok`, `degraded`, `error`, `disabled` |
| `calendar.consecutiveFailures`, `calendar.lastError` | failures in a row, last message (no credentials) |
| `calendar.lastSync`, `.lastSuccess`, `.nextSync` | times (ISO) |
| `calendar.eventCount`, `calendar.stale` | events in cache; data outdated |
| `rules.<id>.active`, `.phase` | inside a window; `none`, `lead`, `event`, `trail` |
| `rules.<id>.start`, `.end` | current or next window including lead/trail |
| `rules.<id>.eventStart`, `.eventEnd` | the underlying event (after anchors) |
| `rules.<id>.next.start`, `.next.end`, `.previous.end` | the window after the current one, end of the last window |
| `rules.<id>.count`, `.list` | windows in the evaluation range; JSON of the next 14 days |
| `rules.<id>.title` | only if "output title" is on (default: off) |

While `stale`, the last computed state is kept; consumers should check `status.summary` or `calendar.stale`.

## Rules (text syntax)

Rules are edited in the admin tab; they are stored in `native.rules`. The condition is plain text (or a JSON model starting with `{`); empty means all events. The syntax is German:

```
titel enthält "Eigen" und nicht ganztägig
(kategorien in ("Gast", "Familie") oder ort ist leer) und beginn-monat zwischen 10 und 4
dauer > 2 h und beginn-wochentag in (sa, so)
```

| Field | Operators |
|---|---|
| `titel` (summary), `beschreibung`, `ort`, `kategorien`, `organisator`, `status`, `uid`, `transparenz` | `ist`, `enthält`, `beginnt mit`, `endet mit`, `passt auf` (regex), `in (…)`, `ist leer`, `ist nicht leer`; `genau` = case sensitive |
| `ganztägig` (all-day), `wiederkehrend` (recurring) | alone or with `nicht` |
| `dauer` (min, also `2 h`, `1 d`), `beginn-wochentag` (`mo`…`so`), `beginn-uhrzeit` (`HH:MM`), `beginn-monat` (1–12) | `>`, `<`, `zwischen … und …`, `in (…)`, `ist`; ranges with start > end wrap around (month 10 to 4) |
| `beginn-datum` | `>`, `<`, `zwischen YYYY-MM-DD und YYYY-MM-DD` |

Lead/trail time is in minutes (negative shortens). **Anchors** (`HH:MM`) place all-day events on a time of day, e.g. arrival 14:00, departure 10:00. **Merge gap** joins windows with a gap ≤ value; 0 joins overlapping and adjacent windows.

### Preview and validation (`sendTo`)

| Command | Message | Reply |
|---|---|---|
| `parseRule` | `{ text }` | `{ condition }` or `{ error, pos }` |
| `printRule` | `{ condition }` | `{ text }` |
| `previewRule` | `{ rule, days?, withMisses? }` | hits with window, non-matches with reasons (default 365 days) |
| `describeRule` | `{ rule }` | plain-language sentence |
| `validateRules` | `{ rules }` | `{ errors }` |
| `templates` | – | ready-made rules |

## Development

```bash
npm ci
npm run lint              # ESLint (@iobroker/eslint-config)
npm run check             # types
npm test                  # unit tests (TZ=Europe/Berlin)
npm run build             # build/ (adapter) and admin/ (React UI from src-admin/)
npm run test:package      # package / io-package checks (@iobroker/testing)
npm run test:integration  # real instance (downloads js-controller to /tmp, needs network)
```

Local test instance with Podman: [docs/testinstanz.md](docs/testinstanz.md) (German).

Release: push a tag `v<version>`; CI attaches the npm tarball to the GitHub release.

## Changelog

<!--
    Placeholder for the next version (add it at the beginning of the line):
    ### **WORK IN PROGRESS**
-->

### 0.5.3 (2026-12-07)
- CI: uses the official ioBroker testing actions (check, adapter, deploy); the npm tarball is still attached to the GitHub release

### 0.5.2 (2026-12-06)
- Object and channel names are bilingual (en/de); log texts and error messages are in English
- README: links to RFC 5545 and the Nextcloud manual

### 0.5.1 (2026-12-06)
- Fix: the status is now written last, so details such as `calendar.eventCount` are already up to date when it changes
- CI: publishing via npm Trusted Publishing, tests on Node 22, 24 and 26 on Linux, Windows and macOS

### 0.5.0 (2026-12-06)
- Rule builder as admin tab "Calendar rules": condition tree with AND/OR/NOT, text view with error position, templates, plain-language summary, live preview as table with merged windows highlighted
- Preview covers 365 days and shows windows whose trail time is still running
- Clear error messages when the URL points to a CalDAV collection (`?export` missing) or a web page
- Admin texts and metadata translated into all ioBroker languages
- Fix: `supportedMessages.custom` was `false`, so `sendTo` commands got no answer

### 0.4.0
- One calendar per instance; objects under `calendar.*`; password and token stored encrypted
- Warning when the process time zone differs from `Europe/Berlin`
- Package and integration tests with `@iobroker/testing`, ESLint, Dependabot

### 0.3.0
- Text syntax for conditions, preview and diagnosis via `sendTo`, templates

### 0.2.0
- Rule engine: condition tree, lead/trail time, anchors, merging, `rules.*` states

### 0.1.0
- iCal sync with cache, failure tolerance, status objects, event expansion

## License

MIT License

Copyright (c) 2026 BerndAllgaeu <bernd@happach.org>

See [LICENSE](LICENSE) for the full text.
