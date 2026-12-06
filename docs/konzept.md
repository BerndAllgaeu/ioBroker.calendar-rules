# Konzept: ioBroker-Adapter für iCal-Kalender mit Regelwerk

Stand: 2026-12-06 · Status: Entwurf, zur Freigabe · Anwendungsfall: belegungsabhängige Heizung eines Ferienhauses

## 1. Ziel

Ein eigener, allgemeingültiger ioBroker-Adapter, der beliebige iCal-Kalender (RFC 5545, URL/`webcal://`, optional Basic/Bearer) liest, die Termine mit einem **einfach bedienbaren, mächtigen Regelwerk** filtert und je Regel ein **abgeleitetes Ereignis** mit parametrierbarem **Vorlauf und Nachlauf** bereitstellt. Erster Anwendungsfall: Belegungskalender eines Ferienhauses (Nextcloud-Kalender „Buchungen“, ganztägige Termine, Anreise 14:00, Abreise 10:00; heute ein Skript, das den Kalender selbst abruft).

**Entschieden (2026-12-06):**

| Thema | Entscheidung |
|---|---|
| Ablage | Eigenes GitHub-Repo, zunächst **privat**; Aufbau nach ioBroker-Konventionen, damit eine spätere Aufnahme ins offizielle Repository möglich bleibt |
| Regel-UX | **Beides:** grafischer Regel-Baukasten und Textansicht derselben Regel, umschaltbar, plus Live-Vorschau |
| „Stateless“ | Kalender wird in **festen, einstellbaren Intervallen** gegen die Quelle gesynct und **zwischengespeichert**; einmalige Sync-Fehler führen noch nicht zum Fehler; **eigene Objektstruktur für den Adapterstatus** |
| Datenhaltung | Keine besonderen Einschränkungen bei den abgelegten Termindaten; Ereignisse aus der Vergangenheit werden nach **parametrierbarer Frist gelöscht** |

## 2. Abgrenzung zum bestehenden `ical`-Adapter

`ioBroker.ical` 1.21.2 wurde für den Anwendungsfall Ferienhaus-Heizung verworfen: kein Regelwerk mit Vor-/Nachlauf, ein Termin wird als Tabelle abgelegt, bei Abruffehlern liefert er still den Zwischenspeicher. Der neue Adapter löst genau das: explizite Fehlertoleranz mit sichtbarem Status, Regeln als Kern statt Nachtrag.

Name (Annahme, noch nicht gegen das Repository geprüft): `ioBroker.calendar-rules`. `ical` ist vergeben; die Adapter-Suche im Repository zeigte keinen Treffer für den Kandidaten.

## 3. Architektur

```
Quelle (ICS) ──Sync──▶ Cache (Adapter-Dateispeicher) ──Expansion──▶ Instanzen ──Regeln──▶ Fenster ──▶ States
   Intervall je Kalender      ETag/If-Modified-Since      RRULE, EXDATE,        Filter        Vor-/Nachlauf,
   Fehlertoleranz N           überlebt Neustart           RECURRENCE-ID, TZ     (Baum)        Zusammenfassen
```

- **Sync:** je Kalender eigenes Intervall (Minuten), `ETag`/`If-Modified-Since`, Timeout, Wiederholung beim nächsten Intervall. Ein Fehler zählt hoch (`consecutiveFailures`); erst ab Schwelle N (Standard 3) wechselt der Status auf `error`. Davor `degraded` (sichtbar, aber ohne Alarm). Nach Erfolg zurück auf `ok`.
- **Cache:** zuletzt erfolgreich gelesene Rohdaten im Dateispeicher der Instanz (`writeFile`), damit Neustart und Netzausfall nichts verlieren. Der Abgleich ersetzt den Cache vollständig (gelöschte Termine verschwinden).
- **Expansion:** Wiederholungen (`RRULE`), Ausnahmen (`EXDATE`), geänderte Einzeltermine (`RECURRENCE-ID`), Zeitzonen (`VTIMEZONE`, IANA), ganztägige Termine (`VALUE=DATE`, Ende exklusiv). Horizont einstellbar (Standard 400 Tage voraus).
- **Auswertung:** reine Funktion `f(Instanzen, Regeln, Jetzt)`. Ein Timer springt jeweils zur nächsten Fenstergrenze, zusätzlich Minutentakt als Sicherung; kein Zustand wandert zwischen Läufen außer dem Cache.
- **Aufräumen:** Instanzen und States, deren Fenster länger als `retentionDays` (Standard 30) vorbei sind, werden entfernt; die History liegt ohnehin in InfluxDB.
- **Umsetzung:** TypeScript, `@iobroker/adapter-core`, Parser/Regelmaschine als reine Bibliothek ohne ioBroker-Abhängigkeit (testbar mit `node --test`), Parser-Kandidat `node-ical` (Lizenz und RRULE-Qualität vor der Wahl prüfen).

## 4. Objektstruktur

