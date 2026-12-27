import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Fragment, ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { DS, PALETTE, TYPO } from '../../constants/designSystem';

export type Entry = Record<string, string>;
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
  return <View style={{ flexGrow: 1, flexBasis: 130, gap: 4 }}>
    <Text style={sheet.label}>{label}</Text>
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
const ink = (kind: Column['kind'], value: string) =>
  (kind === 'flag' ? value === 'YES' : value === 'NOT_OK' || value === 'NO') ? PALETTE.red700 : PALETTE.green700;

type ReportRow = Record<string, unknown>;
type Props = {
  columns: Column[];
  rows: ReportRow[];
  onEdit?: (index: number, field: string, value: string) => void;
  onRemove?: (index: number) => void;
};

export function InspectionTable({ columns, rows, onEdit, onRemove }: Props) {
  const remove = !!onRemove && rows.length > 1;
  const width = (col: Column) => !onEdit && results(col.kind) ? 86 : col.width;
  const row = (data: ReportRow | null, index: number, cols: Column[], last: boolean) => (
    <View style={[styles.row, !data ? styles.head : index % 2 === 1 && styles.stripe,
      onEdit && data && { height: 58 }]}>
      {cols.map(col => {
        const { kind, field, heading } = col;
        const choices = results(kind);
        const value = field === 'sl' ? String(index + 1) : String(data?.[field] ?? '');
        const label = `Row ${index + 1}, ${heading}`;
        return (
          <View key={field} style={[styles.cell, { width: width(col) }]}>
            {!data ? <Text style={styles.heading}>{heading}</Text>
              : !onEdit || kind === 'computed' ?
                <Text style={[styles.value, choices && !!value && { color: ink(kind, value) }]}>
                  {choices ? display(value) : value || '—'}
                </Text>
              : col.options ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                  <View style={sheet.line}>{col.options.map(option =>
                    <Choice key={option} selected={value === option} onPress={() => onEdit(index, field, option)}>{option}</Choice>
                  )}</View>
                </ScrollView>
              ) : choices ? (
                <View style={styles.results}>
                  {choices.map(option => {
                    const checked = value === option;
                    const color = checked ? ink(kind, option) : DS.textSecondary;
                    return <TouchableOpacity key={option} accessibilityRole="checkbox"
                      accessibilityLabel={`${label}, ${display(option)}`} accessibilityState={{ checked }}
                      onPress={() => onEdit(index, field, checked ? '' : option)}
                      style={styles.result}>
                      <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={20} color={color} />
                      <Text style={[styles.option, { color }]}>{display(option)}</Text>
                    </TouchableOpacity>;
                  })}
                </View>
              ) : (
                <TextInput accessibilityLabel={label} style={styles.entry} value={value}
                  placeholder={col.hint} placeholderTextColor={DS.textTertiary}
                  autoCapitalize={field === 'serialNumber' || field === 'testDate' ? 'characters' : 'sentences'}
                  keyboardType={kind === 'weight' ? 'decimal-pad' : kind === 'number' ? 'number-pad' : 'default'}
                  maxLength={kind === 'signature' ? 150 : field === 'testDate' ? 50 : field === 'serialNumber' ? 100 : undefined}
                  onChangeText={text => onEdit(index, field, text)} />
              )}
          </View>
        );
      })}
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
  page: { padding: 16, gap: 14, paddingBottom: 110 },
  card: { backgroundColor: DS.white, borderColor: DS.border, borderWidth: 1, borderRadius: 14, padding: 12, gap: 12 },
  line: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  title: { ...TYPO.h5, color: DS.textPrimary, flexShrink: 1 },
  label: { ...TYPO.s2, color: DS.textPrimary },
  hint: { ...TYPO.c1, color: DS.textSecondary },
  error: { ...TYPO.s2, color: PALETTE.red700 },
  input: { minHeight: 43, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: DS.border, color: DS.textPrimary, backgroundColor: DS.white, fontSize: 14 },
  choice: { minHeight: 40, paddingHorizontal: 13, borderWidth: 1, borderColor: DS.border, borderRadius: 9, justifyContent: 'center', alignItems: 'center', backgroundColor: DS.white },
  selected: { backgroundColor: DS.primary, borderColor: DS.primary },
  add: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 42 },
  link: { ...TYPO.s2, color: DS.primary },
  submit: { backgroundColor: DS.primary, padding: 14, alignItems: 'center', borderRadius: 10 },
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
