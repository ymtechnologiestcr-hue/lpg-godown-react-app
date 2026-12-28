import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Fragment, ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { DS, PALETTE, TYPO } from '../../constants/designSystem';

export type Entry = Record<string, string>;
export const useCompactRegister = () => useWindowDimensions().width < 960;
type Column = {
  field: string;
  heading: string;
  width: number;
  kind?: 'pass' | 'flag' | 'seal' | 'number' | 'weight' | 'computed' | 'signature';
  hint?: string;
  options?: string[];
};

const leaks: Column[] = [
  { field: 'bungLeak', heading: 'Bung leak', kind: 'flag', width: 122 },
  { field: 'bodyLeak', heading: 'Body leak', kind: 'flag', width: 122 },
];

export const pdcColumns: Column[] = [
  { field: 'tripNo', heading: 'Trip No', width: 84 },
  { field: 'cylinderCount', heading: 'No of cylinders', kind: 'number', width: 94 },
  { field: 'weightCheck', heading: 'Weight check', kind: 'pass', width: 142 },
  { field: 'sealOk', heading: 'Seal ok', kind: 'pass', width: 142 },
  ...leaks,
  { field: 'stDue', heading: 'ST Due', kind: 'flag', width: 122 },
  { field: 'signature', heading: 'Signature of Deliveryman', kind: 'signature', width: 155, hint: 'Type name' },
  { field: 'remarks', heading: 'Remarks', width: 162, hint: 'Optional' },
];

export const sqcColumns: Column[] = [
  { field: 'sl', heading: 'Sl. No.', kind: 'computed', width: 48 },
  { field: 'serialNumber', heading: 'Cyl No.', width: 134, hint: 'Number' },
  { field: 'testDate', heading: 'Test Date', width: 98, hint: 'A-28' },
  { field: 'presenceOfSeal', heading: 'Presence of Seal', kind: 'seal', width: 127 },
  ...leaks.map(col => ({ ...col, heading: col.heading.replace('leak', 'Leak') })),
  { field: 'grossWeight', heading: 'Gross Wt', kind: 'weight', width: 94, hint: 'kg' },
  { field: 'tareWeight', heading: 'Tare Wt', kind: 'weight', width: 94, hint: 'kg' },
  { field: 'netWeight', heading: '(+) / (–)', kind: 'computed', width: 80 },
  { field: 'remarks', heading: 'Remarks', width: 162, hint: 'Optional' },
];

export const localDate = (date = new Date()) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');

export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00');
  return Number.isFinite(date.getTime()) && localDate(date) === value;
}

export function RegisterTitle({ title }: { title: string }) {
  return <View style={[sheet.line, { flexWrap: "nowrap" }]}>
    <TouchableOpacity accessibilityLabel="Back" onPress={() => router.back()} hitSlop={10}>
      <Ionicons name="arrow-back" size={23} color={DS.textPrimary} />
    </TouchableOpacity>
    <Text style={sheet.title}>{title}</Text>
  </View>;
}

export function Field({ label, value, onChange, hint, numeric = false }: {
  label: string; value: string; onChange: (v: string) => void; hint?: string; numeric?: boolean;
}) {
  return <View style={{ flexGrow: 1, flexBasis: 124, minWidth: 0, gap: 4 }}>
    <Text style={sheet.fieldLabel}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} style={sheet.input}
      placeholder={hint} placeholderTextColor={DS.textTertiary} keyboardType={numeric ? 'number-pad' : 'default'} />
  </View>;
}

export function Choice({ selected, children, onPress }: {
  selected: boolean; children: ReactNode; onPress: () => void;
}) {
  return <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected }}
    style={[sheet.choice, selected && sheet.selected]} onPress={onPress}>
    <Text style={[sheet.label, selected && { color: DS.white }]}>{children}</Text>
  </TouchableOpacity>;
}

export function groupEntries<T>(entries: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const id = key(entry);
    const group = groups.get(id);
    if (group) group.push(entry);
    else groups.set(id, [entry]);
  }
  return Array.from(groups.entries());
}

function results(kind: Column['kind']) {
  if (kind === 'pass') return ['OK', 'NOT_OK'];
  if (kind === 'flag' || kind === 'seal') return ['YES', 'NO'];
  return null;
}
const display = (value: string) => ({ NOT_OK: 'Not OK', YES: 'Yes', NO: 'No' }[value] ?? value);
const isFlagged = (kind: Column['kind'], value: string) =>
  kind === 'flag' ? value === 'YES' : value === 'NOT_OK' || value === 'NO';
const ink = (kind: Column['kind'], value: string) =>
  isFlagged(kind, value) ? PALETTE.red700 : PALETTE.green700;

