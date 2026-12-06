# Testinstanz (Podman)

Lokale ioBroker-Instanz mit `@iobroker/dev-server` (js-controller 7.2.5, Admin, Node 24). Der Container `cr-test` bindet das Repo ein; die Instanzdaten liegen in `.dev-server/` (nicht im Git).

```bash
# einmalig: Container starten (setzt die Instanz auf, danach Admin unter http://127.0.0.1:8081)
podman run -d --name cr-test --network host -e TZ=Europe/Berlin -v "$PWD":/adapter:Z -w /adapter docker.io/library/node:24-bookworm \
  sh -c 'npm ci && npm run build && npx -y @iobroker/dev-server setup -j 7.2.5 && npx -y @iobroker/dev-server run'
# Kalenderquelle mit schaltbarem Verhalten (Basic-Auth user:pass)
node scripts/testserver.mjs 8099
curl localhost:8099/_mode/500      # ok | 404 | 500 | hang | html
# Codestand neu bauen, installieren, neu starten
scripts/devinstall.sh
# Zustaende lesen / Objekte aendern
scripts/devctl.sh state get calendar-rules.0.rules.belegung.active
```

Hinweise:
- `dev-server watch` kollidiert mit dem Neustart durch den Controller (`ADAPTER_ALREADY_RUNNING`); für Tests `run` plus `scripts/devinstall.sh` verwenden.
- Der Admin merkt sich Konfiguration beim Laden; nach Änderungen per CLI die Seite neu laden.
- Passwörter nur über den Admin eintragen (er verschlüsselt); per `object extend` wären sie Klartext.

## Ergebnisse des ersten Laufs (0.4.0)

| Prüfung | Ergebnis |
|---|---|
| Instanz startet, Objekte `calendar.*`, `status.*`, `rules.*` entstehen | ok |
| Passwort aus dem Admin liegt verschlüsselt (`$/aes-…`) in der Konfiguration, Abruf mit Basic-Auth gelingt | ok |
| Regel „Belegung“ (Anker 14:00/10:00, Vorlauf 6 h): Fenster und Phase stimmen | ok |
| HTTP 500: `degraded` (1 und 2 Fehler), `error` ab 3, `info.connection=false`, Regeln rechnen aus dem Zwischenspeicher weiter | ok |
| Erholung nach Fehlern: Status `ok`, Fehlerzähler 0 | ok |
| Neustart bei hängender Quelle: Zwischenspeicher wird geladen, Regeln sofort aktiv | ok |

Beim ersten Lauf gefunden und behoben: (1) Dateispeicher verlangt ein Meta-Objekt der Instanz (`instanceObjects` und Anlage beim Start), (2) `jsonConfig.json` brauchte `"i18n": false`.

Danach gefunden: `supportedMessages: { custom: false }` in `io-package.json` schaltete den `sendTo`-Kanal ab (js-controller wertet das aus, auch mit `messagebox: true`); Behoben mit `custom: true`. Die enge Regeltabelle der jsonConfig wurde durch den Admin-Tab ersetzt. Nach Änderungen an `io-package.json` ohne neue Versionsnummer übernimmt `iob url` die Instanzobjekte nicht; dann `scripts/devctl.sh object extend …` oder Version erhöhen.

Admin-Tab **Kalender-Regeln** (`http://127.0.0.1:8081/adapter/calendar-rules/tab_m.html?0`): lädt die Regel aus `native.rules`, Baukasten und Textansicht zeigen dieselbe Regel, Fehler mit Position, Klartext-Satz und Vorschau mit Begründung kommen per `sendTo` aus dem laufenden Adapter – ok. Speichern geprüft: Änderung des Vorlaufs landet als Text-Bedingung in `native.rules`, der Adapter startet neu.
