import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { DS, PALETTE } from '../../constants/designSystem';
import { type Entry, Field, InspectionTable, localDate, sheet, sqcColumns, useCompactRegister, validDate } from './InspectionRegister';

type LoadItem = { product_id: number; item: string; quantity: number };
type Load = {
  driver: string; vehicle: string; date: string; invoice: string; invoiceNumber?: string | null;
  qty: number; items: LoadItem[];
};
export type Inspection = { header: Entry; rows: Entry[] };

export function startInspection(load: Load): Inspection {
  const invoice = load.invoiceNumber ?? (/^INV-\d+$/.test(load.invoice) ? '' : load.invoice);
  const date = load.date ? new Date(load.date) : null;
  return {
    header: {
      checkDate: localDate(), invoice: invoice || '',
      invoiceDate: date && Number.isFinite(date.getTime()) ? localDate(date) : '',
      truck: load.vehicle === 'N/A' ? '' : load.vehicle || '',
      driver: load.driver === 'Unknown Driver' ? '' : load.driver || '',
      count: String(load.qty || ''), drawnBy: '',
    },
    rows: [{}],
  };
}

const weight = (text: string) => /^\d{1,6}(\.\d{1,2})?$/.test(text) && Number(text) > 0;
function net(row: Entry) {
  return weight(row.grossWeight) && weight(row.tareWeight)
    ? ((Math.round(Number(row.grossWeight) * 100) - Math.round(Number(row.tareWeight) * 100)) / 100).toFixed(2)
    : '';
}

export function inspectionEntries({ header: h, rows }: Inspection, load: Load) {
  if (!validDate(h.checkDate) || !validDate(h.invoiceDate)) throw new Error('Enter both dates as YYYY-MM-DD.');
  if (!h.invoice.trim() || !h.truck.trim() || !h.driver.trim() || !/^\d+$/.test(h.count) || Number(h.count) < rows.length) {
    throw new Error('Check the invoice, truck, driver and total cylinder count.');
  }
  const seen = new Set<string>();
  return rows.map((row, i) => {
    const serial = row.serialNumber?.trim().toUpperCase();
    const item = load.items.length === 1 ? load.items[0] : load.items.find(it => it.item === row.productName);
    if (load.items.length > 1 && !item) throw new Error(`Choose the cylinder category in row ${i + 1}.`);
    if (!serial || seen.has(serial) || !row.testDate?.trim()) {
      throw new Error(`Row ${i + 1} needs a unique cylinder number and a test date.`);
    }
    seen.add(serial);
    if (!row.presenceOfSeal || !row.bungLeak || !row.bodyLeak) {
      throw new Error(`Choose the seal and both leak results in row ${i + 1}.`);
    }
    if (!net(row) || Number(net(row)) < 0) {
      throw new Error(`Check gross and tare weights in row ${i + 1}. Use up to two decimal places.`);
    }
    return {
      check_date: h.checkDate, invoice_no: h.invoice.trim(), invoice_date: h.invoiceDate,
      truck_no: h.truck.trim(), driver_name: h.driver.trim(), quantity: Number(h.count),
      drawn_by: h.drawnBy.trim(), product_id: item?.product_id,
      serial_number: serial, test_date: row.testDate.trim(),
      presence_of_seal: row.presenceOfSeal, bung_leak: row.bungLeak, body_leak: row.bodyLeak,
      gross_weight: Number(row.grossWeight), tare_weight: Number(row.tareWeight),
      remarks: row.remarks?.trim(),
    };
  });
}

