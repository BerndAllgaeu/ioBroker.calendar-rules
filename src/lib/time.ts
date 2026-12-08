export const DAY = 86400000;

/** Zeitstempel (ms) als ISO-Text; ohne Zeitpunkt ein leerer Text. */
export function iso(t: number | null): string {
    return t === null ? '' : new Date(t).toISOString();
}
