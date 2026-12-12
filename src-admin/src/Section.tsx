import React from 'react';
import { Box, Typography } from '@mui/material';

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
