import React from 'react';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import {
    Accordion,
    AccordionDetails,
    AccordionSummary,
    Alert,
    Box,
    Button,
    Chip,
    MenuItem,
    Paper,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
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
    /** meldet jede Antwort nach oben (Fehler und Zustand je Regel für die Regelliste) */
    onReply?: (reply: TimelineReply | null) => void;
}

const DAY = 86400000;
const localInput = (timestamp: number): string => {
    const date = new Date(timestamp);
    return new Date(timestamp - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
/** Kurze Zeitangaben in der Sprache der Oberfläche: Wochentag, Datum, Uhrzeit (Jahr nur, wenn es nicht das laufende ist) */
function makeFormat(lang: string): {
    display: (timestamp: number | null | undefined) => string;
    interval: (window: Window | undefined) => string;
    length: (window: Window | undefined) => string;
} {
    const locale = lang === 'zh-cn' ? 'zh-CN' : lang;
    const thisYear = new Date().getFullYear();
    const display = (timestamp: number | null | undefined): string => {
        if (timestamp == null) {
            return '…';
        }
        const date = new Date(timestamp);
        return date.toLocaleString(locale, {
            weekday: 'short',
            day: '2-digit',
            month: '2-digit',
            ...(date.getFullYear() === thisYear ? {} : { year: 'numeric' }),
            hour: '2-digit',
            minute: '2-digit',
        });
    };
    const unit = (value: number, name: 'day' | 'hour' | 'minute'): string =>
        new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'short' }).format(value);
    return {
        display,
        interval: window => (window ? `${display(window.start)} – ${display(window.end)}` : '…'),
        // Dauer eines Fensters, z. B. "8 Tage 20 Std."; offene Fenster haben keine
        length: window => {
            if (!window || window.start == null || window.end == null) {
                return '';
            }
            const minutes = Math.round((window.end - window.start) / 60000);
            const parts = [
                [Math.floor(minutes / 1440), 'day'],
                [Math.floor((minutes % 1440) / 60), 'hour'],
                [minutes % 60, 'minute'],
            ] as const;
            return parts
                .filter(([value]) => value > 0)
                .slice(0, 2)
                .map(([value, name]) => unit(value, name))
                .join(' ');
        },
    };
}

