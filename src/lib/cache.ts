import { createHash } from 'node:crypto';
import type { CacheData } from './types.ts';

/** Kennung der Quelle eines Zwischenspeichers (Adresse und Benutzer), ohne beides im Klartext abzulegen. */
export function sourceKey(url: string, user: string): string {
    return createHash('sha256')
        .update(JSON.stringify([url.trim(), user]))
        .digest('hex');
}

/**
 * Gelesenen Zwischenspeicher prüfen: stammt er von einer anderen Quelle, wird er verworfen. Ein Stand ohne Kennung
 * (bis 0.6.2) bleibt nutzbar, aber ohne ETag/Last-Modified, damit der nächste Abruf den Kalender sicher neu lädt.
 */
export function usableCache(cache: CacheData, key: string): CacheData | null {
    if (typeof cache?.raw !== 'string' || (cache.source && cache.source !== key)) {
        return null;
    }
    return cache.source ? cache : { raw: cache.raw, fetchedAt: cache.fetchedAt };
}
