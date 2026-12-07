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

/** Adressen aus Fehlertexten entfernen: sie können Zugangsdaten oder Freigabe-Schlüssel enthalten. */
export function redactUrls(text: string): string {
    return text.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>');
}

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
    const url = normalizeUrl(src.url);
    if (!URL.canParse(url)) {
        throw new Error('Invalid calendar URL');
    }
    if (new URL(url).username || new URL(url).password) {
        throw new Error('Calendar URL must not contain credentials: use the user and password fields');
    }
    let res;
    try {
        res = await fetchFn(url, {
            headers,
            signal: AbortSignal.timeout(src.timeoutMs),
            redirect: 'follow',
        });
    } catch (e) {
        const err = e as Error;
        throw new Error(
            err.name === 'TimeoutError'
                ? `Timeout after ${src.timeoutMs} ms`
                : `Connection failed: ${redactUrls(err.message)}`,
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
