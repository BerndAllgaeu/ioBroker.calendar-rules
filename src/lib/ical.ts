import nodeIcal from 'node-ical';
import type { CalEvent } from './types.ts';

const MAX_EVENTS = 100000;

function text(value: unknown): string {
    const v = value && typeof value === 'object' && 'val' in value ? value.val : value;
    if (v === undefined || v === null) {
        return '';
    }
    return typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v);
}

function organizer(value: unknown): string {
    if (!value) {
        return '';
    }
    if (typeof value === 'string') {
        return value;
    }
    const o = value as { val?: string; params?: { CN?: string } };
    return o.params?.CN || o.val || '';
}

/**
 * ICS-Text -> Termine im Zeitraum [from, to]. Wiederholungen, Ausnahmen und geaenderte Einzeltermine werden aufgeloest.
 * Wirft, wenn der Text kein Kalender ist. Termine, die sich nicht aufloesen lassen (z. B. stuendliche Wiederholung
 * ueber Monate), werden ausgelassen und an `onSkip` gemeldet.
 */
export function parseCalendar(
    raw: string,
    from: Date,
    to: Date,
    onSkip: (uid: string, reason: string) => void = () => {},
): CalEvent[] {
    if (typeof raw !== 'string' || !raw.includes('BEGIN:VCALENDAR') || !raw.includes('END:VCALENDAR')) {
        const head = typeof raw === 'string' ? raw.slice(0, 2000) : '';
        if (/multistatus|<d:|<D:|DAV:/.test(head)) {
            throw new Error(
                'Response is not a calendar but a CalDAV reply: for Nextcloud the URL must end with "?export"',
            );
        }
        if (/<html/i.test(head)) {
            throw new Error('Response is not a calendar but a web page (login page or wrong URL?)');
        }
        throw new Error('Response is not a calendar');
    }
    const data = nodeIcal.parseICS(raw);
    const out: CalEvent[] = [];
    for (const item of Object.values(data)) {
        if (!item || item.type !== 'VEVENT') {
            continue;
        }
        const ev = item;
        let instances: ReturnType<typeof nodeIcal.expandRecurringEvent>;
        try {
            instances = nodeIcal.expandRecurringEvent(ev, { from, to, expandOngoing: true });
        } catch (e) {
            onSkip(String(ev.uid), (e as Error).message);
            continue;
        }
        if (out.length + instances.length > MAX_EVENTS) {
            throw new Error(`Calendar has more than ${MAX_EVENTS} events in the evaluation range`);
        }
        for (const inst of instances) {
            const e = inst.event;
            const start = inst.start.getTime();
            let end = inst.end ? inst.end.getTime() : start;
            if (end < start) {
                end = start;
            }
            out.push({
                uid: String(e.uid || ev.uid),
                start,
                end,
                allDay: inst.isFullDay,
                recurring: inst.isRecurring,
                summary: text(e.summary),
                description: text(e.description),
                location: text(e.location),
                categories: Array.isArray(e.categories) ? e.categories.map(String) : [],
                status: String(e.status || '').toUpperCase(),
                transparency: String(e.transparency || '').toUpperCase(),
                organizer: organizer(e.organizer),
            });
        }
    }
    return out.sort((a, b) => a.start - b.start || a.uid.localeCompare(b.uid));
}
