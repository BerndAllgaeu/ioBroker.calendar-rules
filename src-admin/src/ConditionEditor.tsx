import type React from 'react';
import {
    Box,
    Button,
    Checkbox,
    FormControlLabel,
    IconButton,
    MenuItem,
    Select,
    Stack,
    TextField,
    ToggleButton,
    Typography,
} from '@mui/material';
import { Delete } from '@mui/icons-material';
import { DATE_OPS, FIELDS, fieldDef, newLeaf, NUM_OPS, TEXT_OPS, type Cond } from './model';

type T = (s: string) => string;
interface Props {
    cond: Cond;
    onChange: (c: Cond) => void;
    onRemove?: () => void;
    t: T;
    depth?: number;
}

const split = (s: string): string[] =>
    s
        .split(',')
        .map(x => x.trim())
        .filter(Boolean);
/** Werte aus dem Baukasten sind immer Text oder Zahl. */
const toArr = (v: unknown): (string | number)[] =>
    (Array.isArray(v) ? v : v === undefined || v === '' ? [] : [v]) as (string | number)[];

/** Ein Baum aus UND/ODER/NICHT-Gruppen und Bedingungszeilen (Feld · Operator · Wert). */
export default function ConditionEditor({ cond, onChange, onRemove, t, depth = 0 }: Props): React.JSX.Element {
    if ('items' in cond) {
        const set = (i: number, c: Cond): void =>
            onChange({ ...cond, items: cond.items.map((x, j) => (j === i ? c : x)) });
        const del = (i: number): void => onChange({ ...cond, items: cond.items.filter((_, j) => j !== i) });
        return (
            <Box
                sx={{
                    border: '1px solid',
                    borderColor: 'divider',
                    borderLeft: 4,
                    borderLeftColor: cond.op === 'and' ? 'primary.main' : 'secondary.main',
                    p: 1,
                    mb: 1,
                    borderRadius: 1,
                    ml: depth ? { xs: 0.5, sm: 2 } : 0,
                }}
            >
                <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    sx={{ mb: 1, alignItems: 'center', flexWrap: 'wrap' }}
                >
                    <Select
                        size="small"
                        value={cond.op}
                        onChange={e => onChange({ ...cond, op: e.target.value })}
                    >
                        <MenuItem value="and">{t('UND')}</MenuItem>
                        <MenuItem value="or">{t('ODER')}</MenuItem>
                    </Select>
                    <Typography variant="caption">
                        {t(cond.op === 'and' ? 'alle müssen zutreffen' : 'mindestens eine muss zutreffen')}
                    </Typography>
                    {onRemove && (
                        <IconButton
                            size="small"
                            onClick={onRemove}
                            title={t('Entfernen')}
                        >
                            <Delete fontSize="small" />
                        </IconButton>
                    )}
                </Stack>
                {cond.items.map((c, i) => (
                    <ConditionEditor
                        key={i}
                        cond={c}
                        t={t}
                        depth={depth + 1}
                        onChange={x => set(i, x)}
                        onRemove={() => del(i)}
                    />
                ))}
                <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    sx={{ flexWrap: 'wrap' }}
                >
                    <Button
                        size="small"
                        onClick={() => onChange({ ...cond, items: [...cond.items, newLeaf()] })}
                    >
                        + {t('Bedingung hinzufügen')}
                    </Button>
                    <Button
                        size="small"
                        onClick={() => onChange({ ...cond, items: [...cond.items, { op: 'and', items: [newLeaf()] }] })}
                    >
                        + {t('UND-Gruppe')}
                    </Button>
                    <Button
                        size="small"
                        onClick={() => onChange({ ...cond, items: [...cond.items, { op: 'or', items: [newLeaf()] }] })}
                    >
                        + {t('ODER-Gruppe')}
                    </Button>
                </Stack>
            </Box>
        );
    }
    if ('item' in cond) {
        return (
            <Box
                sx={{
                    border: '1px dashed',
                    borderColor: 'error.main',
                    p: 1,
                    mb: 1,
                    borderRadius: 1,
                    ml: depth ? { xs: 0.5, sm: 2 } : 0,
                }}
            >
                <Stack
                    direction="row"
                    spacing={1}
                    sx={{ mb: 1, alignItems: 'center' }}
                >
                    <Typography
                        color="error"
                        sx={{ fontWeight: 'bold' }}
                    >
                        {t('NICHT')}
                    </Typography>
                    <Button
                        size="small"
                        onClick={() => onChange(cond.item)}
                    >
                        {t('NICHT aufheben')}
                    </Button>
                    {onRemove && (
                        <IconButton
                            size="small"
                            onClick={onRemove}
                            title={t('Entfernen')}
                        >
                            <Delete fontSize="small" />
                        </IconButton>
                    )}
                </Stack>
                <ConditionEditor
                    cond={cond.item}
                    t={t}
                    depth={depth + 1}
                    onChange={x => onChange({ op: 'not', item: x })}
                />
            </Box>
        );
    }
    return (
        <Leaf
            cond={cond}
            onChange={onChange}
            onRemove={onRemove}
            t={t}
            depth={depth}
            wrapNot={() => onChange({ op: 'not', item: cond })}
        />
    );
}

