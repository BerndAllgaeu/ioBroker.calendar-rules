import React from 'react';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    CssBaseline,
    FormControlLabel,
    MenuItem,
    Paper,
    Select,
    Stack,
    StyledEngineProvider,
    Tab,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Tabs,
    TextField,
    Tooltip,
    ThemeProvider,
    Typography,
} from '@mui/material';
import {
    GenericApp,
    Loader,
    ScrollbarStyles,
    type GenericAppProps,
    type GenericAppSettings,
    type GenericAppState,
} from '@iobroker/gui-components';
import DurationField from './DurationField';
import { formatDuration } from './duration';
import ConditionEditor from './ConditionEditor';
import RuleList from './RuleList';
import MiniTimeline from './MiniTimeline';
import Section, { Collapsible } from './Section';
import Timeline, { type TimelineReply } from './Timeline';
import { makeT } from './i18n';
import { emptyRule, newLeaf, TEMPLATES, type Cond, type RuleRow } from './model';

interface Editable {
    row: RuleRow;
    /** Baukasten-Modell; undefined = keine Bedingung */
    cond: Cond | undefined;
    /** Textansicht der Bedingung */
    text: string;
    textError: string;
    mode: 'builder' | 'text';
}

interface Hit {
    title: string;
    eventStart: string;
    eventEnd: string;
    start: string;
    end: string;
    leadMin: number;
    trailMin: number;
    group: number;
    groupSize: number;
    groupStart: string;
    groupEnd: string;
}
interface Miss {
    title: string;
    start: string;
    reasons: string[];
}
interface Preview {
    errors?: string[];
    count?: number;
    hits?: Hit[];
    misses?: Miss[];
    sentence?: string;
    /** Bedingung als Text für den Kurztext im Kopf; gehört zur Regel `forId` */
    condText?: string;
    forId?: string;
}

/** Antworten der sendTo-Befehle des Adapters (src/lib/messages.ts) */
interface Reply {
    condition?: Cond | null;
    text?: string;
    error?: string;
    pos?: number;
    errors?: string[];
}

interface State extends GenericAppState {
    rules: Editable[];
    sel: number;
    dirty: boolean;
    alive: boolean;
    message: string;
    preview: Preview | null;
    /** letzte Antwort der Zeitleiste: Fehler und "jetzt aktiv" je Regel für die Liste */
    timeline: TimelineReply | null;
    /** schmale Ansicht: Editor statt Regelliste zeigen */
    detail: boolean;
}

/** leer = offene Lücke (kein bekannter Beginn bzw. kein Ende) */
const fmt = (iso: string, lang: string): string =>
    iso ? new Date(iso).toLocaleString(lang === 'zh-cn' ? 'zh-CN' : lang) : '…';

class TabApp extends GenericApp<GenericAppProps, State> {
    private inst = '0';
    private timer: ReturnType<typeof setTimeout> | undefined;
    private lang = 'en';

    constructor(props: GenericAppProps) {
        const extended: GenericAppSettings = {
            ...props,
            bottomButtons: false,
            encryptedFields: [],
            translations: { en: {}, de: {} },
        };
        if (window.location.port === '3000') {
            extended.socket = { port: 8081 };
        }
        super(props, extended);
        const q = new URLSearchParams(window.location.search);
        this.inst = q.get('instance') ?? [...q.keys()].find(k => /^\d+$/.test(k)) ?? '0';
        this.state = {
            ...this.state,
            rules: [],
            sel: 0,
            dirty: false,
            alive: false,
            message: '',
            preview: null,
            timeline: null,
        };
    }

    private get id(): string {
        return `system.adapter.calendar-rules.${this.inst}`;
    }

    private send<T = Reply>(command: string, message: unknown): Promise<T> {
        return this.socket.sendTo<T>(`calendar-rules.${this.inst}`, command, message);
    }

    private sendTimeline = (message: unknown): Promise<TimelineReply> => this.send<TimelineReply>('timeline', message);

    private onTimeline = (timeline: TimelineReply | null): void => this.setState({ timeline });

