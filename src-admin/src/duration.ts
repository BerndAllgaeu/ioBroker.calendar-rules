/** Zeitspannen im Jira-Stil: Eingabe wie "1h 30m", Speicherung und Rückfall in Minuten. Ohne React, damit testbar. */

const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 24 * MINUTES_PER_HOUR;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;

/** Einheitenkürzel und -wörter aller Adaptersprachen; "m" ist immer Minuten (wie in Jira) */
const UNITS: Record<string, number> = {
    m: 1,
    min: 1,
    mins: 1,
    minute: 1,
    minuten: 1,
    minutes: 1,
    h: MINUTES_PER_HOUR,
    std: MINUTES_PER_HOUR,
    hr: MINUTES_PER_HOUR,
    hrs: MINUTES_PER_HOUR,
    stunde: MINUTES_PER_HOUR,
    stunden: MINUTES_PER_HOUR,
    hour: MINUTES_PER_HOUR,
    hours: MINUTES_PER_HOUR,
    d: MINUTES_PER_DAY,
    t: MINUTES_PER_DAY,
    tag: MINUTES_PER_DAY,
    tage: MINUTES_PER_DAY,
    day: MINUTES_PER_DAY,
    days: MINUTES_PER_DAY,
    w: MINUTES_PER_WEEK,
    wo: MINUTES_PER_WEEK,
    woche: MINUTES_PER_WEEK,
    wochen: MINUTES_PER_WEEK,
    week: MINUTES_PER_WEEK,
    weeks: MINUTES_PER_WEEK,
};

/** Ein Teil der Eingabe: Zahl (Komma oder Punkt als Dezimaltrenner) und optionale Einheit */
const PART = /^(\d+(?:[.,]\d+)?)\s*([a-zäöü]*)\s*/i;

/**
 * Liest eine Zeitspanne und liefert ganze Minuten, bei ungültiger Eingabe `null`.
 * Eine Zahl ohne Einheit sind Minuten; mehrere Teile werden addiert ("1d 2h 30m").
 * Leere Eingabe ist 0. Ein Tag sind 24 Stunden, eine Woche 7 Tage, Bruchteile von Minuten werden gerundet.
 * Ein führendes "-" macht die ganze Spanne negativ (z. B. "-30m"); nur mit `allowNegative`, sonst ungültig.
 */
export function parseDuration(input: string, allowNegative = false): number | null {
    let rest = input.trim();
    const negative = rest.startsWith('-');
    if (negative) {
        if (!allowNegative) {
            return null;
        }
        rest = rest.slice(1).trimStart();
    }
    if (!rest) {
        return negative ? null : 0;
    }
    let total = 0;
    while (rest) {
        const match = PART.exec(rest);
        if (!match) {
            return null;
        }
        const factor = match[2] ? UNITS[match[2].toLowerCase()] : 1;
        if (!factor) {
            return null;
        }
        total += Number(match[1].replace(',', '.')) * factor;
        rest = rest.slice(match[0].length);
    }
    const minutes = Math.round(negative ? -total : total) || 0;
    return Number.isSafeInteger(minutes) ? minutes : null;
}

/** Stellt Minuten in der besten Einheit dar: 90 -> "1h 30m", 1440 -> "1d", 10080 -> "1w", 0 -> "0m", -30 -> "-30m" */
export function formatDuration(minutes: number): string {
    const value = Math.round(Number(minutes) || 0);
    const total = Math.abs(value);
    const parts = [
        [Math.floor(total / MINUTES_PER_WEEK), 'w'],
        [Math.floor((total % MINUTES_PER_WEEK) / MINUTES_PER_DAY), 'd'],
        [Math.floor((total % MINUTES_PER_DAY) / MINUTES_PER_HOUR), 'h'],
        [total % MINUTES_PER_HOUR, 'm'],
    ] as const;
    const text = parts
        .filter(([value]) => value > 0)
        .map(([value, unit]) => `${value}${unit}`)
        .join(' ');
    return value < 0 ? `-${text}` : text || '0m';
}