type ReportRow = Record<string, unknown>;
type Props = {
  columns: Column[];
  rows: ReportRow[];
  onEdit?: (index: number, field: string, value: string) => void;
  onRemove?: (index: number) => void;
};

type CellProps = Pick<Props, 'onEdit'> & {
  column: Column;
  row: ReportRow;
  index: number;
  compact?: boolean;
};

function Cell({ column, row, index, onEdit, compact }: CellProps) {
  const { field, heading, kind, options } = column;
  const value = field === 'sl' ? String(index + 1) : String(row[field] ?? '');
  const label = `Row ${index + 1}, ${heading}`;
  const choices = results(kind);
  if (!onEdit || kind === 'computed') {
    const isNet = compact && field === 'netWeight';
    return (
      <Text style={[styles.value, compact && mobile.value, isNet && (onEdit ? mobile.net : mobile.netReport),
        !!choices && !!value && { color: ink(kind, value) }]}
        accessibilityLabel={label + ', ' + (display(value) || '—')}>
        {choices ? display(value) : value || '—'}
      </Text>
    );
  }

  const change = (next: string) => onEdit(index, field, next);
  if (options) {
    const buttons = <View style={sheet.line}>{options.map(option =>
      <Choice key={option} selected={value === option} onPress={() => change(option)}>{option}</Choice>
    )}</View>;
    return compact ? buttons : (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {buttons}
      </ScrollView>
    );
  }
  if (choices) {
    return (
      <View style={compact ? mobile.choices : styles.results}>
        {choices.map(option => {
          const checked = value === option;
          const color = checked ? ink(kind, option) : PALETTE.grey600;
          const tone = isFlagged(kind, option) ? mobile.bad : mobile.good;
          return (
            <TouchableOpacity key={option} accessibilityRole="checkbox"
              accessibilityLabel={`${label}, ${display(option)}`} accessibilityState={{ checked }}
              onPress={() => change(checked ? '' : option)}
              style={[styles.result, compact && mobile.option, compact && checked && tone]}>
              <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={20} color={color} />
              <Text style={[styles.option, compact && mobile.optionLabel, { color }]}>{display(option)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    );
  }

  return (
    <TextInput accessibilityLabel={label} style={[styles.entry, compact && mobile.input]} value={value}
      placeholder={column.hint} placeholderTextColor={DS.textTertiary}
      autoCapitalize={field === 'serialNumber' || field === 'testDate' ? 'characters' : 'sentences'}
      keyboardType={kind === 'weight' ? 'decimal-pad' : kind === 'number' ? 'number-pad' : 'default'}
      maxLength={kind === 'signature' ? 150 : field === 'testDate' ? 50 : field === 'serialNumber' ? 100 : undefined}
      onChangeText={change} />
  );
}

// Phone layouts keep one scroll direction. Both layouts edit the same rows.
function MobileEntries({ columns, rows, onEdit, onRemove }: Props) {
  const isSample = columns[0].field === 'sl';
  const [collapsed, setCollapsed] = useState(() => rows.map((_, i) => !!onEdit && i < rows.length - 1));
  const [removing, setRemoving] = useState<number | null>(null);
  const multiple = !!onEdit && rows.length > 1;
  const checks = columns.filter(col => results(col.kind));
  const details = columns.filter(col => ['tripNo', 'cylinderCount', 'serialNumber', 'testDate'].includes(col.field));
  const weights = columns.filter(col => col.kind === 'weight' || col.field === 'netWeight');
  const notes = columns.filter(col => col.field === 'remarks' || col.kind === 'signature');
  const category = columns.find(col => col.field === 'productName');

  return <View style={mobile.stack}>{rows.map((row, index) => {
    const closed = collapsed[index];
    const title = isSample ? `Sl. No. ${index + 1}` : `Trip ${index + 1}`;
    const summary = isSample
      ? [row.serialNumber, row.netWeight && `${row.netWeight} kg`]
      : [row.tripNo, row.cylinderCount && `${row.cylinderCount} cylinders`];
    const flagged = checks.some(col => isFlagged(col.kind, String(row[col.field])));
    const missing = [...details, ...checks, ...weights].some(col => !String(row[col.field] ?? '').trim())
      || (category && !row.productName);
    const cell = (col: Column) => <Cell column={col} row={row} index={index} onEdit={onEdit} compact />;
    const field = (col: Column) => (
      <View style={[mobile.field, (details.includes(col) || weights.includes(col)) && mobile.inline]} key={col.field}>
        <Text style={mobile.label}>{col.heading}</Text>
        {cell(col)}
      </View>
    );
    return (
      <View key={index} style={mobile.card}>
        <View style={[mobile.bar, closed && mobile.closed]}>
          <TouchableOpacity disabled={!multiple} accessibilityRole={multiple ? 'button' : 'header'}
            accessibilityState={multiple ? { expanded: !closed } : undefined}
            onPress={() => {
              setRemoving(null);
              setCollapsed(old => old.map((v, i) => i === index ? !v : v));
            }}
            style={mobile.toggle}>
            <Text style={[mobile.title, closed && mobile.dark]}>{title}</Text>
            {closed && <Text numberOfLines={1} style={mobile.summary}>{summary.filter(Boolean).join(' · ')}</Text>}
            {closed && missing && <Text style={mobile.incomplete}>Incomplete</Text>}
            {flagged && <Ionicons name="alert-circle" color={closed ? DS.red : PALETTE.yellow100} size={19} accessibilityLabel="Flagged" />}
            {multiple && <Ionicons name={closed ? 'chevron-down' : 'chevron-up'} color={closed ? DS.primaryDark : DS.white} size={18} />}
          </TouchableOpacity>
          {onRemove && multiple && !closed && (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remove row ${index + 1}`}
              style={mobile.remove} onPress={() => setRemoving(index)}>
              <Ionicons name="trash-outline" color={DS.white} size={19} />
            </TouchableOpacity>
          )}
        </View>
        {!closed && (
          <View style={mobile.body}>
            {removing === index && onRemove && (
              <View style={sheet.line}>
                <Text style={sheet.error}>Remove this {isSample ? 'cylinder' : 'trip'}?</Text>
                <TouchableOpacity style={sheet.add} onPress={() => setRemoving(null)}><Text style={sheet.link}>Keep</Text></TouchableOpacity>
                <TouchableOpacity style={sheet.add} onPress={() => onRemove(index)}><Text style={sheet.error}>Remove</Text></TouchableOpacity>
              </View>
            )}
            <View style={mobile.group}>{details.map(field)}</View>
            {category && field(category)}
            <View style={mobile.checks}>
              {checks.map(col => (
                <View key={col.field} style={mobile.check}>
                  <Text style={mobile.checkLabel}>{col.heading}</Text>
                  {cell(col)}
                </View>
              ))}
            </View>
            {!!weights.length && <View style={mobile.group}>{weights.map(field)}</View>}
            {notes.map(field)}
          </View>
        )}
      </View>
    );
  })}</View>;
}

export function InspectionTable({ columns, rows, onEdit, onRemove }: Props) {
  const compact = useCompactRegister();
  if (compact) {
    // Start on the newly added row. Previous rows stay available by tapping their headings.
    return <MobileEntries key={rows.length} columns={columns} rows={rows} onEdit={onEdit} onRemove={onRemove} />;
  }
  const remove = !!onRemove && rows.length > 1;
  const width = (col: Column) => !onEdit && results(col.kind) ? 86 : col.width;
  const row = (data: ReportRow | null, index: number, cols: Column[], last: boolean) => (
    <View style={[styles.row, !data ? styles.head : index % 2 === 1 && styles.stripe,
      onEdit && data && { height: 58 }]}>
      {cols.map(col => (
        <View key={col.field} style={[styles.cell, { width: width(col) }]}>
          {data ? <Cell column={col} row={data} index={index} onEdit={onEdit} />
            : <Text style={styles.heading}>{col.heading}</Text>}
        </View>
      ))}
      {last && remove && <View style={[styles.cell, { width: 46 }]}>
        {data && <TouchableOpacity hitSlop={8} accessibilityLabel={`Remove row ${index + 1}`} onPress={() => onRemove(index)}>
          <Ionicons name="trash-outline" size={19} color={DS.red} />
        </TouchableOpacity>}
      </View>}
    </View>
  );
  const section = (cols: Column[], last: boolean) => <View>
    {rows.map((data, index) => (
      <Fragment key={index}>
        {index % 6 === 0 && row(null, index, cols, last)}
        {row(data, index, cols, last)}
      </Fragment>
    ))}
  </View>;

  return <View style={{ gap: 6 }}>
    <View style={styles.grid}>
      {onEdit && section(columns.slice(0, 1), false)}
      <ScrollView horizontal showsHorizontalScrollIndicator keyboardShouldPersistTaps="handled" style={{ flex: 1 }}>
        {section(onEdit ? columns.slice(1) : columns, true)}
      </ScrollView>
    </View>
    <View style={sheet.line}>
      <Ionicons name="swap-horizontal-outline" color={DS.textSecondary} size={15} />
      <Text style={sheet.hint}>Scroll sideways for all columns</Text>
    </View>
  </View>;
}

export const sheet = StyleSheet.create({
  page: { padding: 16, gap: 14, paddingBottom: 24 },
  card: { backgroundColor: DS.white, borderColor: DS.border, borderWidth: 1, borderRadius: 14, padding: 12, gap: 12 },
  line: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  title: { ...TYPO.h5, color: DS.textPrimary, flexShrink: 1 },
  label: { ...TYPO.s2, color: DS.textPrimary },
  fieldLabel: { ...TYPO.b4, color: PALETTE.grey700 },
  hint: { ...TYPO.c1, color: PALETTE.grey600 },
  error: { ...TYPO.s2, color: PALETTE.red700 },
  input: { minHeight: 46, minWidth: 0, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: DS.border, color: DS.textPrimary, backgroundColor: DS.white, fontSize: 16 },
  choice: { minHeight: 44, paddingHorizontal: 13, borderWidth: 1, borderColor: DS.border, borderRadius: 9, justifyContent: 'center', alignItems: 'center', backgroundColor: DS.white },
  selected: { backgroundColor: DS.primary, borderColor: DS.primary },
  add: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 44 },
  addRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: DS.primarySoft, gap: 6, minHeight: 46, borderRadius: 9 },
  link: { ...TYPO.s2, color: DS.primary },
  submit: { backgroundColor: DS.primary, padding: 14, alignItems: 'center', borderRadius: 10 },
});

const mobile = StyleSheet.create({
  stack: { gap: 10 },
  card: { borderWidth: 1, borderColor: DS.border, borderRadius: 12, backgroundColor: DS.white, overflow: 'hidden' },
  bar: { flexDirection: 'row', alignItems: 'center', backgroundColor: DS.primaryDark },
  closed: { backgroundColor: DS.primarySoft },
  toggle: { flex: 1, flexDirection: 'row', minHeight: 44, paddingHorizontal: 12, alignItems: 'center', gap: 8 },
  title: { ...TYPO.b4, fontWeight: '700', color: DS.white, marginRight: 'auto' },
  dark: { color: DS.primaryDark, marginRight: 0 },
  summary: { ...TYPO.c2, flex: 1, color: PALETTE.grey700 },
  incomplete: { ...TYPO.c2, color: PALETTE.yellow700 },
  remove: { height: 44, width: 44, alignItems: 'center', justifyContent: 'center' },
  body: { padding: 12, gap: 12 },
  group: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  field: { minWidth: 0, gap: 5 },
  inline: { flex: 1 },
  label: { ...TYPO.c2, fontWeight: '600', color: PALETTE.grey600 },
  input: { height: 46, minWidth: 0, fontSize: 16, borderRadius: 8, textAlign: 'left', paddingHorizontal: 9 },
  value: { ...TYPO.b4, textAlign: 'left' },
  net: { ...TYPO.s2, color: DS.primaryDark, textAlign: 'center', paddingVertical: 11, backgroundColor: DS.primarySoft, borderRadius: 8 },
  netReport: { color: DS.primaryDark, fontWeight: '700' },
  checks: { borderBottomWidth: 1, borderColor: DS.divider },
  check: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderColor: DS.divider, paddingVertical: 6, gap: 6 },
  checkLabel: { ...TYPO.b4, color: DS.textPrimary, flex: 1 },
  choices: { flexDirection: 'row', gap: 6 },
  option: { borderWidth: 1, borderRadius: 8, borderColor: DS.border, paddingHorizontal: 6, gap: 4, minWidth: 66 },
  optionLabel: { ...TYPO.b4, fontWeight: '600' },
  good: { backgroundColor: DS.greenSoft, borderColor: PALETTE.green600 },
  bad: { backgroundColor: DS.redSoft, borderColor: PALETTE.red600 },
});

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', borderWidth: 1, borderColor: PALETTE.grey300, borderRadius: 9, overflow: 'hidden' },
  row: { flexDirection: 'row', backgroundColor: DS.white, minHeight: 45 },
  head: { backgroundColor: PALETTE.primary900, height: 48 },
  stripe: { backgroundColor: PALETTE.grey50 },
  cell: { alignItems: 'center', justifyContent: 'center', borderRightColor: PALETTE.grey200, borderRightWidth: 1, borderBottomWidth: 1, borderBottomColor: PALETTE.grey200, padding: 4 },
  heading: { fontSize: 12, fontWeight: '700', color: DS.white, textAlign: 'center' },
  value: { color: DS.textPrimary, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  entry: { borderRadius: 6, borderColor: PALETTE.grey300, backgroundColor: DS.white, borderWidth: 1, textAlign: 'center', color: DS.textPrimary, paddingHorizontal: 4, width: '100%', height: 42, fontSize: 14 },
  results: { flexDirection: 'row', justifyContent: 'space-evenly', width: '100%' },
  result: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, minWidth: 46 },
  option: { fontSize: 12, fontWeight: '600' },
});
