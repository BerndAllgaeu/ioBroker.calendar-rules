import React from 'react';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Accordion, AccordionDetails, AccordionSummary, Box, Typography } from '@mui/material';

/** Beschrifteter Abschnitt des Regel-Editors (Überschrift ebene 3, für Screenreader als Region benannt). */
export default function Section({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
    const id = React.useId();
    return (
        <Box
            component="section"
            aria-labelledby={id}
            sx={{ mt: 3 }}
        >
            <Typography
                id={id}
                variant="subtitle1"
                component="h3"
                sx={{ fontWeight: 600, mb: 1.5, pb: 0.5, borderBottom: 1, borderColor: 'divider' }}
            >
                {title}
            </Typography>
            {children}
        </Box>
    );
}

const STORE = 'calendar-rules.ui.';

/** Wahrheitswert in der Browsersession (sessionStorage) merken; gilt für alle Regeln, nicht pro Regel. */
function useSessionFlag(key: string, initial: boolean): [boolean, (value: boolean) => void] {
    const [value, setValue] = React.useState<boolean>(() => {
        try {
            const stored = window.sessionStorage.getItem(STORE + key);
            return stored === null ? initial : stored === '1';
        } catch {
            return initial;
        }
    });
    const update = React.useCallback(
        (next: boolean) => {
            setValue(next);
            try {
                window.sessionStorage.setItem(STORE + key, next ? '1' : '0');
            } catch {
                // Speicher gesperrt: der Zustand gilt dann nur für diese Seite
            }
        },
        [key],
    );
    return [value, update];
}

interface CollapsibleProps {
    /** Schlüssel für das Gedächtnis der Browsersession */
    id: string;
    title: string;
    /** Zustand beim ersten Öffnen, danach gilt der gemerkte */
    defaultOpen: boolean;
    /** Kurztext im Kopf, solange der Abschnitt eingeklappt ist */
    summary?: string;
    /** immer sichtbarer Zusatz im Kopf (z. B. Mini-Zeitleiste) */
    extra?: React.ReactNode;
    /** öffnet den Abschnitt (und merkt das), z. B. bei einem Fehler darin */
    forceOpen?: boolean;
    children: React.ReactNode;
}

/** Einklappbarer Abschnitt mit Überschrift, Kurztext und gemerktem Zustand. */
export function Collapsible({
    id,
    title,
    defaultOpen,
    summary,
    extra,
    forceOpen,
    children,
}: CollapsibleProps): React.JSX.Element {
    const [open, setOpen] = useSessionFlag(id, defaultOpen);
    React.useEffect(() => {
        if (forceOpen && !open) {
            setOpen(true);
        }
    }, [forceOpen, open, setOpen]);
    return (
        <Accordion
            expanded={open}
            onChange={(_, expanded) => setOpen(expanded)}
            disableGutters
            variant="outlined"
            sx={{ mt: 2 }}
        >
            <AccordionSummary
                expandIcon={<ExpandMoreIcon />}
                sx={{ '& .MuiAccordionSummary-content': { minWidth: 0, flexDirection: 'column' } }}
            >
                <Typography
                    variant="subtitle1"
                    component="span"
                    sx={{ fontWeight: 600 }}
                >
                    {title}
                </Typography>
                {!open && summary && (
                    <Typography
                        variant="body2"
                        color="text.secondary"
                        noWrap
                    >
                        {summary}
                    </Typography>
                )}
                {extra}
            </AccordionSummary>
            <AccordionDetails>{children}</AccordionDetails>
        </Accordion>
    );
}
