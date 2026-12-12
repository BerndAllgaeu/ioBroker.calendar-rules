import React from 'react';
import { TextField } from '@mui/material';
import { formatDuration, parseDuration } from './duration';

/**
 * Eingabefeld für Zeitspannen im Jira-Stil ("90", "1h 30m", "2d"); ohne Einheit gelten Minuten.
 * Gültige Eingaben gehen sofort ins Modell (Minuten), beim Verlassen wird in der besten Einheit angezeigt.
 * Ungültige Eingaben ändern den gespeicherten Wert nicht und zeigen einen Fehlertext.
 */
export default function DurationField({
    label,
    helperText,
    value,
    allowNegative,
    onChange,
    t,
}: {
    label: string;
    helperText?: string;
    value: number;
    /** negative Werte erlaubt (Vorlauf/Nachlauf verkürzen dann das Fenster) */
    allowNegative?: boolean;
    onChange: (minutes: number) => void;
    t: (s: string) => string;
}): React.JSX.Element {
    // Eingabeentwurf nur solange das Feld bearbeitet wird; sonst gilt die normalisierte Anzeige des Modells
    const [draft, setDraft] = React.useState<string | null>(null);
    const current = Number(value) || 0;
    const parsed = draft === null ? null : parseDuration(draft, allowNegative);
    const invalid = draft !== null && parsed === null;
    // ändert sich der Wert von außen (z. B. Vorlage), gilt wieder die Anzeige des Modells
    const shown = draft !== null && (invalid || parsed === current) ? draft : formatDuration(current);
    const hint = t('ohne Einheit = Minuten');
    return (
        <TextField
            size="small"
            label={label}
            value={shown}
            error={invalid}
            helperText={invalid ? t('Ungültig, z. B. 90, 1h 30m, 2d') : helperText ? `${helperText} · ${hint}` : hint}
            onChange={ev => {
                const text = ev.target.value;
                setDraft(text);
                const minutes = parseDuration(text, allowNegative);
                if (minutes !== null && minutes !== current) {
                    onChange(minutes);
                }
            }}
            onBlur={() => setDraft(null)}
            onKeyDown={ev => {
                if (ev.key === 'Enter' && !invalid) {
                    setDraft(null);
                }
            }}
        />
    );
}
