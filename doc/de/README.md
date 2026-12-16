# ioBroker.calendar-rules

iCal-Kalender lesen, Termine mit Regeln filtern, daraus abgeleitete Ereignisse mit Vor- und Nachlauf bereitstellen.

[English version](../../README.md)

Ein Kalender je Instanz; weitere Kalender = weitere Instanzen. Der Adapter ist noch jung: bisher mit Nextcloud und Google Kalender getestet, Rückmeldungen zu anderen Kalenderdiensten sind willkommen.

## Funktionen

- Abruf per `https://`/`webcal://` mit Basic-Auth oder Bearer-Token, feste Intervalle, ETag/If-Modified-Since, Zwischenspeicher im Datenverzeichnis der Instanz (wird vom web-Adapter nicht ausgeliefert).
- Die Kalender-Adresse wird verschlüsselt gespeichert und nur auf Wunsch angezeigt (Häkchen „Gespeicherte Adresse anzeigen“). Bei Google („Privatadresse im iCal-Format“), Outlook und iCloud ist sie selbst der Zugangsschlüssel: nicht in Foren oder Issues posten.
- Fehlertoleranz: einzelne Abruffehler → `degraded`, erst ab Schwelle → `error`; Zwischenspeicher und Regeln bleiben erhalten.
- Termine mit `RRULE`, `EXDATE`, `RECURRENCE-ID`, Zeitzonen und ganztägigen Terminen.
- Regeln mit Bedingungsbaum (`und`/`oder`/`nicht`), Vor-/Nachlauf, Zeitanker für ganztägige Termine und Zusammenfassen von Fenstern.

## Konfiguration

| Feld | Bedeutung |
|---|---|
| ICS-Adresse | `https://…`- oder `webcal://…`-Adresse der ICS-Datei. Nachsehen über „Gespeicherte Adresse anzeigen“ (die Instanz muss laufen). Nextcloud: `…/remote.php/dav/calendars/<Benutzer>/<Kalender>/?export` |
| Benutzer / Passwort | Basic-Auth (verschlüsselt gespeichert). Nextcloud: App-Passwort anlegen |
| Token | Bearer-Token statt Benutzer/Passwort |
| Intervall | Abrufintervall in Minuten (Standard 15; nicht öfter als nötig) |

Der Adapter braucht die lokale Zeitzone als Prozess-Zeitzone (ganztägige Termine liegen auf lokaler Mitternacht). In Containern `TZ` setzen, z. B. `Europe/Berlin`; die erkannte Zone steht beim Start im Log.

## Sicherheitshinweise

- Bei `http://` gehen Benutzer, Passwort und Token unverschlüsselt über das Netz. Wenn der Server es kann, `https://` verwenden.
- Reguläre Ausdrücke (`passt auf`) laufen ohne Zeitbegrenzung gegen Texte, die auch Fremde schreiben können (z. B. Buchungsgäste). Verschachtelte Wiederholungen wie `(a+)+` vermeiden, sie können den Adapter blockieren.

## Objekte

| Objekt | Bedeutung |
|---|---|
| `info.connection` | `false` nur bei Status `error` |
| `status.summary` | schlechtester Kalenderstatus: `ok`, `degraded`, `error` |
| `status.lastEvaluation`, `status.nextBoundary` | letzte Auswertung, nächste Fenstergrenze |
| `calendar.status` | `ok`, `degraded`, `error`, `disabled` |
| `calendar.consecutiveFailures`, `calendar.lastError` | Fehler in Folge, letzte Meldung (ohne Zugangsdaten) |
| `calendar.lastSync`, `.lastSuccess`, `.nextSync` | Zeiten (ISO) |
| `calendar.eventCount`, `calendar.stale` | Termine im Zwischenspeicher; Daten veraltet |
| `rules.<id>.active`, `.phase` | innerhalb eines Fensters; `none`, `lead`, `event`, `trail` |
| `rules.<id>.start`, `.end` | aktuelles bzw. nächstes Fenster inkl. Vor-/Nachlauf |
| `rules.<id>.eventStart`, `.eventEnd` | zugehöriger Termin (nach Anker) |
| `rules.<id>.next.start`, `.next.end`, `.previous.end` | nächstes Fenster danach, Ende des letzten |
| `rules.<id>.count`, `.list` | Fenster im Auswertezeitraum; JSON der nächsten 14 Tage |
| `rules.<id>.title` | nur wenn „Titel ausgeben“ an ist (Standard: aus, keine Gastdaten) |

Bei `stale` bleibt der zuletzt berechnete Zustand; Verbraucher werten `status.summary` bzw. `calendar.stale` aus.

## Regeln (Textsyntax)

Regeln bearbeitet man in den Instanzeinstellungen im Reiter **Regeln** (ab Admin 8.0.0): links die Regelliste mit Zustand je Regel (jetzt aktiv, deaktiviert, fehlerhaft), rechts der Editor in Abschnitten (Allgemein, Bedingung, Aktivzeitraum, Vorschau); auf schmalen Bildschirmen sind Liste und Editor zwei Seiten. Gespeichert wird mit dem Speichern-Knopf des Dialogs; ungültige Regeln verhindern das Speichern. Baukasten (Bedingungszeilen mit Auswahllisten, UND/ODER-Gruppen, NICHT), Textansicht derselben Regel, Vorlagen, Klartext-Satz und Live-Vorschau mit Begründung je Nichttreffer. Gespeichert wird in `native.rules`; die Bedingung steht dort als Text (alternativ JSON-Modell, beginnt mit `{`). Leer = alle Termine. Die Schlüsselwörter gehen deutsch oder englisch (`title contains "x" and not all-day`, siehe [englische README](../../README.md)); die Textansicht zeigt bei deutscher Systemsprache die deutschen.