export function SqcInspection({ value, onChange, load }: {
  value: Inspection | null; onChange: (v: Inspection | null) => void; load: Load;
}) {
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [hideDetails, setHideDetails] = useState(false);
  const compact = useCompactRegister();
  if (!value) return (
    <TouchableOpacity style={sheet.card} onPress={() => onChange(startInspection(load))}>
      <View style={sheet.line}>
        <Ionicons name="clipboard-outline" size={21} color={DS.primary} />
        <Text style={sheet.link}>Add SQC inspection</Text>
      </View>
      <Text style={sheet.hint}>Record sampled cylinders with this purchase approval.</Text>
    </TouchableOpacity>
  );

  const { header, rows } = value;
  const columns = [...sqcColumns];
  if (load.items.length > 1) {
    columns.splice(2, 0, { field: 'productName', heading: 'Category', width: 195, options: load.items.map(item => item.item) });
  }
  const field = (name: string, label: string, hint?: string) => (
    <Field label={label} value={header[name]} hint={hint} numeric={name === 'count'}
      onChange={text => onChange({ ...value, header: { ...header, [name]: text } })} />
  );
  return (
    <View style={sheet.card}>
      <View style={[sheet.line, { justifyContent: 'space-between' }]}>
        <Text style={sheet.label}>SQC REGISTER</Text>
        {compact && (
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: !hideDetails }}
            style={sheet.add} onPress={() => setHideDetails(old => !old)}>
            <Text style={sheet.link}>{hideDetails ? 'Edit details' : 'Hide details'}</Text>
            <Ionicons name={hideDetails ? 'chevron-down' : 'chevron-up'} color={DS.primary} size={17} />
          </TouchableOpacity>
        )}
      </View>
      {compact && hideDetails ? (
        <Text style={sheet.fieldLabel}>{header.invoice || 'Invoice No. required'} · {header.truck} · {header.count} cylinders</Text>
      ) : <View style={sheet.line}>
        {field('checkDate', 'Date of Checking', 'YYYY-MM-DD')}
        {field('invoice', 'Invoice No.', 'Required')}
        {field('invoiceDate', 'Invoice Date', 'YYYY-MM-DD')}
        {field('truck', 'Truck No.')}
        {field('driver', 'Driver Name')}
        {field('count', 'No of Cyls.')}
        {field('drawnBy', 'Drawn by (optional)')}
      </View>}
      <Text style={sheet.hint}>Confirm the load details. Select Yes when a seal or leak is present.</Text>
      <InspectionTable columns={columns} rows={rows.map(row => ({ ...row, netWeight: net(row) }))}
        onEdit={(index, key, text) => onChange({ ...value, rows: rows.map((row, i) => index === i ? { ...row, [key]: text } : row) })}
        onRemove={index => onChange({ ...value, rows: rows.filter((_, i) => index !== i) })} />
      <Text style={sheet.hint}>(+) / (–) is gross minus tare in kg.</Text>
      <TouchableOpacity accessibilityRole="button" style={sheet.addRow} onPress={() => onChange({ ...value, rows: [...rows, {}] })}>
        <Ionicons name="add-circle-outline" size={20} color={DS.primary} />
        <Text style={sheet.link}>Add cylinder</Text>
      </TouchableOpacity>
      <View style={[sheet.line, { justifyContent: 'space-between' }]}>
        <Text style={sheet.hint}>{rows.length} {rows.length === 1 ? 'sample' : 'samples'} to save on approval</Text>
        {!confirmRemoval && <TouchableOpacity style={sheet.add} onPress={() => setConfirmRemoval(true)}>
          <Text style={[sheet.fieldLabel, { color: PALETTE.red700 }]}>Remove inspection</Text>
        </TouchableOpacity>}
      </View>
      {confirmRemoval && <>
        <Text style={sheet.label}>Discard all unsaved inspection rows?</Text>
        <View style={[sheet.line, { justifyContent: 'space-between' }]}>
          <TouchableOpacity style={sheet.add} onPress={() => setConfirmRemoval(false)}>
            <Text style={sheet.link}>Keep inspection</Text>
          </TouchableOpacity>
          <TouchableOpacity style={sheet.add} onPress={() => { setConfirmRemoval(false); setHideDetails(false); onChange(null); }}>
            <Text style={sheet.error}>Discard rows</Text>
          </TouchableOpacity>
        </View>
      </>}
    </View>
  );
}
