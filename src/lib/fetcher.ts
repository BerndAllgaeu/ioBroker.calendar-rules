export interface FetchSource {
    url: string;
    user?: string;
    password?: string;
    token?: string;
    timeoutMs: number;
}

export interface Validators {
    etag?: string;
    lastModified?: string;
}

export type FetchResult = { kind: 'notModified' } | { kind: 'ok'; text: string; etag?: string; lastModified?: string };

type FetchFn = (
    url: string,
    init: Record<string, unknown>,
) => Promise<{
    status: number;
    ok: boolean;
    headers: { get(name: string): string | null };
    text(): Promise<string>;
}>;

/** webcal(s):// ist nur ein Schema-Alias fuer http(s). */
export function normalizeUrl(url: string): string {
    return url
        .trim()
        .replace(/^webcals:\/\//i, 'https://')
        .replace(/^webcal:\/\//i, 'https://');
}

/** Holt einen ICS-Export; sendet ETag/Last-Modified zurueck. Wirft bei Fehlern, nie mit Zugangsdaten in der Meldung. */
export async function fetchIcs(src: FetchSource, known: Validators, fetchFn: FetchFn = fetch): Promise<FetchResult> {
    const headers: Record<string, string> = {
        Accept: 'text/calendar, text/plain, */*',
    };
    if (src.token) {
        headers.Authorization = `Bearer ${src.token}`;
    } else if (src.user || src.password) {
        headers.Authorization = `Basic ${Buffer.from(`${src.user || ''}:${src.password || ''}`).toString('base64')}`;
    }
    if (known.etag) {
        headers['If-None-Match'] = known.etag;
    }
    if (known.lastModified) {
        headers['If-Modified-Since'] = known.lastModified;
    }
    let res;
    try {
        res = await fetchFn(normalizeUrl(src.url), {
            headers,
            signal: AbortSignal.timeout(src.timeoutMs),
            redirect: 'follow',
        });
    } catch (e) {
        const err = e as Error;
        throw new Error(
            err.name === 'TimeoutError'
                ? `Zeitueberschreitung nach ${src.timeoutMs} ms`
                : `Verbindung fehlgeschlagen: ${err.message}`,
        );
    }
    if (res.status === 304) {
        return { kind: 'notModified' };
    }
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    return {
        kind: 'ok',
        text: await res.text(),
        etag: res.headers.get('etag') || undefined,
        lastModified: res.headers.get('last-modified') || undefined,
    };
}
