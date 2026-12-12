import type React from 'react';
import { Box, Button, List, ListItemButton, ListItemText, Paper, Stack, Typography } from '@mui/material';
import type { RuleRow } from './model';

interface Props {
    rules: RuleRow[];
    sel: number;
    t: (key: string) => string;
    onSelect: (index: number) => void;
    onAdd: () => void;
}

/** Regelliste (Master): Name, Regelart und Zustand je Regel, ohne die Regel öffnen zu müssen. */
export default function RuleList({ rules, sel, t, onSelect, onAdd }: Props): React.JSX.Element {
    return (
        <Paper
            variant="outlined"
            sx={{ p: 1, position: { md: 'sticky' }, top: { md: 8 }, minWidth: 0 }}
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
                sx={{ maxHeight: { xs: 220, md: 'calc(100vh - 160px)' }, overflow: 'auto' }}
            >
                {rules.map((rule, i) => {
                    const disabled = rule.enabled === false;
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
                            {/* Zustand nie nur über Farbe: gefüllter Punkt = aktiv, leerer Ring = deaktiviert, dazu Text */}
                            <Box
                                aria-hidden
                                sx={{
                                    flexShrink: 0,
                                    width: 10,
                                    height: 10,
                                    borderRadius: '50%',
                                    border: 2,
                                    borderColor: disabled ? 'text.disabled' : 'success.main',
                                    bgcolor: disabled ? 'transparent' : 'success.main',
                                }}
                            />
                            <ListItemText
                                primary={rule.name || rule.id || `${t('Neue Regel')} ${i + 1}`}
                                secondary={[
                                    rule.type === 'gap' ? t('Freie Zeiten (Lücken)') : t('Termine'),
                                    disabled ? t('Deaktiviert') : '',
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
