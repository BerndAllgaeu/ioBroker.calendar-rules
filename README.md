# ioBroker.calendar-rules

![Logo](admin/calendar-rules.png)

Read an iCal calendar, filter its events with rules, and publish derived events with lead and trail time as ioBroker states.

Typical use: heating or lighting that must start **before** a booking begins and stop **after** it ends (holiday home, meeting room, rental).

Deutsche Beschreibung: [doc/de/README.md](doc/de/README.md)

One calendar per instance; use more instances for more calendars. The adapter is young: tested with Nextcloud and Google Calendar so far, feedback on other calendar services is welcome.

## Further information

- iCalendar specification: [RFC 5545](https://www.rfc-editor.org/rfc/rfc5545)
- Nextcloud Calendar (export address, app passwords): [Nextcloud user manual](https://docs.nextcloud.com/server/latest/user_manual/en/groupware/calendar.html)

## Features

- Fetch via `https://` / `webcal://` with Basic auth or Bearer token, fixed interval, ETag / If-Modified-Since, cache in the instance data directory (not served by the web adapter).
- Fault tolerant: single fetch errors give `degraded`, only after a threshold `error`; cache and rules keep working.
- Events with `RRULE`, `EXDATE`, `RECURRENCE-ID`, time zones and all-day events.
- Rules with a condition tree (`and` / `or` / `not`), lead/trail time, time anchors for all-day events, and merging of adjacent windows.
- Rule editor in the **Rules** tab of the instance settings: visual rule builder, text view of the same rule, templates, plain-language summary, live preview (table, merged windows highlighted, reason for every non-match).
- A timeline compares all rules and explains their state at a selected time, including gap rules and unsaved edits.
- No guest data in states unless "output title" is switched on per rule.

## Configuration

| Field | Meaning |
|---|---|
| ICS address | `https://…` or `webcal://…` address of the ICS file, stored encrypted. To look it up later, tick "Show stored address" (the instance must be running). For Nextcloud use the export address: `…/remote.php/dav/calendars/<user>/<calendar>/?export` |
| User / password | Basic auth (stored encrypted). Nextcloud: create an app password |
| Token | Bearer token instead of user/password |
| Interval | fetch interval in minutes (default 15; do not poll more often than needed) |

Where to find the address:

- Google Calendar: calendar settings, "Secret address in iCal format"
- Outlook / Microsoft 365: calendar settings, publish a calendar, ICS link
- iCloud: share the calendar as a public calendar, `webcal://` link

Such an address gives access to the calendar without a password. Do not post it in forums or issues.

Security notes:

- With `http://`, user, password and token are sent unencrypted. Use `https://` if the server supports it.
- Regular expressions (`matches`) run without a time limit against texts that others may write (e.g. booking guests). Avoid nested repetitions such as `(a+)+`, they can block the adapter.

The adapter needs the process time zone to be the local time zone (all-day events are placed on local midnight). In containers set `TZ`, e.g. `Europe/Berlin`; the adapter logs the detected time zone at start.

## Why a custom component

The rule editor needs **Admin 8.0.0 or newer** (custom components are built against the React 19 generation of the admin GUI, `guiApi: 2`).

Connection and general settings use the standard jsonConfig fields. The **Rules** tab of the instance settings contains a custom component (Module Federation, `admin/custom/customComponents.js`), because jsonConfig cannot express what is needed for rules:

- a condition tree with nested `and` / `or` / `not` groups, switchable to a text view of the same rule,
- a live preview of the matching time windows, computed by the running instance from unsaved rules,
- a timeline of all rules with a point-in-time explanation.

The component is part of the settings dialog: changes are saved with the dialog's **Save** button (the instance restarts), and invalid rules block saving. It adapts to narrow screens: rule list and editor sit side by side, on narrow screens they become two pages. There is no separate admin tab any more; an entry left over from an older version is removed when the instance starts.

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

Rules are edited in the **Rules** tab of the instance settings; they are stored in `native.rules`. The condition is plain text (or a JSON model starting with `{`); empty means all events. Keywords can be written in English or German; the text view of the editor shows German keywords for a German system language and English keywords otherwise.

```
title contains "Eigen" and not all-day
(categories in ("Guest", "Family") or location is empty) and start-month between 10 and 4
duration > 2 h and start-weekday in (sat, sun)
```

Inside quotes a backslash escapes the following character. In a regular expression write it twice: `title matches "\\d+"`.

| Field | Operators |
|---|---|
| `title`, `description`, `location`, `categories`, `organizer`, `status`, `uid`, `transparency` | `is`, `contains`, `starts with`, `ends with`, `matches` (regex), `in (…)`, `is empty`, `is not empty`; add `exact` for case sensitive |
| `all-day`, `recurring` | alone or with `not` |
| `duration` (minutes, also `2 h`, `1 d`), `start-weekday` (`mon`…`sun`), `start-time` (`HH:MM`), `start-month` (1–12) | `>`, `<`, `between … and …`, `in (…)`, `is`; ranges with start > end wrap around (month 10 to 4) |
| `start-date` | `>`, `<`, `between YYYY-MM-DD and YYYY-MM-DD` |

Lead/trail time, merge gap and minimum length are entered like in Jira: `90`, `1h 30m`, `1,5h`, `2d`, `1w` (no unit = minutes, 1 d = 24 h, 1 w = 7 d) and shown in the best unit; negative lead/trail shortens. **Anchors** (`HH:MM`) place all-day events on a time of day, e.g. arrival 14:00, departure 10:00. **Merge gap** joins windows with a gap ≤ value; 0 joins overlapping and adjacent windows.

### Gap rules (free periods)

A gap rule has no condition of its own. It is active in the free periods between the windows of another rule (the **source rule**, including its lead and trail time and merge gap), for example to lower the heating during a longer vacancy. **Minimum length** ignores shorter gaps. It publishes the same states as other rules (`phase` is `event` while active).

- Without data (no successful fetch yet, calendar or source rule disabled) it is never active; with outdated data the last known state applies.
- Before the first and after the last known window the gap is open: `start` or `end` is empty. An empty calendar is therefore free.
- The source must not be a gap rule.

### Preview and validation (`sendTo`)

Replies with text are in English; send `lang: "de"` for German.

The timeline uses the calendar data already loaded by the instance, bounded by its configured lookback and horizon. Open gaps and missing previous or next windows therefore mean only that no boundary is known within those data. When data is stale, the last loaded data is used. It does not write states. Titles in the timeline response are included only for rules with `outputTitle` enabled. Non-matches are limited to the 30 nearest loaded events.

| Command | Message | Reply |
|---|---|---|
| `parseRule` | `{ text }` | `{ condition }` or `{ error, pos }` |
| `printRule` | `{ condition, lang? }` | `{ text }` |
| `previewRule` | `{ rule, rules?, days?, withMisses? }` (`rules`: unsaved rules in which a gap rule finds its source) | hits with window, non-matches with reasons (default 365 days) |
| `timeline` | `{ start, end, at, rules?, lang? }` (Unix milliseconds; range up to 366 days; optional unsaved rules) | calendar events, rule windows and point-in-time diagnostics, or `{ error }` |
| `describeRule` | `{ rule, rules? }` | plain-language sentence |
| `validateRules` | `{ rules }` | `{ errors }` |
| `previewAll` | `{ lang? }` | `{ result }`: one line per running rule |
| `templates` | `{ lang? }` | ready-made rules |

`previewRule` is meant for editing rules: its hits and non-matches contain event titles even if "output title" is off.

## Changelog

<!--
    Placeholder for the next version (add it at the beginning of the line):
    ### **WORK IN PROGRESS**
-->
### **WORK IN PROGRESS**
- Rule editor moved from its own admin tab into the **Rules** tab of the instance settings (JSON-Config custom component); saving uses the dialog's Save button, invalid rules block saving (#19)
- Requires Admin >= 8.0.0 (was >= 7.6.20)
- The obsolete admin tab entry of older versions is removed when the instance starts (the instance restarts once)
- Disabled or discarded rules no longer keep their last values: their states show "inactive"
- The calendar cache is discarded when the calendar address or user changes; fetching continues even if publishing fails
- Rule editor shows errors when converting a condition fails, new rules get a free ID, dates use the admin language; `templates` replies in English unless `lang: "de"`

### 0.6.2 (2026-12-12)
- Admin tab: lead time, trail time, merge gap and minimum length accept units like `90`, `1h 30m`, `1,5h`, `2d` or `1w` (no unit = minutes) and are shown in the best unit; stored values stay in minutes (#17)
- Admin tab: invalid input shows an error and keeps the stored value; summary line, hit list and gap display use the same compact format (#17)

### 0.6.1 (2026-12-12)
- Admin tab: clearer layout with a rule list next to the editor, showing the state of each rule (active now, disabled, invalid)
- Admin tab: editor in collapsible sections (general, condition, active period, preview) with a short summary and a one-line overview of the rule's windows; the open/closed state is remembered for the browser session
- Admin tab: timeline of all rules with a one-line summary when collapsed, errors shown at the affected rule, fixed save bar with unsaved-changes hint and Ctrl+S, list and editor as two pages on narrow screens (#15)

### 0.6.0 (2026-12-11)
- Add a timeline and point-in-time explanation across all rules, including unsaved edits and gaps
- New rule type "gap": active in longer free periods between the windows of another rule
- The timeline shows the whole period on narrow screens

### 0.5.10 (2026-12-10)
- The 'Calendar rules' tab fits narrow screens: full-width fields, preview as cards, rule tabs with scroll buttons

### 0.5.9 (2026-12-08)
- The calendar cache moved to the instance data directory: before, the web adapter could deliver the whole calendar, without a login if authentication is off
- Invalid rules are rejected reliably; an error in one rule no longer stops the others
- Calendar downloads are limited to 20 MB; only `http`, `https` and `webcal` addresses; warning if credentials are sent over `http`
- An event that cannot be expanded (e.g. repeating every minute) is skipped instead of blocking the calendar
- "Keep past events" accepts 0

Older entries: [CHANGELOG_OLD.md](CHANGELOG_OLD.md)

## License

MIT License

Copyright (c) 2026 BerndAllgaeu <bernd@happach.org>

See [LICENSE](LICENSE) for the full text.