```
titel enthält "Eigen" und nicht ganztägig
(kategorien in ("Gast", "Familie") oder ort ist leer) und beginn-monat zwischen 10 und 4
dauer > 2 h und beginn-wochentag in (sa, so)
```

In Anführungszeichen maskiert ein Backslash das folgende Zeichen. In regulären Ausdrücken doppelt schreiben: `titel passt auf "\\d+"`.

| Feld | Operatoren |
|---|---|
| `titel`, `beschreibung`, `ort`, `kategorien`, `organisator`, `status`, `uid`, `transparenz` | `ist`, `enthält`, `beginnt mit`, `endet mit`, `passt auf` (Regex), `in (…)`, `ist leer`, `ist nicht leer`; Zusatz `genau` = Groß-/Kleinschreibung beachten |
| `ganztägig`, `wiederkehrend` | allein oder mit `nicht` |
| `dauer` (min, auch `2 h`, `1 d`), `beginn-wochentag` (`mo`…`so`), `beginn-uhrzeit` (`HH:MM`), `beginn-monat` (1–12) | `>`, `<`, `zwischen … und …`, `in (…)`, `ist`; Bereiche mit Anfang > Ende laufen über den Umbruch (Monat 10 bis 4) |
| `beginn-datum` | `>`, `<`, `zwischen JJJJ-MM-TT und JJJJ-MM-TT` |

Vorlauf, Nachlauf, Zusammenfassen und Mindestlänge werden wie in Jira eingegeben: `90`, `1h 30m`, `1,5h`, `2d`, `1w` (ohne Einheit = Minuten, 1 d = 24 h, 1 w = 7 d) und in der besten Einheit angezeigt; negativer Vorlauf/Nachlauf verkürzt. **Anker** (`HH:MM`) legen ganztägige Termine auf eine Uhrzeit, z. B. Anreise 14:00, Abreise 10:00. **Zusammenfassen** verbindet Fenster mit Lücke ≤ Wert; Standard 0 verbindet überlappende und nahtlose Fenster.

### Lücken-Regeln (freie Zeiten)

Eine Lücken-Regel hat keine eigene Bedingung. Sie ist in den freien Zeiten zwischen den Fenstern einer anderen Regel aktiv (der **Quellregel**, samt Vor-/Nachlauf und Zusammenfassen), etwa um bei längerem Leerstand die Heizung weiter abzusenken. Die **Mindestlänge** blendet kürzere Lücken aus. Sie liefert dieselben States wie andere Regeln (`phase` ist `event`, solange sie aktiv ist).

- Ohne Daten (noch kein erfolgreicher Abruf, Kalender oder Quellregel deaktiviert) ist sie nie aktiv; bei veralteten Daten gilt der letzte bekannte Stand.
- Vor dem ersten und nach dem letzten bekannten Fenster ist die Lücke offen: `start` bzw. `end` ist leer. Ein leerer Kalender gilt also als frei.
- Die Quelle darf keine Lücken-Regel sein.

### Vorschau und Prüfung (`sendTo`)

Läuft in derselben Maschine wie der Betrieb, schreibt aber keine States. Texte in den Antworten sind englisch; mit `lang: "de"` deutsch.

Die Zeitleiste im Regel-Editor vergleicht alle Regeln einschließlich ungespeicherter Änderungen. Ein Klick oder die Eingabe eines Zeitpunkts zeigt Phasen, zugehörige Termine, benachbarte Fenster und Gründe für Nichttreffer. Bei Lücken erscheinen Quellfenster und Mindestlänge. Verwendet werden ausschließlich die von der Instanz bereits geladenen Kalenderdaten innerhalb des eingestellten Rückblicks und Horizonts; offene Lücken und fehlende Nachbarfenster bedeuten daher nur, dass keine Grenze bekannt ist. Bei veralteten Daten gilt der zuletzt geladene Stand. Die Timeline-Antwort enthält Titel nur bei eingeschalteter Titelausgabe; Nichttreffer sind auf die 30 nächstgelegenen geladenen Termine begrenzt.

| Befehl | Nachricht | Antwort |
|---|---|---|
| `parseRule` | `{ text }` | `{ condition }` oder `{ error, pos }` |
| `printRule` | `{ condition, lang? }` | `{ text }` |
| `previewRule` | `{ rule, rules?, days?, withMisses? }` (`rules`: ungespeicherte Regeln, in denen eine Lücken-Regel ihre Quelle findet) | Treffer mit Fenster, Nichttreffer mit Begründung je Bedingung |
| `timeline` | `{ start, end, at, rules?, lang? }` (Unix-Millisekunden; höchstens 366 Tage; optional ungespeicherte Regeln) | Termine, Regelfenster und Diagnose zum Zeitpunkt oder `{ error }` |
| `describeRule` | `{ rule, rules? }` | Klartext-Satz |
| `validateRules` | `{ rules }` | `{ errors }` |
| `previewAll` | `{ lang? }` | `{ result }`: eine Zeile je laufender Regel |
| `templates` | `{ lang? }` | Vorlagen als fertige Regeln |

`previewRule` dient dem Bearbeiten von Regeln: Treffer und Nichttreffer enthalten Termintitel auch ohne „Titel ausgeben“.

Der Regel-Editor nutzt dieselben Befehle.

Entwicklung: siehe [DEVELOPMENT.md](../../DEVELOPMENT.md). Änderungen: siehe Changelog in der [englischen README](../../README.md).

## Lizenz

MIT
