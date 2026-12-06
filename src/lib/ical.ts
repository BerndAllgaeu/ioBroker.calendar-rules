import nodeIcal from 'node-ical';
import type { CalEvent } from './types.ts';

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
 * Wirft, wenn der Text kein Kalender ist.
 */
export function parseCalendar(raw: string, from: Date, to: Date): CalEvent[] {
    if (typeof raw !== 'string' || !raw.includes('BEGIN:VCALENDAR') || !raw.includes('END:VCALENDAR')) {
        const head = typeof raw === 'string' ? raw.slice(0, 2000) : '';
        if (/multistatus|<d:|<D:|DAV:/.test(head)) {
            throw new Error(
                'Antwort ist kein Kalender, sondern eine CalDAV-Antwort: bei Nextcloud muss die URL auf "?export" enden',
            );
        }
        if (/<html/i.test(head)) {
            throw new Error('Antwort ist kein Kalender, sondern eine Webseite (Anmeldeseite oder falsche URL?)');
        }
        throw new Error('Antwort ist kein Kalender');
    }
    const data = nodeIcal.parseICS(raw);
    const out: CalEvent[] = [];
    for (const item of Object.values(data)) {
        if (!item || item.type !== 'VEVENT') {
            continue;
        }
        const ev = item;
        const instances = nodeIcal.expandRecurringEvent(ev, {
            from,
            to,
            expandOngoing: true,
        });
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
