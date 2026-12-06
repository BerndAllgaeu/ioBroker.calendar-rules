import type { CalendarStatus } from './types.ts';

export interface Health {
    consecutiveFailures: number;
    lastSuccess: number | null;
    lastError: string;
}

export function newHealth(lastSuccess: number | null = null): Health {
    return { consecutiveFailures: 0, lastSuccess, lastError: '' };
}

export function recordSuccess(_h: Health, now: number): Health {
    return { consecutiveFailures: 0, lastSuccess: now, lastError: '' };
}

export function recordFailure(h: Health, message: string): Health {
    return {
        ...h,
        consecutiveFailures: h.consecutiveFailures + 1,
        lastError: message,
    };
}

/** Ein einzelner Fehler ist nur "degraded"; erst ab `threshold` Fehlern in Folge "error". */
export function statusOf(h: Health, threshold: number, enabled = true): CalendarStatus {
    if (!enabled) {
        return 'disabled';
    }
    if (h.consecutiveFailures === 0) {
        return 'ok';
    }
    return h.consecutiveFailures >= threshold ? 'error' : 'degraded';
}

/** Zwischenspeicher gilt als veraltet, wenn der letzte Erfolg laenger als Intervall x Schwelle (mind. 2x) her ist. */
export function isStale(h: Health, now: number, intervalMin: number, threshold: number): boolean {
    if (h.lastSuccess === null) {
        return true;
    }
    return now - h.lastSuccess > intervalMin * 60000 * Math.max(2, threshold);
}

/** Schlechtester Status ueber alle Kalender; deaktivierte zaehlen nicht. */
export function worst(list: CalendarStatus[]): CalendarStatus {
    const active = list.filter(s => s !== 'disabled');
    if (active.includes('error')) {
        return 'error';
    }
    if (active.includes('degraded')) {
        return 'degraded';
    }
    return 'ok';
}
