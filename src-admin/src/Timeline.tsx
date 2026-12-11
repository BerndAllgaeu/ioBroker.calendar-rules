import React from 'react';
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import type { RuleRow } from './model';

interface Part {
    start: number;
    end: number;
    eventStart: number;
    eventEnd: number;
    title: string;
}
interface Window {
    start: number | null;
    end: number | null;
    parts: Part[];
}
interface TimelineRule {
    id: string;
    name: string;
    type: 'window' | 'gap';
    disabled: boolean;
    windows: Window[];
    active: boolean;
    phase: 'none' | 'lead' | 'event' | 'trail';
    current?: Window;
    previous?: Window;
    next?: Window;
    before?: Window;
    after?: Window;
    source?: string;
    gapLengthMin?: number | null;
    minLengthMin?: number;
    misses: { title: string; start: number; reasons: string[] }[];
}
export interface TimelineReply {
    error?: string;
    errors?: string[];
    hasData: boolean;
    events: { start: number; end: number }[];
    rules: TimelineRule[];
}
interface Props {
    rules: RuleRow[];
    lang: string;
    t: (key: string) => string;
    send: (message: unknown) => Promise<TimelineReply>;
}

const DAY = 86400000;
const localInput = (timestamp: number): string => {
    const date = new Date(timestamp);
    return new Date(timestamp - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const display = (timestamp: number | null | undefined): string =>
    timestamp == null ? '…' : new Date(timestamp).toLocaleString();
const interval = (window: Window | undefined): string =>
    window ? `${display(window.start)} – ${display(window.end)}` : '…';

export default function Timeline({ rules, lang, t, send }: Props): React.JSX.Element {
    const [start, setStart] = React.useState(() => Date.now() - DAY);
    const [days, setDays] = React.useState(14);
    const [at, setAt] = React.useState(() => Date.now());
    const [reply, setReply] = React.useState<TimelineReply | null>(null);
    const [failure, setFailure] = React.useState(false);
    const end = start + days * DAY;
    const rulesKey = JSON.stringify(rules);

    React.useEffect(() => {
        let cancelled = false;
        const timer = setTimeout(() => {
            void send({ rules: JSON.parse(rulesKey) as RuleRow[], start, end, at, lang })
                .then(result => {
                    if (!cancelled) {
                        setReply(result);
                        setFailure(false);
                    }
                })
                .catch(() => {
                    if (!cancelled) {
                        setFailure(true);
                    }
                });
        }, 300);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [rulesKey, start, end, at, lang, send]);

    const position = (time: number): number => Math.max(0, Math.min(100, ((time - start) / (end - start)) * 100));
    const bar = (
        from: number,
        to: number,
        color: string,
        key: React.Key,
        title?: string,
        border?: string,
    ): React.JSX.Element | null => {
        const left = position(from);
        const right = position(to);
        if (right <= left) {
            return null;
        }
        return (
            <Box
                key={key}
                title={title}
                sx={{
                    position: 'absolute',
                    left: `${left}%`,
                    width: `${right - left}%`,
                    top: 5,
                    height: 22,
                    bgcolor: color,
                    border,
                    boxSizing: 'border-box',
                }}
            />
        );
    };
    const axis = (children: React.ReactNode, label: string): React.JSX.Element => (
        <Box
            aria-label={label}
            onClick={event => {
                const rect = event.currentTarget.getBoundingClientRect();
                setAt(Math.round((start + ((event.clientX - rect.left) / rect.width) * (end - start)) / 60000) * 60000);
            }}
            sx={{
                position: 'relative',
                height: 32,
                bgcolor: 'action.hover',
                cursor: 'crosshair',
                borderBottom: 1,
                borderColor: 'divider',
            }}
        >
            {children}
            {Date.now() >= start && Date.now() < end && (
                <Box
                    sx={{
                        position: 'absolute',
                        left: `${position(Date.now())}%`,
                        top: 0,
                        bottom: 0,
                        borderLeft: '2px dashed',
                        borderColor: 'error.main',
                        pointerEvents: 'none',
                    }}
                />
            )}
            {at >= start && at < end && (
                <Box
                    sx={{
                        position: 'absolute',
                        left: `${position(at)}%`,
                        top: 0,
                        bottom: 0,
                        borderLeft: '2px solid',
                        borderColor: 'text.primary',
                        pointerEvents: 'none',
                    }}
                />
            )}
        </Box>
    );
    return (
        <Box
            component="section"
            sx={{ mt: 3, mb: 3 }}
        >
            <Typography variant="h6">{t('Zeitleiste')}</Typography>
            <Stack
                direction="row"
                spacing={1}
                useFlexGap
                sx={{ my: 2, flexWrap: 'wrap', alignItems: 'center' }}
            >
                <TextField
                    size="small"
                    type="datetime-local"
                    label={t('Beginn')}
                    value={localInput(start)}
                    sx={{ width: { xs: '100%', sm: 'auto' } }}
                    slotProps={{ inputLabel: { shrink: true } }}
                    onChange={event => {
                        const value = new Date(event.target.value).getTime();
                        if (Number.isFinite(value)) {
                            setStart(value);
                        }
                    }}
                />
                <TextField
                    select
                    size="small"
                    label={t('Zeitraum')}
                    value={days}
                    sx={{ minWidth: 140, width: { xs: '100%', sm: 'auto' } }}
                    onChange={event => setDays(Number(event.target.value))}
                >
                    <MenuItem value={14}>14 {t('Tage')}</MenuItem>
                    <MenuItem value={90}>90 {t('Tage')}</MenuItem>
                    <MenuItem value={365}>365 {t('Tage')}</MenuItem>
                </TextField>
                <TextField
                    size="small"
                    type="datetime-local"
                    label={t('Zeitpunkt')}
                    value={localInput(at)}
                    sx={{ width: { xs: '100%', sm: 'auto' } }}
                    slotProps={{ inputLabel: { shrink: true } }}
                    onChange={event => {
                        const value = new Date(event.target.value).getTime();
                        if (Number.isFinite(value)) {
                            setAt(value);
                        }
                    }}
                />
                <Button onClick={() => setAt(Date.now())}>{t('Jetzt')}</Button>
            </Stack>
            {(failure || reply?.error) && <Alert severity="error">{reply?.error || t('Fehler')}</Alert>}
            {reply?.errors && reply.errors.length > 0 && <Alert severity="error">{reply.errors.join(' · ')}</Alert>}
            {reply && !reply.hasData && <Alert severity="warning">{t('Keine Kalenderdaten verfügbar')}</Alert>}
            <Typography
                variant="body2"
                color="text.secondary"
            >
                {t('Nur geladene Kalenderdaten werden berücksichtigt.')}
            </Typography>
            <Typography
                variant="caption"
                color="text.secondary"
            >
                {t('Vorlauf')} / {t('Nachlauf')}: ▧ &nbsp; {t('Termin')}: ■ &nbsp; {t('Zusammengefasst')}: ▣ &nbsp;{' '}
                {t('Jetzt')}: ┊
            </Typography>
            <Box sx={{ overflowX: 'auto', mt: 1 }}>
                <Box
                    sx={{
                        // schmal: Name über der Achse, die ganze Zeitspanne bleibt sichtbar
                        minWidth: { xs: 0, md: 650 },
                        display: 'grid',
                        gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: '150px minmax(500px, 1fr)' },
                        alignItems: 'center',
                    }}
                >
                    <Box sx={{ display: { xs: 'none', md: 'block' } }} />
                    <Stack
                        direction="row"
                        sx={{ justifyContent: 'space-between' }}
                    >
                        <Typography variant="caption">{display(start)}</Typography>
                        <Typography variant="caption">{display(end)}</Typography>
                    </Stack>
                    <Typography variant="body2">{t('Termine')}</Typography>
                    {axis(
                        reply?.events.map((event, index) => bar(event.start, event.end, 'text.secondary', index)),
                        t('Termine'),
                    )}
                    {reply?.rules.map(rule => (
                        <React.Fragment key={rule.id}>
                            <Typography
                                variant="body2"
                                sx={{ pr: 1, overflowWrap: 'anywhere' }}
                            >
                                {rule.name || rule.id}
                            </Typography>
                            {axis(
                                rule.windows.flatMap((window, index) => {
                                    const bars = [
                                        bar(
                                            window.start ?? start,
                                            window.end ?? end,
                                            rule.type === 'gap' ? 'success.main' : 'primary.light',
                                            `w${index}`,
                                            interval(window),
                                            window.parts.length > 1 ? '2px solid' : undefined,
                                        ),
                                    ];
                                    if (rule.type !== 'gap') {
                                        window.parts.forEach((part, partIndex) =>
                                            bars.push(
                                                bar(
                                                    Math.max(part.start, part.eventStart),
                                                    Math.min(part.end, part.eventEnd),
                                                    'primary.dark',
                                                    `${index}-${partIndex}`,
                                                    part.title || interval(window),
                                                ),
                                            ),
                                        );
                                    }
                                    return bars;
                                }),
                                rule.name,
                            )}
                        </React.Fragment>
                    ))}
                </Box>
            </Box>
            <Typography
                variant="h6"
                sx={{ mt: 2 }}
            >
                {t('Was gilt?')} {display(at)}
            </Typography>
            {reply?.rules.map(rule => (
                <Box
                    key={rule.id}
                    sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }}
                >
                    <Typography variant="subtitle2">
                        {rule.name || rule.id}:{' '}
                        {rule.disabled
                            ? t('Deaktiviert')
                            : rule.active
                              ? `${t('Aktiv')} (${t({ lead: 'Vorlauf', event: 'Termin', trail: 'Nachlauf', none: 'Verbindungszeit' }[rule.phase])})`
                              : t('Inaktiv')}
                    </Typography>
                    {rule.current && (
                        <Typography variant="body2">
                            {t('Fenster')}: {interval(rule.current)}
                        </Typography>
                    )}
                    {rule.current?.parts.map((part, index) => (
                        <Typography
                            key={index}
                            variant="body2"
                        >
                            {part.title ? `${part.title}: ` : ''}
                            {display(part.eventStart)} – {display(part.eventEnd)}
                        </Typography>
                    ))}
                    {!rule.active && !rule.disabled && (
                        <Typography variant="body2">
                            {t('Vorheriges Fenster')}: {interval(rule.previous)} · {t('Nächstes Fenster')}:{' '}
                            {interval(rule.next)}
                        </Typography>
                    )}
                    {rule.type === 'gap' && !rule.disabled && (
                        <Typography variant="body2">
                            {t('Quellregel')}: {rule.source} · {t('Vorheriges Fenster')}: {interval(rule.before)} ·{' '}
                            {t('Nächstes Fenster')}: {interval(rule.after)} · {t('Lückenlänge')}:{' '}
                            {rule.gapLengthMin == null ? '…' : `${rule.gapLengthMin} min`} / {t('Mindestlänge (min)')}:{' '}
                            {rule.minLengthMin}
                        </Typography>
                    )}
                    {!rule.active &&
                        rule.misses.map((miss, index) => (
                            <Typography
                                key={index}
                                variant="body2"
                                color="text.secondary"
                            >
                                {miss.title ? `${miss.title}: ` : ''}
                                {display(miss.start)}: {miss.reasons.join(' · ')}
                            </Typography>
                        ))}
                </Box>
            ))}
        </Box>
    );
}
