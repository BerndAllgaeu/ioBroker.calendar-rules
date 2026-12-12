import type React from 'react';
import { Box, Button, List, ListItemButton, ListItemText, Paper, Stack, Typography } from '@mui/material';
import type { RuleRow } from './model';

interface Props {
    rules: RuleRow[];
    sel: number;
    t: (key: string) => string;
    onSelect: (index: number) => void;
    onAdd: () => void;
    /** Zustand der Regel i: fehlerhaft bzw. gerade aktiv (aus der Zeitleiste) */
    /** schmal: Liste ausblenden, solange der Editor gezeigt wird */
    hidden?: boolean;
    status: (index: number) => { error: boolean; active: boolean };
}

/** Regelliste (Master): Name, Regelart und Zustand je Regel, ohne die Regel öffnen zu müssen. */
export default function RuleList({ rules, sel, t, onSelect, onAdd, status, hidden }: Props): React.JSX.Element {
    return (
        <Paper
            variant="outlined"
            sx={{
                p: 1,
                position: { md: 'sticky' },
                top: { md: 64 },
                minWidth: 0,
                display: { xs: hidden ? 'none' : 'block', md: 'block' },
            }}
        >
            <Stack
                direction="row"
                sx={{ alignItems: 'center', justifyContent: 'space-between', px: 1 }}
            >
                <Typography variant="subtitle1">{t('Regeln')}</Typography>
                <Button
                    size="small"
                    onClick={onAdd}
                >
                    + {t('Neue Regel')}
                </Button>
            </Stack>
            <List
                dense
                aria-label={t('Regeln')}
                sx={{ maxHeight: { md: 'calc(100vh - 160px)' }, overflow: 'auto' }}
            >
                {rules.map((rule, i) => {
                    const disabled = rule.enabled === false;
                    const { error, active } = status(i);
                    return (
                        <ListItemButton
                            key={i}
                            selected={i === sel}
                            onClick={() => onSelect(i)}
                            sx={{
                                borderRadius: 1,
                                gap: 1,
                                borderLeft: 3,
                                borderLeftColor: 'transparent',
                                // gewählte Regel: dezente Fläche und Rand statt Vollfarbe, damit der Zweittext lesbar bleibt
                                '&&.Mui-selected, &&.Mui-selected:hover': {
                                    bgcolor: 'action.selected',
                                    borderLeftColor: 'primary.main',
                                    color: 'text.primary',
                                },
                            }}
                        >
                            {/* Zustand nie nur über Farbe: Form (Punkt, Ring, Strich, "!") und zusätzlich Text */}
                            <Box
                                aria-hidden
                                sx={{
                                    flexShrink: 0,
                                    width: 12,
                                    height: 12,
                                    borderRadius: '50%',
                                    border: 2,
                                    borderStyle: disabled ? 'dashed' : 'solid',
                                    borderColor: error ? 'error.main' : disabled ? 'text.disabled' : 'success.main',
                                    bgcolor: error
                                        ? 'error.main'
                                        : active && !disabled
                                          ? 'success.main'
                                          : 'transparent',
                                    color: 'error.contrastText',
                                    fontSize: 9,
                                    lineHeight: '8px',
                                    textAlign: 'center',
                                    fontWeight: 'bold',
                                }}
                            >
                                {error ? '!' : ''}
                            </Box>
                            <ListItemText
                                primary={rule.name || rule.id || `${t('Neue Regel')} ${i + 1}`}
                                secondary={[
                                    rule.type === 'gap' ? t('Freie Zeiten (Lücken)') : t('Termine'),
                                    error ? t('Fehler') : '',
                                    disabled ? t('Deaktiviert') : '',
                                    active && !disabled ? t('Aktiv') : '',
                                ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                slotProps={{ primary: { noWrap: true }, secondary: { noWrap: true } }}
                            />
                        </ListItemButton>
                    );
                })}
            </List>
        </Paper>
    );
}