function Leaf({
    cond,
    onChange,
    onRemove,
    t,
    depth,
    wrapNot,
}: Props & { cond: Extract<Cond, { field: string }>; wrapNot: () => void }): React.JSX.Element {
    const def = fieldDef(cond.field);
    const ops = def.kind === 'text' ? TEXT_OPS : def.kind === 'number' ? NUM_OPS : DATE_OPS;
    const arr = toArr(cond.value);
    const setVal = (v: unknown): void => onChange({ ...cond, value: v });
    const noValue = def.kind === 'text' && (cond.operator === 'empty' || cond.operator === 'notEmpty');
    const multi = cond.operator === 'in' && def.kind !== 'date';
    return (
        <Stack
            spacing={1}
            useFlexGap
            sx={{
                flexDirection: { xs: 'column', sm: 'row' },
                alignItems: { xs: 'stretch', sm: 'center' },
                flexWrap: 'wrap',
                mb: 1,
                ml: depth ? { xs: 0.5, sm: 2 } : 0,
                // untereinander stehende Zeilen sichtbar trennen
                pb: { xs: 1, sm: 0 },
                borderBottom: { xs: 1, sm: 0 },
                borderColor: { xs: 'divider' },
            }}
        >
            <Select
                size="small"
                value={cond.field}
                onChange={e => onChange(newLeaf(e.target.value))}
                sx={{ minWidth: 160 }}
            >
                {FIELDS.map(f => (
                    <MenuItem
                        key={f.id}
                        value={f.id}
                    >
                        {t(f.label)}
                    </MenuItem>
                ))}
            </Select>
            {def.kind === 'bool' ? (
                <Select
                    size="small"
                    value={cond.value === false ? 'no' : 'yes'}
                    onChange={e => setVal(e.target.value === 'yes')}
                >
                    <MenuItem value="yes">{t('ja')}</MenuItem>
                    <MenuItem value="no">{t('nein')}</MenuItem>
                </Select>
            ) : (
                <Select
                    size="small"
                    value={cond.operator}
                    onChange={e => {
                        const operator = e.target.value;
                        onChange({
                            ...cond,
                            operator,
                            value:
                                operator === 'between'
                                    ? [arr[0] ?? '', arr[1] ?? '']
                                    : multi
                                      ? cond.value
                                      : (arr[0] ?? ''),
                        });
                    }}
                    sx={{ minWidth: 170 }}
                >
                    {ops.map(([id, label]) => (
                        <MenuItem
                            key={id}
                            value={id}
                        >
                            {t(label)}
                        </MenuItem>
                    ))}
                </Select>
            )}
            {!noValue && def.kind !== 'bool' && cond.operator === 'between' && (
                <>
                    <TextField
                        size="small"
                        label={t('von')}
                        value={String(arr[0] ?? '')}
                        onChange={e =>
                            setVal([def.kind === 'number' ? Number(e.target.value) : e.target.value, arr[1] ?? ''])
                        }
                        sx={{ width: { xs: '100%', sm: 120 } }}
                        helperText={def.hint && t(def.hint)}
                    />
                    <TextField
                        size="small"
                        label={t('bis')}
                        value={String(arr[1] ?? '')}
                        onChange={e =>
                            setVal([arr[0] ?? '', def.kind === 'number' ? Number(e.target.value) : e.target.value])
                        }
                        sx={{ width: { xs: '100%', sm: 120 } }}
                    />
                </>
            )}
            {!noValue && def.kind !== 'bool' && cond.operator !== 'between' && (
                <TextField
                    size="small"
                    label={t('Wert')}
                    sx={{ minWidth: 220 }}
                    helperText={def.hint && t(def.hint)}
                    type={def.kind === 'number' && !multi ? 'number' : 'text'}
                    value={multi ? arr.join(', ') : String(arr[0] ?? '')}
                    onChange={e =>
                        setVal(
                            multi
                                ? def.kind === 'number'
                                    ? split(e.target.value).map(Number)
                                    : split(e.target.value)
                                : def.kind === 'number'
                                  ? Number(e.target.value)
                                  : e.target.value,
                        )
                    }
                />
            )}
            {def.kind === 'text' && !noValue && (
                <FormControlLabel
                    control={
                        <Checkbox
                            size="small"
                            checked={cond.ignoreCase === false}
                            onChange={e => onChange({ ...cond, ignoreCase: e.target.checked ? false : undefined })}
                        />
                    }
                    label={t('Groß-/Kleinschreibung beachten')}
                />
            )}
            <Stack
                direction="row"
                spacing={1}
                sx={{ justifyContent: 'space-between', alignItems: 'center' }}
            >
                <ToggleButton
                    size="small"
                    value="not"
                    selected={false}
                    onChange={wrapNot}
                    sx={{ py: 0.3 }}
                >
                    {t('NICHT')}
                </ToggleButton>
                {onRemove && (
                    <IconButton
                        size="small"
                        onClick={onRemove}
                        title={t('Entfernen')}
                    >
                        <Delete fontSize="small" />
                    </IconButton>
                )}
            </Stack>
        </Stack>
    );
}
