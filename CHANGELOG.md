# Changelog

## 0.5.0
- E4: Regel-Baukasten als Admin-Tab „Kalender-Regeln“ (React/Vite in `src-admin/`): Bedingungsbaum mit UND/ODER/NICHT, Textansicht mit Fehlerposition, Vorlagen, Klartext-Satz, Live-Vorschau mit Begründung je Nichttreffer; speichert in `native.rules`
- Fehler behoben: `supportedMessages: { custom: false }` schaltete den Nachrichtenkanal ab, `sendTo` blieb unbeantwortet; jetzt `custom: true`
- Klartext-Satz: korrekte Formulierung bei Vor-/Nachlauf 0

## 0.4.0
- Ein Kalender je Instanz; Objekte unter `calendar.*` statt `calendars.<id>.*`; keine Kalenderauswahl in Regeln
- Passwort und Token als verschlüsselte Felder (`encryptedNative`/`protectedNative`)
- Warnung bei abweichender Prozess-Zeitzone
- Meta-Objekt für den Dateispeicher (Zwischenspeicher), `jsonConfig` mit `i18n: false`, `licenseInformation`
- `sendTo`-Befehle als reine Funktion (`src/lib/messages.ts`)
- Tests: Paketprüfung und Integrationstest mit `@iobroker/testing`, Ferienhaus-Szenario (Sommer-/Winterregel, Wechseltag), ESLint, Dependabot

## 0.3.0
- E3: Textsyntax für Bedingungen (Parser und Ausgabe, Fehler mit Position), Vorschau, Diagnose je Bedingung, Klartext-Satz und Vorlagen per `sendTo` (`parseRule`, `printRule`, `previewRule`, `describeRule`, `validateRules`, `templates`, `previewAll`)
- Bedingungen mit Zahlenbereichen über den Umbruch (Beginn-Monat 10 bis 4)
- Admin-Oberflächentexte DE/EN

## 0.2.0
- E2: Regelmaschine (Bedingungsbaum, Vor-/Nachlauf, Anker, Zusammenfassen), `rules.*`-States, Fenstertimer

## 0.1.0
- E1: iCal-Abgleich mit Zwischenspeicher, Fehlertoleranz, Statusobjekte, Terminexpansion