```
calendar-rules.0
├─ info.connection                 Indikator: mindestens ein Kalender ok
├─ status                          Adapterstatus (eigene Struktur)
│  ├─ summary                      ok | degraded | error  (schlechtester Kalender)
│  ├─ lastEvaluation               ISO-Zeit der letzten Auswertung
│  └─ nextBoundary                 nächste Fenstergrenze über alle Regeln
├─ calendar                        (ein Kalender je Instanz, siehe Entscheidung 2026-12-06)
│  ├─ status                       ok | degraded | error | disabled
│  ├─ lastSync / lastSuccess       ISO-Zeit
│  ├─ consecutiveFailures          Zahl
│  ├─ lastError                    Text, leer wenn ok
│  ├─ nextSync                     ISO-Zeit
│  ├─ eventCount                   Termine im Cache
│  └─ stale                        true, wenn lastSuccess älter als 2 × Intervall × N
└─ rules.<id>
   ├─ active                       boolean, jetzt innerhalb eines Fensters
   ├─ start / end                  aktuelles bzw. nächstes Fenster (inkl. Vor-/Nachlauf)
   ├─ eventStart / eventEnd        zugehöriger Kalendertermin (ohne Vor-/Nachlauf)
   ├─ phase                        none | lead | event | trail
   ├─ next.start / next.end        nächstes Fenster danach
   ├─ previous.end                 Ende des letzten Fensters
   ├─ count                        Treffer im Horizont
   └─ list                         JSON: Fenster der nächsten Tage (Titel, Beginn, Ende, Phase)
```

`phase` trennt Vorlauf, eigentlichen Termin und Nachlauf, damit z. B. die Heizung beim Vorlauf anders reagiert als beim Termin. Alle Zeiten ISO-8601 mit Offset; Kalenderfehler setzen nur `calendar.*` und `status.*`, nie still `rules.*.active` auf einen falschen Wert: bei `stale` bleibt der zuletzt berechnete Zustand erhalten (Hochheizen erlaubt, nie Absenken liegt in der Verantwortung des Verbrauchers, der `status.summary` auswertet).

## 5. Regelwerk

### 5.1 Modell

Eine **Regel** (= abgeleitetes Ereignis) besteht aus:

| Teil | Inhalt |
|---|---|
| Name, ID | frei wählbar; ID wird als Objekt-ID genutzt |
| Quelle | ein oder mehrere Kalender |
| Bedingung | Baum aus Bedingungen mit `UND` / `ODER` / `NICHT` |
| Vorlauf, Nachlauf | Dauer (Minuten/Stunden/Tage), je Regel; optional **Anker**, siehe unten |
| Zusammenfassen | Fenster mit Lücke ≤ X zu einem verbinden (z. B. Wechsel am selben Tag) |
| Ausgabe | welche Felder (Titel, Ort, …) als States erscheinen |

**Bedingung** = `Feld · Operator · Wert`:

| Feld | Beispiele |
|---|---|
| Titel, Beschreibung, Ort, Kategorien, Organisator, Status, UID | enthält, ist, beginnt/endet mit, Regex, in Liste, leer / nicht leer |
| Ganztägig, wiederkehrend, Zeitangabe `FREI`/`BESCHÄFTIGT` | ja / nein |
| Dauer, Beginn-Wochentag, Beginn-Uhrzeit, Beginn-Datum | `>`, `<`, zwischen, Wochentage |
| Kalender | ist … |
| Eigene `X-`-Eigenschaft | wie Text |

Textvergleiche ohne Beachtung von Groß-/Kleinschreibung (umschaltbar).

### 5.2 Vor- und Nachlauf mit Zeitanker

Belegungskalender enthalten **ganztägige** Termine; Vorheizen soll aber „6 h vor 14:00 Uhr“ heißen. Darum je Regel optional:

- **Anker Beginn / Anker Ende:** Uhrzeit, auf die ein ganztägiger Termin gelegt wird (z. B. 14:00 / 10:00); bei Terminen mit Uhrzeit wirkt der Anker nicht.
- Vorlauf wird **vor dem Beginn**, Nachlauf **nach dem Ende** gerechnet; negative Werte (Fenster verkürzen) sind erlaubt.
- Sonderfall „Winter-Vorlauf nach langem Leerstand“ ist **kein** Adapterthema: zwei Regeln mit unterschiedlichem Vorlauf und einer Bedingung „Beginn-Monat“ bilden es ab; die Leerstandslogik bleibt im Heizungsskript.

### 5.3 UX-Konzept („einfach und mächtig“)