export default function Timeline({ rules, lang, t, send, onReply }: Props): React.JSX.Element {
    const [start, setStart] = React.useState(() => Date.now() - DAY);
    const [days, setDays] = React.useState(14);
    const [at, setAt] = React.useState(() => Date.now());
    const [reply, setReply] = React.useState<TimelineReply | null>(null);
    const [failure, setFailure] = React.useState(false);
    const end = start + days * DAY;
    const { display, interval, length } = React.useMemo(() => makeFormat(lang), [lang]);
    const rulesKey = JSON.stringify(rules);

    React.useEffect(() => {
        let cancelled = false;
        const timer = setTimeout(() => {
            void send({ rules: JSON.parse(rulesKey) as RuleRow[], start, end, at, lang })
                .then(result => {
                    if (!cancelled) {
                        setReply(result);
                        onReply?.(result);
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
    }, [rulesKey, start, end, at, lang, send, onReply]);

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
    const swatch = (sx: object, label: string): React.JSX.Element => (
        <Stack
            direction="row"
            spacing={0.5}
            sx={{ alignItems: 'center' }}
        >
            <Box
                aria-hidden
                sx={{ width: 16, height: 10, boxSizing: 'border-box', ...sx }}
            />
            <Typography
                variant="caption"
                color="text.secondary"
            >
                {label}
            </Typography>
        </Stack>
    );
    const status = (rule: TimelineRule): string =>
        rule.disabled
            ? t('Deaktiviert')
            : rule.active
              ? `${t('Aktiv')} (${t({ lead: 'Vorlauf', event: 'Termin', trail: 'Nachlauf', none: 'Verbindungszeit' }[rule.phase])})`
              : t('Inaktiv');
    const line = (label: string, window: Window | undefined): React.JSX.Element => (
        <Typography variant="body2">
            <Typography
                component="span"
                variant="body2"
                color="text.secondary"
            >
                {label}:{' '}
            </Typography>
            {interval(window)}
            {length(window) && ` (${length(window)})`}
        </Typography>
    );
    return (
        <Accordion
            defaultExpanded
            disableGutters
            variant="outlined"
        >
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Typography
                    variant="h6"
                    component="h2"
                >
                    {t('Zeitleiste')}
                </Typography>
            </AccordionSummary>
            <AccordionDetails>
                <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    sx={{ mb: 2, flexWrap: 'wrap', alignItems: 'center' }}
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
                {/* Legende mit Farbfeldern und Beschriftung (Muster/Rand, nicht Farbe allein) */}
                <Stack
                    direction="row"
                    spacing={2}
                    useFlexGap
                    sx={{ mt: 1, flexWrap: 'wrap' }}
                >
                    {swatch({ bgcolor: 'primary.light' }, `${t('Vorlauf')} / ${t('Nachlauf')}`)}
                    {swatch({ bgcolor: 'primary.dark' }, t('Termin'))}
                    {swatch(
                        { bgcolor: 'primary.light', border: '2px solid', borderColor: 'text.primary' },
                        t('Zusammengefasst'),
                    )}
                    {swatch({ borderLeft: '2px dashed', borderColor: 'error.main' }, t('Jetzt'))}
                </Stack>
                <Box sx={{ mt: 1 }}>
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
                                sx={{ mt: 1, overflowWrap: 'anywhere' }}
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
                <Typography
                    variant="h6"
                    component="h3"
                    sx={{ mt: 3, mb: 1 }}
                >
                    {t('Was gilt?')} {display(at)}
                </Typography>
                <Box
                    sx={{
                        display: 'grid',
                        gap: 1.5,
                        gridTemplateColumns: { xs: '1fr', md: 'repeat(auto-fill, minmax(340px, 1fr))' },
                    }}
                >
                    {reply?.rules.map(rule => (
                        <Paper
                            key={rule.id}
                            variant="outlined"
                            sx={{ p: 1.5, minWidth: 0 }}
                        >
                            <Stack
                                direction="row"
                                spacing={1}
                                useFlexGap
                                sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 0.5 }}
                            >
                                <Typography
                                    variant="subtitle2"
                                    sx={{ flexGrow: 1, minWidth: 0 }}
                                >
                                    {rule.name || rule.id}
                                </Typography>
                                <Chip
                                    size="small"
                                    color={rule.active && !rule.disabled ? 'success' : 'default'}
                                    variant={rule.active && !rule.disabled ? 'filled' : 'outlined'}
                                    label={status(rule)}
                                />
                            </Stack>
                            {rule.current && line(t('Fenster'), rule.current)}
                            {rule.current?.parts.map((part, index) => (
                                <Typography
                                    key={index}
                                    variant="body2"
                                    color="text.secondary"
                                    sx={{ pl: 1 }}
                                >
                                    {part.title ? `${part.title}: ` : ''}
                                    {display(part.eventStart)} – {display(part.eventEnd)}
                                </Typography>
                            ))}
                            {!rule.active && !rule.disabled && (
                                <>
                                    {line(t('Vorheriges Fenster'), rule.previous)}
                                    {line(t('Nächstes Fenster'), rule.next)}
                                </>
                            )}
                            {rule.type === 'gap' && !rule.disabled && (
                                <>
                                    <Typography variant="body2">
                                        {t('Quellregel')}: {rule.source}
                                    </Typography>
                                    {line(`${t('Quellregel')}: ${t('Vorheriges Fenster')}`, rule.before)}
                                    {line(`${t('Quellregel')}: ${t('Nächstes Fenster')}`, rule.after)}
                                    <Typography variant="body2">
                                        {t('Lückenlänge')}:{' '}
                                        {rule.gapLengthMin == null ? '…' : `${rule.gapLengthMin} min`} /{' '}
                                        {t('Mindestlänge (min)')}: {rule.minLengthMin}
                                    </Typography>
                                </>
                            )}
                            {!rule.active && (
                                <>
                                    {/* nur die ersten Gründe; der Rest steht in der Vorschau der Regel */}
                                    {rule.misses.slice(0, 3).map((miss, index) => (
                                        <Typography
                                            key={index}
                                            variant="body2"
                                            color="text.secondary"
                                        >
                                            {miss.title ? `${miss.title}: ` : ''}
                                            {display(miss.start)}: {miss.reasons.join(' · ')}
                                        </Typography>
                                    ))}
                                    {rule.misses.length > 3 && (
                                        <Typography
                                            variant="body2"
                                            color="text.secondary"
                                        >
                                            +{rule.misses.length - 3}
                                        </Typography>
                                    )}
                                </>
                            )}
                        </Paper>
                    ))}
                </Box>
            </AccordionDetails>
        </Accordion>
    );
}
