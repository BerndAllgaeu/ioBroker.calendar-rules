import React from 'react';
import { Box, Typography } from '@mui/material';
import { makeFormat, type TimelineReply, type TimelineRule } from './Timeline';
import type { RuleRow } from './model';

interface Props {
    /** alle Regeln im ungespeicherten Stand (Lückenregeln brauchen ihre Quelle) */
    rules: RuleRow[];
    ruleId: string;
    lang: string;
    t: (key: string) => string;
    send: (message: unknown) => Promise<TimelineReply>;
}

const DAY = 86400000;
const SPAN = 14;

/** Einzeilige Übersicht der gewählten Regel über 14 Tage (ab gestern): Fenster, Termine und Jetzt-Marke, dazu ein Satz als Textalternative. */
export default function MiniTimeline({ rules, ruleId, lang, t, send }: Props): React.JSX.Element | null {
    const [start] = React.useState(() => Date.now() - DAY);
    const end = start + SPAN * DAY;
    const [rule, setRule] = React.useState<TimelineRule | undefined>();
    const rulesKey = JSON.stringify(rules);
    const { interval, length } = React.useMemo(() => makeFormat(lang), [lang]);

    React.useEffect(() => {
        let cancelled = false;
        const timer = setTimeout(() => {
            send({ rules: JSON.parse(rulesKey) as RuleRow[], start, end, at: Date.now(), lang })
                .then(reply => !cancelled && setRule(reply.rules.find(r => r.id === ruleId)))
                .catch(() => !cancelled && setRule(undefined));
        }, 400);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [rulesKey, ruleId, start, end, lang, send]);

    if (!rule) {
        return null;
    }
    const percent = (time: number): number => Math.max(0, Math.min(100, ((time - start) / (end - start)) * 100));
    const bar = (from: number, to: number, color: string, key: string, border?: string): React.JSX.Element | null => {
        const left = percent(from);
        const right = percent(to);
        return right > left ? (
            <Box
                key={key}
                sx={{
                    position: 'absolute',
                    left: `${left}%`,
                    width: `${right - left}%`,
                    top: 2,
                    bottom: 2,
                    bgcolor: color,
                    border,
                    boxSizing: 'border-box',
                }}
            />
        ) : null;
    };
    const next = rule.current ?? rule.windows.find(w => (w.end ?? Infinity) > Date.now());
    const sentence = rule.disabled
        ? t('Deaktiviert')
        : next
          ? `${rule.current ? t('Fenster') : t('Nächstes Fenster')}: ${interval(next)}${length(next) ? ` (${length(next)})` : ''}`
          : t('Keine Treffer');
    return (
        <Box sx={{ mt: 0.5 }}>
            <Box
                role="img"
                aria-label={sentence}
                sx={{ position: 'relative', height: 14, bgcolor: 'action.hover' }}
            >
                {rule.windows.flatMap((window, index) => [
                    bar(
                        window.start ?? start,
                        window.end ?? end,
                        rule.type === 'gap' ? 'success.main' : 'primary.light',
                        `w${index}`,
                        window.parts.length > 1 ? '2px solid' : undefined,
                    ),
                    ...(rule.type === 'gap'
                        ? []
                        : window.parts.map((part, partIndex) =>
                              bar(
                                  Math.max(part.start, part.eventStart),
                                  Math.min(part.end, part.eventEnd),
                                  'primary.dark',
                                  `${index}-${partIndex}`,
                              ),
                          )),
                ])}
                <Box
                    sx={{
                        position: 'absolute',
                        left: `${percent(Date.now())}%`,
                        top: 0,
                        bottom: 0,
                        borderLeft: '2px dashed',
                        borderColor: 'error.main',
                    }}
                />
            </Box>
            <Typography
                variant="caption"
                color="text.secondary"
                noWrap
                component="div"
            >
                {sentence}
            </Typography>
        </Box>
    );
}
