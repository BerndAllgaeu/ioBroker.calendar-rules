/** Ein einzelner Termin (bereits expandiert, eine Wiederholung = ein Eintrag). Zeiten in ms seit Epoche. */
export interface CalEvent {
    uid: string;
    start: number;
    end: number;
    allDay: boolean;
    recurring: boolean;
    summary: string;
    description: string;
    location: string;
    categories: string[];
    status: string;
    transparency: string;
    organizer: string;
}

/** Zwischengespeicherter Stand eines Kalenders (Rohdaten, damit neu expandiert werden kann). */
export interface CacheData {
    raw: string;
    etag?: string;
    lastModified?: string;
    fetchedAt: number;
    /** Kennung von Adresse und Benutzer, siehe lib/cache.ts */
    source?: string;
}

export type CalendarStatus = 'ok' | 'degraded' | 'error' | 'disabled';