    /** Strg+S speichert; beim Verlassen mit ungespeicherten Änderungen fragt der Browser nach */
    private readonly onKey = (ev: KeyboardEvent): void => {
        if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
            ev.preventDefault();
            if (this.state.dirty) {
                this.save().catch(this.fail);
            }
        }
    };

    private readonly onUnload = (ev: BeforeUnloadEvent): void => {
        if (this.state.dirty) {
            ev.preventDefault();
        }
    };

    componentWillUnmount(): void {
        window.removeEventListener('keydown', this.onKey);
        window.removeEventListener('beforeunload', this.onUnload);
        clearTimeout(this.timer);
        super.componentWillUnmount();
    }

    onConnectionReady(): void {
        window.addEventListener('keydown', this.onKey);
        window.addEventListener('beforeunload', this.onUnload);
        this.load().catch(this.fail);
    }

    /** Fehler asynchroner Aufrufe anzeigen, damit z. B. ein gescheitertes Speichern nicht unbemerkt bleibt */
    private readonly fail = (err: unknown): void =>
        this.setState({ message: `${this.t('Fehler')}: ${String((err as Error)?.message ?? err)}` });

    private async load(): Promise<void> {
        this.lang = this.socket.systemLang || 'en';
        const obj = await this.socket.getObject(this.id);
        const stored = obj?.native?.rules as unknown;
        const rows = Array.isArray(stored) ? (stored as RuleRow[]) : [];
        const rules: Editable[] = [];
        let alive = true;
        for (const raw of rows) {
            const row = { ...emptyRule(), ...raw };
            const e: Editable = {
                row,
                cond: undefined,
                text: String(row.condition ?? ''),
                textError: '',
                mode: 'builder',
            };
            const src = e.text.trim();
            try {
                if (!src) {
                    e.cond = undefined;
                } else if (src.startsWith('{')) {
                    e.cond = JSON.parse(src) as Cond;
                } else {
                    const r = await this.send('parseRule', { text: src });
                    if (r?.error) {
                        e.mode = 'text';
                        e.textError = `${r.error} (${(r.pos ?? 0) + 1})`;
                    } else {
                        e.cond = r.condition ?? undefined;
                    }
                }
            } catch {
                alive = false;
                e.mode = 'text';
            }
            rules.push(e);
        }
        this.setState({ rules, alive, sel: 0 }, () => this.schedulePreview());
    }

    private cur(): Editable | undefined {
        return this.state.rules[this.state.sel];
    }

    private update(patch: (e: Editable) => Editable): void {
        // funktionales setState: mehrere Aenderungen im selben Takt duerfen einander nicht ueberschreiben
        this.setState(
            prev => ({ rules: prev.rules.map((e, i) => (i === prev.sel ? patch(e) : e)), dirty: true }),
            () => this.schedulePreview(),
        );
    }

    private schedulePreview(): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.runPreview(), 500);
    }

    private ruleForAdapter(e: Editable): RuleRow {
        if (e.row.type === 'gap') {
            return { ...e.row, condition: '', outputTitle: false };
        }
        return { ...e.row, condition: e.mode === 'text' ? e.text : e.cond ? JSON.stringify(e.cond) : '' };
    }

    private async runPreview(): Promise<void> {
        const e = this.cur();
        if (!e) {
            this.setState({ preview: null });
            return;
        }
        try {
            const rule = this.ruleForAdapter(e);
            // Lücken-Regeln brauchen ihre Quelle im ungespeicherten Stand
            const rules = this.state.rules.map(x => this.ruleForAdapter(x));
            const printed =
                e.mode === 'builder' && e.cond && e.row.type !== 'gap'
                    ? await this.send('printRule', { condition: e.cond, lang: this.lang })
                    : undefined;
            const [pv, ds] = await Promise.all([
                this.send<Preview>('previewRule', { rule, rules, days: 365, lang: this.lang }),
                this.send('describeRule', { rule, rules, lang: this.lang }),
            ]);
            this.setState({
                preview: { ...pv, sentence: ds?.text, condText: printed?.text ?? '', forId: e.row.id },
                alive: true,
            });
        } catch {
            this.setState({ alive: false });
        }
    }

    private async switchMode(mode: 'builder' | 'text'): Promise<void> {
        const e = this.cur();
        if (!e || e.mode === mode) {
            return;
        }
        if (mode === 'text') {
            const r = e.cond ? await this.send('printRule', { condition: e.cond, lang: this.lang }) : { text: '' };
            this.update(x => ({ ...x, mode, text: r.text ?? '', textError: '' }));
        } else {
            const r = await this.send('parseRule', { text: e.text });
            if (r.error) {
                this.update(x => ({ ...x, textError: `${r.error} (${this.t('Position')} ${(r.pos ?? 0) + 1})` }));
                return;
            }
            this.update(x => ({ ...x, mode, cond: r.condition ?? undefined, textError: '' }));
        }
    }

    private async onText(text: string): Promise<void> {
        this.update(x => ({ ...x, text }));
        const r = await this.send('parseRule', { text });
        this.update(x => ({
            ...x,
            textError: r.error ? `${r.error} (${this.t('Position')} ${(r.pos ?? 0) + 1})` : '',
        }));
    }

    private async save(): Promise<void> {
        const out: RuleRow[] = [];
        for (const e of this.state.rules) {
            let condition = '';
            if (e.row.type === 'gap') {
                condition = '';
            } else if (e.mode === 'text') {
                condition = e.text;
            } else if (e.cond) {
                condition = (await this.send('printRule', { condition: e.cond })).text ?? '';
            }
            out.push({
                ...e.row,
                outputTitle: e.row.type !== 'gap' && e.row.outputTitle,
                minLengthMin: Number(e.row.minLengthMin) || 0,
                leadMin: Number(e.row.leadMin) || 0,
                trailMin: Number(e.row.trailMin) || 0,
                mergeGapMin: Number(e.row.mergeGapMin) || 0,
                condition,
            });
        }
        const check = await this.send('validateRules', { rules: out });
        if (check?.errors?.length) {
            this.setState({ message: `${this.t('Fehler')}: ${check.errors.join(' · ')}` });
            return;
        }
        const obj = await this.socket.getObject(this.id);
        if (!obj) {
            throw new Error(this.id);
        }
        obj.native.rules = out;
        await this.socket.setObject(this.id, obj);
        this.setState({ dirty: false, message: this.t('Gespeichert. Der Adapter startet neu.') });
    }

    private t = (s: string): string => makeT(this.lang)(s);

    /** Regel wählen; auf schmalen Bildschirmen wechselt die Ansicht zum Editor und der Fokus folgt */
    private select(i: number): void {
        this.setState({ sel: i, detail: true }, () => {
            this.schedulePreview();
            if (!window.matchMedia('(min-width: 900px)').matches) {
                document.getElementById('rule-editor-title')?.focus();
            }
        });
    }

    private addRule(): void {
        const n = this.state.rules.length;
        // erste freie ID: nach dem Löschen einer Regel kann `rule<Anzahl+1>` schon vergeben sein
        const used = new Set(this.state.rules.map(r => r.row.id));
        let num = n + 1;
        while (used.has(`rule${num}`)) {
            num++;
        }
        const e: Editable = {
            row: { ...emptyRule(), id: `rule${num}`, name: this.t('Neue Regel') },
            cond: undefined,
            text: '',
            textError: '',
            mode: 'builder',
        };
        this.setState({ rules: [...this.state.rules, e], sel: n, dirty: true, detail: true }, () =>
            this.schedulePreview(),
        );
    }

    private applyTemplate(id: string): void {
        const tpl = TEMPLATES.find(x => x.id === id);
        if (!tpl) {
            return;
        }
        const cur = this.cur();
        const hasCond = !!cur && (cur.cond !== undefined || cur.text.trim() !== '');
        const name = this.t(tpl.name);
        if (tpl.rule.type === 'gap') {
            // die Bedingung bleibt stehen, Lücken-Regeln beachten sie nicht
            this.setState({ message: `${this.t('Vorlage angewendet')}: ${name}` });
            this.update(x => ({ ...x, row: { ...x.row, ...tpl.rule, source: x.row.source } }));
            return;
        }
        if (
            hasCond &&
            !window.confirm(`${this.t('Vorlage anwenden? Die vorhandene Bedingung wird ersetzt.')}\n\n${name}`)
        ) {
            return;
        }
        this.setState({ message: `${this.t('Vorlage angewendet')}: ${name}` });
        this.update(x => ({
            ...x,
            row: { ...x.row, type: 'window', ...tpl.rule },
            text: String(tpl.rule.condition ?? ''),
            cond: undefined,
            mode: 'text',
        }));
        this.onText(String(tpl.rule.condition ?? ''))
            .then(() => this.switchMode('builder'))
            .catch(this.fail);
    }

    render(): React.JSX.Element {
        if (!this.state.loaded) {
            return (
                <StyledEngineProvider injectFirst>
                    <ThemeProvider theme={this.state.theme}>
                        <Loader themeType={this.state.themeType} />
                    </ThemeProvider>
                </StyledEngineProvider>
            );
        }
        const { t } = this;
        const e = this.cur();
        const sources = this.state.rules.filter(r => r !== e && r.row.type !== 'gap' && r.row.id);
        // Fehler der Zeitleiste ("Rule "<id>": …") den Regeln zuordnen
        const ruleErrors = (this.state.timeline?.errors ?? []).map(text => {
            const id = /^Rule "([^"]*)"/.exec(text)?.[1] ?? '';
            return { text, id, index: this.state.rules.findIndex(r => r.row.id === id) };
        });
        const otherErrors = ruleErrors.filter(x => x.index !== this.state.sel);
        const setRow = (patch: Partial<RuleRow>): void => this.update(x => ({ ...x, row: { ...x.row, ...patch } }));
        return (
            <StyledEngineProvider injectFirst>
                <ThemeProvider theme={this.state.theme}>
                    <ScrollbarStyles theme={this.state.theme} />
                    <CssBaseline />
                    <Box
                        sx={{ p: { xs: 1, sm: 2 }, height: '100%', overflow: 'auto', overflowWrap: 'anywhere' }}
                        className="App"
                    >
                        {/* feste Kopfleiste: Speichern bleibt beim Bearbeiten langer Regeln erreichbar */}
                        <Stack
                            direction="row"
                            spacing={2}
                            useFlexGap
                            sx={{
                                position: 'sticky',
                                top: { xs: -8, sm: -16 },
                                zIndex: 10,
                                mx: { xs: -1, sm: -2 },
                                mt: { xs: -1, sm: -2 },
                                mb: 2,
                                px: { xs: 1, sm: 2 },
                                py: 1,
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                bgcolor: 'background.default',
                                borderBottom: 1,
                                borderColor: 'divider',
                            }}
                        >
                            <Typography
                                variant="h5"
                                component="h1"
                            >
                                {t('Kalender-Regeln')}
                            </Typography>
                            <Typography variant="body2">
                                {t('Instanz')} {this.inst}
                            </Typography>
                            <Box sx={{ flexGrow: 1 }} />
                            {this.state.dirty && (
                                <Typography
                                    color="warning.main"
                                    role="status"
                                >
                                    ● {t('Ungespeicherte Änderungen')}
                                </Typography>
                            )}
                            <Button
                                variant="contained"
                                disabled={!this.state.dirty}
                                onClick={() => void this.save().catch(this.fail)}
                            >
                                {t('Speichern')}
                            </Button>
                        </Stack>
                        {otherErrors.length > 0 && (
                            <Alert
                                severity="error"
                                sx={{ mb: 1 }}
                            >
                                {otherErrors.map((err, i) => (
                                    <Box key={i}>
                                        {err.text}{' '}
                                        {err.index >= 0 && (
                                            <Button
                                                size="small"
                                                color="inherit"
                                                onClick={() =>
                                                    this.setState({ sel: err.index }, () => this.schedulePreview())
                                                }
                                            >
                                                → {this.state.rules[err.index].row.name || err.id}
                                            </Button>
                                        )}
                                    </Box>
                                ))}
                            </Alert>
                        )}
                        {!this.state.alive && (
                            <Alert
                                severity="warning"
                                sx={{ mb: 1 }}
                            >
                                calendar-rules.{this.inst}:{' '}
                                {t('Instanz läuft nicht: Vorschau und Textumwandlung nicht verfügbar.')}
                            </Alert>
                        )}
                        {this.state.message && (
                            <Alert
                                severity={this.state.message.startsWith(t('Fehler')) ? 'error' : 'success'}
                                sx={{ mb: 1 }}
                                onClose={() => this.setState({ message: '' })}
                            >
                                {this.state.message}
                            </Alert>
                        )}
                        <Box
                            sx={{
                                display: 'grid',
                                gap: 2,
                                gridTemplateColumns: { xs: '1fr', md: '280px minmax(0, 1fr)' },
                                alignItems: 'start',
                                maxWidth: 1600,
                                mx: 'auto',
                            }}
                        >
                            <RuleList
                                rules={this.state.rules.map(r => r.row)}
                                status={i => ({
                                    error: ruleErrors.some(x => x.index === i),
                                    active: !!this.state.timeline?.rules.find(x => x.id === this.state.rules[i].row.id)
                                        ?.active,
                                })}
                                sel={Math.min(this.state.sel, Math.max(0, this.state.rules.length - 1))}
                                t={t}
                                onSelect={i => this.select(i)}
                                onAdd={() => this.addRule()}
                                hidden={this.state.detail}
                            />
                            <Box sx={{ minWidth: 0 }}>
                                {/* schmal: Zurück zur Liste (auf breiten Bildschirmen steht die Liste immer daneben) */}
                                {e && this.state.detail && (
                                    <Button
                                        sx={{ display: { md: 'none' }, mb: 1 }}
                                        onClick={() => this.setState({ detail: false })}
                                    >
                                        ← {t('Regeln')}
                                    </Button>
                                )}
                                <Box sx={{ display: { xs: this.state.detail ? 'block' : 'none', md: 'block' } }}>
                                    {e && this.renderEditor(e, sources, setRow)}
                                </Box>
                                <Box sx={{ mt: 2 }}>
                                    <Timeline
                                        rules={this.state.rules.map(rule => this.ruleForAdapter(rule))}
                                        lang={this.lang}
                                        t={t}
                                        send={this.sendTimeline}
                                        onReply={this.onTimeline}
                                    />
                                </Box>
                            </Box>
                        </Box>
                    </Box>
                </ThemeProvider>
            </StyledEngineProvider>
        );
    }

    private deleteRule(): void {
        const e = this.cur();
        if (!e || !window.confirm(`${this.t('Regel löschen?')}\n\n${e.row.name || e.row.id}`)) {
            return;
        }
        this.setState(
            prev => ({ rules: prev.rules.filter((_, i) => i !== prev.sel), sel: 0, dirty: true, detail: false }),
            () => this.schedulePreview(),
        );
    }

    /** Editor der gewählten Regel in Abschnitten: Allgemein, Bedingung bzw. Freie Zeiten, Zeitfenster, Ausgabe, Vorschau */
    private renderEditor(
        e: Editable,
        sources: Editable[],
        setRow: (patch: Partial<RuleRow>) => void,
    ): React.JSX.Element {
        const { t } = this;
        const gap = e.row.type === 'gap';
        const errorsOfRule = (this.state.timeline?.errors ?? []).filter(
            text => /^Rule "([^"]*)"/.exec(text)?.[1] === e.row.id,
        );
        const windowError = errorsOfRule.some(text => /anchor/i.test(text));
        const condError = !!e.textError || errorsOfRule.some(text => !/anchor/i.test(text));
        const condText =
            e.mode === 'text' ? e.text : this.state.preview?.forId === e.row.id ? this.state.preview.condText : '';
        const condSummary = condText?.trim() || t('Alle Termine (keine Bedingung)');
        const windowSummary = [
            `${t('Vorlauf')} ${formatDuration(e.row.leadMin)}`,
            `${t('Nachlauf')} ${formatDuration(e.row.trailMin)}`,
            Number(e.row.mergeGapMin) > 0 ? `${t('Zusammengefasst')} ≤ ${formatDuration(e.row.mergeGapMin)}` : '',
            e.row.anchorStart || e.row.anchorEnd ? `${e.row.anchorStart || '…'}–${e.row.anchorEnd || '…'}` : '',
        ]
            .filter(Boolean)
            .join(' · ');
        const mini = (
            <MiniTimeline
                rules={this.state.rules.map(rule => this.ruleForAdapter(rule))}
                ruleId={e.row.id}
                lang={this.lang}
                t={t}
                send={this.sendTimeline}
            />
        );
        const count =
            this.state.preview?.forId === e.row.id ? ` · ${this.state.preview.count ?? 0} ${t('Treffer')}` : '';
        const columns = { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' };
        const templates = (
            <Stack
                direction="row"
                spacing={2}
                useFlexGap
                sx={{ mt: 2, alignItems: 'center', flexWrap: 'wrap' }}
            >
                <Select
                    size="small"
                    displayEmpty
                    value=""
                    onChange={ev => this.applyTemplate(ev.target.value)}
                    renderValue={() => t('Vorlage übernehmen …')}
                    inputProps={{ 'aria-label': t('Vorlage') }}
                    sx={{ minWidth: { xs: '100%', sm: 280 } }}
                >
                    {TEMPLATES.map(x => (
                        <MenuItem
                            key={x.id}
                            value={x.id}
                        >
                            <Box>
                                <Typography variant="body2">{t(x.name)}</Typography>
                                <Typography
                                    variant="caption"
                                    color="text.secondary"
                                >
                                    {t(x.desc)}
                                </Typography>
                            </Box>
                        </MenuItem>
                    ))}
                </Select>
                {!gap && (
                    <Typography
                        variant="caption"
                        color="text.secondary"
                    >
                        {t('ersetzt die Bedingung (und ggf. Vorlauf/Anker)')}
                    </Typography>
                )}
            </Stack>
        );
        return (
            <Paper sx={{ p: { xs: 1, sm: 2 } }}>
                {/* in der Textansicht zeigt das Feld den Fehler schon an der Eingabe */}
                {(this.state.timeline?.errors ?? [])
                    .filter(
                        text => !(e.mode === 'text' && e.textError) && /^Rule "([^"]*)"/.exec(text)?.[1] === e.row.id,
                    )
                    .map((text, i) => (
                        <Alert
                            key={i}
                            severity="error"
                            sx={{ mb: 2 }}
                        >
                            {text}
                        </Alert>
                    ))}
                <Stack
                    direction="row"
                    spacing={2}
                    useFlexGap
                    sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}
                >
                    <Typography
                        id="rule-editor-title"
                        tabIndex={-1}
                        variant="h6"
                        component="h2"
                        sx={{ minWidth: 0, outline: 'none' }}
                    >
                        {e.row.name || e.row.id}
                    </Typography>
                    <Stack
                        direction="row"
                        spacing={2}
                        useFlexGap
                        sx={{ alignItems: 'center' }}
                    >
                        <FormControlLabel
                            control={
                                <Checkbox
                                    checked={e.row.enabled !== false}
                                    onChange={ev => setRow({ enabled: ev.target.checked })}
                                />
                            }
                            label={t('Aktiv')}
                        />
                        <Button
                            color="error"
                            variant="outlined"
                            size="small"
                            onClick={() => this.deleteRule()}
                        >
                            {t('Regel löschen')}
                        </Button>
                    </Stack>
                </Stack>
                <Section title={t('Allgemein')}>
                    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' } }}>
                        <TextField
                            size="small"
                            label={t('Name')}
                            value={e.row.name}
                            onChange={ev => setRow({ name: ev.target.value })}
                        />
                        <TextField
                            select
                            size="small"
                            label={t('Regelart')}
                            value={gap ? 'gap' : 'window'}
                            onChange={ev => setRow({ type: ev.target.value as RuleRow['type'] })}
                        >
                            <MenuItem value="window">{t('Termine')}</MenuItem>
                            <MenuItem value="gap">{t('Freie Zeiten (Lücken)')}</MenuItem>
                        </TextField>
                    </Box>
                    {/* ID und Titel-Häkchen nebeneinander, solange Platz ist; sonst untereinander */}
                    <Stack
                        direction="row"
                        spacing={2}
                        useFlexGap
                        sx={{ mt: 2, flexWrap: 'wrap', alignItems: 'flex-start' }}
                    >
                        <TextField
                            size="small"
                            label={t('ID')}
                            value={e.row.id}
                            helperText={t(
                                'Technischer Name der Objekte (rules.<ID>); Änderungen benennen die Objekte um',
                            )}
                            onChange={ev => setRow({ id: ev.target.value })}
                            sx={{ width: { xs: '100%', sm: 360 } }}
                        />
                        {!gap && (
                            <Tooltip
                                describeChild
                                title={t('Der Titel wird als Objekt veröffentlicht und kann Namen enthalten')}
                            >
                                <FormControlLabel
                                    sx={{ m: 0, minHeight: 40 }}
                                    control={
                                        <Checkbox
                                            checked={!!e.row.outputTitle}
                                            onChange={ev => setRow({ outputTitle: ev.target.checked })}
                                        />
                                    }
                                    label={t('Titel ausgeben')}
                                />
                            </Tooltip>
                        )}
                    </Stack>
                </Section>
                {gap ? (
                    <Collapsible
                        id="gap"
                        title={t('Freie Zeiten (Lücken)')}
                        defaultOpen
                        extra={mini}
                    >
                        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: columns }}>
                            <TextField
                                select
                                size="small"
                                label={t('Quellregel')}
                                value={sources.some(r => r.row.id === e.row.source) ? e.row.source : ''}
                                onChange={ev => setRow({ source: ev.target.value })}
                            >
                                {sources.map((r, i) => (
                                    <MenuItem
                                        key={i}
                                        value={r.row.id}
                                    >
                                        {r.row.name || r.row.id}
                                    </MenuItem>
                                ))}
                            </TextField>
                            <DurationField
                                label={t('Mindestlänge')}
                                value={e.row.minLengthMin}
                                onChange={minutes => setRow({ minLengthMin: minutes })}
                                t={t}
                            />
                        </Box>
                        {templates}
                    </Collapsible>
                ) : (
                    <>
                        <Collapsible
                            id="condition"
                            title={t('Bedingung')}
                            defaultOpen
                            summary={condSummary}
                            forceOpen={condError}
                        >
                            <Tabs
                                value={e.mode}
                                onChange={(_, v: 'builder' | 'text') => void this.switchMode(v).catch(this.fail)}
                                sx={{ mb: 1 }}
                            >
                                <Tab
                                    value="builder"
                                    label={t('Baukasten')}
                                />
                                <Tab
                                    value="text"
                                    label={t('Text')}
                                />
                            </Tabs>
                            {e.mode === 'builder' ? (
                                e.cond ? (
                                    <>
                                        <ConditionEditor
                                            cond={e.cond}
                                            t={t}
                                            onChange={c => this.update(x => ({ ...x, cond: c }))}
                                            onRemove={() => this.update(x => ({ ...x, cond: undefined }))}
                                        />
                                        {!('items' in e.cond) && (
                                            <Button
                                                size="small"
                                                onClick={() =>
                                                    this.update(x => ({
                                                        ...x,
                                                        cond: {
                                                            op: 'and',
                                                            items: [x.cond!, newLeaf()],
                                                        },
                                                    }))
                                                }
                                            >
                                                + {t('UND')}
                                            </Button>
                                        )}
                                    </>
                                ) : (
                                    <Stack
                                        direction="row"
                                        spacing={2}
                                        useFlexGap
                                        sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                                    >
                                        <Typography color="text.secondary">
                                            {t('Alle Termine (keine Bedingung)')}
                                        </Typography>
                                        <Button
                                            size="small"
                                            onClick={() => this.update(x => ({ ...x, cond: newLeaf() }))}
                                        >
                                            + {t('Bedingung hinzufügen')}
                                        </Button>
                                    </Stack>
                                )
                            ) : (
                                <TextField
                                    fullWidth
                                    multiline
                                    minRows={3}
                                    value={e.text}
                                    onChange={ev => void this.onText(ev.target.value).catch(this.fail)}
                                    error={!!e.textError}
                                    helperText={
                                        e.textError ||
                                        `${t('z. B.')} ${this.lang === 'de' ? 'titel enthält "Eigen" und nicht ganztägig' : 'title contains "Eigen" and not all-day'}`
                                    }
                                />
                            )}
                            {templates}
                        </Collapsible>
                        <Collapsible
                            id="window"
                            title={t('Aktivzeitraum')}
                            defaultOpen={false}
                            summary={windowSummary}
                            extra={mini}
                            forceOpen={windowError}
                        >
                            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: columns }}>
                                <DurationField
                                    label={t('Vorlauf')}
                                    helperText={t('Das Fenster beginnt früher')}
                                    value={e.row.leadMin}
                                    allowNegative
                                    onChange={minutes => setRow({ leadMin: minutes })}
                                    t={t}
                                />
                                <DurationField
                                    label={t('Nachlauf')}
                                    helperText={t('Das Fenster endet später')}
                                    value={e.row.trailMin}
                                    allowNegative
                                    onChange={minutes => setRow({ trailMin: minutes })}
                                    t={t}
                                />
                                <DurationField
                                    label={t('Zusammenfassen bis Lücke')}
                                    helperText={t('Fenster mit kleinerer Lücke werden verbunden')}
                                    value={e.row.mergeGapMin}
                                    onChange={minutes => setRow({ mergeGapMin: minutes })}
                                    t={t}
                                />
                                <TextField
                                    size="small"
                                    label={t('Anker Beginn (HH:MM)')}
                                    helperText={t('Uhrzeit für ganztägige Termine')}
                                    value={e.row.anchorStart}
                                    onChange={ev => setRow({ anchorStart: ev.target.value })}
                                />
                                <TextField
                                    size="small"
                                    label={t('Anker Ende (HH:MM)')}
                                    helperText={t('Uhrzeit für ganztägige Termine')}
                                    value={e.row.anchorEnd}
                                    onChange={ev => setRow({ anchorEnd: ev.target.value })}
                                />
                            </Box>
                        </Collapsible>
                        <Collapsible
                            id="output"
                            title={t('Vorschau')}
                            defaultOpen
                            summary={count.replace(/^ · /, '')}
                        >
                            {this.renderPreview()}
                        </Collapsible>
                    </>
                )}
                {gap && (
                    <Collapsible
                        id="output"
                        title={t('Vorschau')}
                        defaultOpen
                        summary={count.replace(/^ · /, '')}
                    >
                        {this.renderPreview()}
                    </Collapsible>
                )}
            </Paper>
        );
    }

    /** Treffer für schmale Bildschirme: je Termin eine Karte statt sechs Tabellenspalten */
    private renderHitCards(hits: Hit[]): React.JSX.Element {
        const { t } = this;
        return (
            <Stack
                spacing={1}
                sx={{ mt: 1, display: { xs: 'flex', md: 'none' } }}
            >
                {hits.map((h, i) => {
                    const merged = h.groupSize > 1;
                    const first = i === 0 || hits[i - 1].group !== h.group;
                    const color = h.group % 2 === 0 ? 'primary.main' : 'secondary.main';
                    return (
                        <React.Fragment key={i}>
                            {merged && first && (
                                <Typography
                                    variant="body2"
                                    sx={{ fontWeight: 'bold' }}
                                >
                                    ⛓ {t('Zusammengefasst')}: {h.groupSize} {t('Termine')} → {t('Fenster')}{' '}
                                    {fmt(h.groupStart, this.lang)} – {fmt(h.groupEnd, this.lang)}
                                </Typography>
                            )}
                            <Paper
                                variant="outlined"
                                sx={{ p: 1, ...(merged && { borderLeft: 4, borderLeftColor: color }) }}
                            >
                                {[
                                    [t('Fenster von'), fmt(h.start, this.lang)],
                                    [t('Fenster bis'), fmt(h.end, this.lang)],
                                    [t('Termin von'), fmt(h.eventStart, this.lang)],
                                    [t('Termin bis'), fmt(h.eventEnd, this.lang)],
                                    [t('Vorlauf'), formatDuration(h.leadMin)],
                                    [t('Nachlauf'), formatDuration(h.trailMin)],
                                ].map(([label, value]) => (
                                    <Stack
                                        key={label}
                                        direction="row"
                                        spacing={1}
                                        sx={{ justifyContent: 'space-between' }}
                                    >
                                        <Typography
                                            variant="body2"
                                            color="text.secondary"
                                        >
                                            {label}
                                        </Typography>
                                        <Typography variant="body2">{value}</Typography>
                                    </Stack>
                                ))}
                            </Paper>
                        </React.Fragment>
                    );
                })}
            </Stack>
        );
    }

    private renderPreview(): React.JSX.Element | null {
        const p = this.state.preview;
        const { t } = this;
        const shown = this.state.timeline?.errors ?? [];
        if (!p) {
            return null;
        }
        return (
            <Box sx={{ mt: 2 }}>
                {p.sentence && (
                    <Alert
                        severity="info"
                        sx={{ mb: 2 }}
                    >
                        {p.sentence}
                    </Alert>
                )}
                {p.errors && p.errors.some(x => !shown.includes(x)) && (
                    <Alert
                        severity="error"
                        sx={{ mb: 2 }}
                    >
                        {p.errors.filter(x => !shown.includes(x)).join(' · ')}
                    </Alert>
                )}
                <Typography variant="subtitle2">
                    {t('Vorschau (nächste 365 Tage)')}: {p.count ?? 0} {t('Treffer')}
                </Typography>
                {(p.hits?.length ?? 0) === 0 && !p.errors?.length && (
                    <Typography color="text.secondary">{t('Keine Treffer')}</Typography>
                )}
                {(p.hits?.length ?? 0) > 0 && (
                    <TableContainer sx={{ mt: 1, display: { xs: 'none', md: 'block' } }}>
                        <Table size="small">
                            <TableHead>
                                <TableRow>
                                    <TableCell>{t('Fenster von')}</TableCell>
                                    <TableCell>{t('Fenster bis')}</TableCell>
                                    <TableCell>{t('Termin von')}</TableCell>
                                    <TableCell>{t('Termin bis')}</TableCell>
                                    <TableCell align="right">{t('Vorlauf')}</TableCell>
                                    <TableCell align="right">{t('Nachlauf')}</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {p.hits?.map((h, i) => {
                                    const merged = h.groupSize > 1;
                                    const first = i === 0 || p.hits![i - 1].group !== h.group;
                                    const color = merged
                                        ? h.group % 2 === 0
                                            ? 'primary.main'
                                            : 'secondary.main'
                                        : 'transparent';
                                    const cell = { borderLeft: 4, borderLeftColor: color } as const;
                                    return (
                                        <React.Fragment key={i}>
                                            {merged && first && (
                                                <TableRow>
                                                    <TableCell
                                                        colSpan={6}
                                                        sx={{ ...cell, bgcolor: 'action.hover', fontWeight: 'bold' }}
                                                    >
                                                        ⛓ {t('Zusammengefasst')}: {h.groupSize} {t('Termine')} →{' '}
                                                        {t('Fenster')} {fmt(h.groupStart, this.lang)} –{' '}
                                                        {fmt(h.groupEnd, this.lang)}
                                                    </TableCell>
                                                </TableRow>
                                            )}
                                            <TableRow hover>
                                                <TableCell sx={cell}>{fmt(h.start, this.lang)}</TableCell>
                                                <TableCell>{fmt(h.end, this.lang)}</TableCell>
                                                <TableCell>{fmt(h.eventStart, this.lang)}</TableCell>
                                                <TableCell>{fmt(h.eventEnd, this.lang)}</TableCell>
                                                <TableCell align="right">{formatDuration(h.leadMin)}</TableCell>
                                                <TableCell align="right">{formatDuration(h.trailMin)}</TableCell>
                                            </TableRow>
                                        </React.Fragment>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </TableContainer>
                )}
                {(p.hits?.length ?? 0) > 0 && this.renderHitCards(p.hits!)}
                {(p.misses?.length ?? 0) > 0 && (
                    <>
                        <Typography
                            variant="subtitle1"
                            sx={{ mt: 2 }}
                        >
                            {t('Nichttreffer mit Begründung')}
                        </Typography>
                        {p.misses?.map((m, i) => (
                            <Typography
                                key={i}
                                variant="body2"
                                color="text.secondary"
                            >
                                {fmt(m.start, this.lang)} · „{m.title}“: {m.reasons.join('; ')}
                            </Typography>
                        ))}
                    </>
                )}
            </Box>
        );
    }
}

export default TabApp;