1. **Start mit Vorlagen:** Beim Anlegen einer Regel Auswahl wie „Alle Termine“, „Nur ganztägige“, „Titel enthält …“, „Belegung mit Anreise-/Abreisezeit“. Jede Vorlage ist nur eine fertig ausgefüllte Regel, nichts Magisches.
2. **Baukasten:** Bedingungszeilen mit Auswahllisten (Feld, Operator) und Wert; `UND`/`ODER`-Gruppen per Schaltfläche, `NICHT` per Schalter. Felder und Werte schlagen Inhalte aus dem echten Kalender vor (vorhandene Kategorien, häufige Titel).
3. **Textansicht:** dieselbe Regel als lesbarer Ausdruck, z. B. `titel enthält "Eigen" und nicht ganztägig`, bearbeitbar und rückkonvertierbar. Fehler werden mit Position und Klartext gemeldet. Baukasten und Text speichern dasselbe JSON-Modell, nichts geht beim Umschalten verloren.
4. **Live-Vorschau:** Beim Tippen sofort die Treffer der nächsten 365 Tage als Liste mit Fenster (Vorlauf · Termin · Nachlauf) und Anzahl; Nichttreffer einblendbar mit **Begründung je Bedingung** („Titel enthält ‚Eigen‘: nein“). So wird „warum fehlt mein Termin?“ ohne Rätselraten beantwortbar.
5. **Klartext-Satz:** jede Regel erklärt sich selbst („Gilt für Termine im Kalender Buchungen, deren Titel … ; Fenster beginnt 6 h vor 14:00 Uhr am Anreisetag und endet 10:00 Uhr am Abreisetag.“).
6. **Prüfung beim Speichern:** ungültige Regex, leere Namen, doppelte IDs, Regeln ohne Kalender werden vor dem Speichern markiert, nicht erst im Log.
7. **Testen ohne Wirkung:** Vorschau und Textprüfung laufen per `sendTo` im Adapter (gleiche Maschine wie im Betrieb), schreiben aber keine States.

Admin-Oberfläche: `jsonConfig` für Kalenderliste und Allgemeines (Tabelle), der Regel-Editor als **Custom-Komponente** (jsonConfig-Erweiterung, React), weil Bedingungsbäume und Vorschau mit Standardkomponenten nicht abbildbar sind.

## 6. Etappen

| Etappe | Inhalt | Ergebnis |
|---|---|---|
| E1 | Repo anlegen (Gerüst nach `@iobroker/create-adapter`), Parser/Expansion, Cache, Sync mit Fehlertoleranz, Objektstruktur | Kalenderstatus sichtbar, Termine im Cache |
| E2 | Regelmaschine (Bedingungsbaum, Vor-/Nachlauf, Anker, Zusammenfassen), States, Timer, Aufräumen | `rules.*` korrekt, voll getestet mit synthetischem Buchungskalender als Fixture (ohne Gastdaten) |
| E3 | Admin: Kalender- und Regeltabelle, Textsyntax, Vorschau per `sendTo` | benutzbar, noch ohne Baukasten |
| E4 | Baukasten, Vorlagen, Diagnose je Bedingung, Texte (DE/EN) | UX-Ziel erreicht |
| E5 | Erster Produktiveinsatz: Heizungsskript liest `rules.*` statt Kalender; Vergleich mit altem Ergebnis, dann umschalten | Skriptteil `parseCalendar`/`fetchCalendar` entfällt |
| E6 | Community-Reife: adapter-checker, Tests/CI, Lizenz, README, Übersetzungen, Repository-Anforderungen | bei Freigabe Antrag ins offizielle Repository |

## 7. Offene Punkte und Annahmen

- Name `calendar-rules` ungeprüft (Repository-Vorgaben für Namen vor dem Anlegen prüfen).
- **Entschieden (2026-12-06):** Name `calendar-rules`; Parser `node-ical` mit Testkorpus (Nextcloud-Export, Wiederholungstermine, Zeitzonen), in E1 per Test bestätigt, Lizenz prüfen.
- Fehlerschwelle N und Intervalle sind Startwerte (N = 3, Intervall 15 min wie heute), im Adapter einstellbar.
- **Entschieden (2026-12-06) Gastdaten:** Jedes abgeleitete Ereignis trägt den in der Adapter-Konfiguration festgelegten Regelnamen (z. B. „Belegung“), nicht den Kalendertitel. Datenschutz wird über die Löschfrist (`retentionDays`) erreicht; Betreiber ist alleiniger Nutzer. Ob Titel/Beschreibung zusätzlich als State ausgegeben werden, ist je Regel schaltbar; Vorgabe im Adapter: aus (nur Namen und Zeiten). Die Zusage „keine Gastdaten“ ist damit weiter erfüllt, solange der Betreiber die Ausgabe nicht einschaltet.
- **Entschieden (2026-12-06) Installation:** Tarball als Release-Asset per CI (GitHub Actions) aus dem privaten Repo, Installation per Datei/URL (`iobroker url`). Mit öffentlichem Repo entfällt der Token für den Download.
- Das private GitHub-Repo wurde noch **nicht** angelegt.

- **Entschieden (2026-12-06) Ein Kalender je Instanz:** Je ioBroker-Instanz genau ein Kalender; weitere Kalender sind weitere Instanzen. Regeln beziehen sich stets auf den Kalender der Instanz (kein Feld „Kalender“ in Regeln und Bedingungen). Passwort und Token liegen als eigene Felder (`password`, `token`) in `encryptedNative`/`protectedNative`. Bei mehreren Kalendern kann eine Regel nicht über Instanzen hinweg zusammenfassen.
