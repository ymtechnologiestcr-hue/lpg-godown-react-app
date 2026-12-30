import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Text, TouchableOpacity, View } from 'react-native';
import AppHeader from '../../components/common/AppHeader';
import ScreenContainer from '../../components/common/ScreenContainer';
import {
  Choice, Field, groupEntries, InspectionTable, localDate, pdcColumns, RegisterTitle, sheet, validDate,
} from '../../components/godown/InspectionRegister';
import { DS } from '../../constants/designSystem';
import { useDateRange } from '../../context/DateRangeContext';
import {
  createPdcEntry, getCylinderProducts, getDriverLists, getGodownVehicles, getPdcRegister,
  type GodownVehicle, type PdcEntry,
} from '../../services/godownService';
import { exportRegisterCsv } from '../../utils/registerExport';

type Option = { id: number; name: string; vehicle?: string };
type Trip = Record<string, string>;
type SavedTrip = {
  id: number; checkDate: string; vehicleNumber: string; driverName: string; categoryName: string; cylinderCount: number;
  [key: string]: unknown;
};
const newTrip = (index: number): Trip => ({ tripNo: (['I', 'II', 'III', 'IV'][index] || index + 1) + ' trip' });

export default function GodownPdcRegisterScreen() {
  const { range } = useDateRange();
  const [vehicles, setVehicles] = useState<GodownVehicle[]>([]);
  const [drivers, setDrivers] = useState<Option[]>([]);
  const [products, setProducts] = useState<Option[]>([]);
  const [entries, setEntries] = useState<SavedTrip[]>([]);
  const [report, setReport] = useState(false);
  const [savedDate, setSavedDate] = useState('');
  const [date, setDate] = useState(() => localDate());
  const [vehicle, setVehicle] = useState('');
  const [driver, setDriver] = useState('');
  const [driverId, setDriverId] = useState<number | null>(null);
  const [product, setProduct] = useState<Option | null>(null);
  const [trips, setTrips] = useState<Trip[]>([newTrip(0)]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [history, fleet, people, items] = await Promise.all([
        getPdcRegister(range), getGodownVehicles().catch(() => []),
        getDriverLists().catch(() => []), getCylinderProducts(),
      ]);
      setEntries(history);
      setVehicles(fleet);
      setDrivers(people);
      setProducts([...(items.domestic || []), ...(items.commercial || [])]);
    } catch {
      setLoadError('Could not load the register. Pull down to retry.');
    } finally { setLoading(false); }
  }, [range]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function save() {
    if (saving) return;
    if (!validDate(date)) return setError('Enter the date as YYYY-MM-DD.');
    if (!vehicle.trim() || !driver.trim() || !product) {
      return setError('Enter the vehicle and deliveryman, then choose a cylinder category.');
    }
    const rows: PdcEntry[] = [];
    const used = new Set<string>();
    for (const [index, trip] of trips.entries()) {
      const key = trip.tripNo.trim().toLowerCase();
      if (!key || used.has(key) || !/^\d+$/.test(trip.cylinderCount) || !Number(trip.cylinderCount)) {
        return setError(`Row ${index + 1} needs a unique trip number and a positive cylinder count.`);
      }
      used.add(key);
      if (!trip.weightCheck || !trip.sealOk || !trip.bungLeak || !trip.bodyLeak || !trip.stDue) {
        return setError(`Choose all five check results for ${trip.tripNo}.`);
      }
      rows.push({
        check_date: date, vehicle_no: vehicle.trim(), driver_id: driverId, delivery_boy_name: driver.trim(),
        product_id: product.id, category: product.name, trip_no: trip.tripNo.trim(),
        no_of_cylinders: Number(trip.cylinderCount),
        weight_check: trip.weightCheck === 'OK' ? 'OK' : 'NOT_OK',
        seal_ok: trip.sealOk === 'OK' ? 'OK' : 'NOT_OK',
        bung_leak: trip.bungLeak === 'YES' ? 'YES' : 'NO',
        body_leak: trip.bodyLeak === 'YES' ? 'YES' : 'NO',
        st_due: trip.stDue === 'YES' ? 'YES' : 'NO',
        signature: trip.signature?.trim(), remarks: trip.remarks?.trim(),
      });
    }
    try {
      setError('');
      setSaving(true);
      await createPdcEntry({ entries: rows });
      setTrips([newTrip(0)]);
      setSavedDate(date);
      setReport(true);
      await load();
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not save the register. Please try again.');
    } finally { setSaving(false); }
  }

  const groups = groupEntries(entries, r => JSON.stringify([r.checkDate, r.vehicleNumber, r.driverName, r.categoryName]));

  const handleDownload = async () => {
    if (!entries.length || exporting) return;
    setExporting(true);
    try {
      const headers = [
        'Check Date', 'Vehicle No.', 'Deliveryman Name', 'Category',
        'Trip No', 'No of cylinders', 'Weight check', 'Seal ok',
        'Bung leak', 'Body leak', 'ST Due', 'Signature of Deliveryman', 'Remarks',
      ];
      const rows = [...entries]
        .sort((a, b) => a.checkDate.localeCompare(b.checkDate) || a.id - b.id)
        .map((r) => [
          r.checkDate, r.vehicleNumber, r.driverName, r.categoryName,
          r.tripNo as string, r.cylinderCount, r.weightCheck as string, r.sealOk as string,
          r.bungLeak as string, r.bodyLeak as string, r.stDue as string,
          r.signature as string, r.remarks as string,
        ]);
      const res = await exportRegisterCsv(
        `pdc_register_${range.startDate}_to_${range.endDate}.csv`,
        headers,
        rows
      );
      if (res.ok && res.method === 'saf') {
        Alert.alert('Downloaded', 'PDC Register CSV saved successfully.');
      } else if (!res.ok && !res.cancelled) {
        Alert.alert('Download Failed', res.error || 'Could not export PDC Register.');
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <ScreenContainer refreshing={loading} onRefresh={load} keyboardDismissMode="on-drag">
      <AppHeader />
      <View style={sheet.page}>
        <RegisterTitle title="PRE DELIVERY CHECK REGISTER" />
        <View style={[sheet.line, { justifyContent: 'space-between' }]}>
          <View style={sheet.line}>
            <Choice selected={!report} onPress={() => { setReport(false); setSavedDate(''); }}>New check</Choice>
            <Choice selected={report} onPress={() => setReport(true)}>Report ({entries.length})</Choice>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Download PDC Register"
            disabled={!entries.length || exporting}
            onPress={handleDownload}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              minHeight: 38,
              borderRadius: 8,
              backgroundColor: !entries.length || exporting ? DS.border : DS.primary,
            }}
          >
            <Ionicons name="download-outline" size={16} color={DS.white} />
            <Text style={[sheet.label, { color: DS.white }]}>
              {exporting ? 'Exporting…' : 'Download'}
            </Text>
          </TouchableOpacity>
        </View>
        {report && !!savedDate && (
          <Text style={[sheet.hint, { color: DS.green }]} accessibilityLiveRegion="polite">
            Checks saved for {savedDate}.{savedDate < range.startDate || savedDate > range.endDate
              ? ' Change the date range above to include this day.' : ''}
          </Text>
        )}
        {!!loadError && <Text style={sheet.error}>{loadError}</Text>}
        {!report ? <>
          <View style={sheet.card}>
            <View style={sheet.line}>
              <Field label="Date" value={date} onChange={setDate} hint="YYYY-MM-DD" />
              <Field label="Vehicle No." value={vehicle} onChange={setVehicle} />
            </View>
            {!!vehicles.length && <View style={sheet.line}>{vehicles.map(v =>
              <Choice key={v.id} selected={vehicle === v.vehicleNumber}
                onPress={() => setVehicle(v.vehicleNumber)}>{v.vehicleNumber}</Choice>
            )}</View>}
            <View style={sheet.line}>
              <Field label="Deliveryman name" value={driver} onChange={v => { setDriver(v); setDriverId(null); }} />
            </View>
            {!!drivers.length && <View style={sheet.line}>{drivers.map(d =>
              <Choice key={d.id} selected={driverId === d.id} onPress={() => {
                setDriver(d.name);
                setDriverId(d.id);
                if (!vehicle && d.vehicle && d.vehicle !== 'N/A') setVehicle(d.vehicle);
              }}>{d.name}</Choice>
            )}</View>}
            <Text style={sheet.label}>Cylinder category</Text>
            <View style={sheet.line}>
              {products.map(p => <Choice key={p.id} selected={p.id === product?.id} onPress={() => setProduct(p)}>{p.name}</Choice>)}
              {!loading && !products.length && <Text style={sheet.hint}>No cylinder products available.</Text>}
            </View>
          </View>
          <View style={sheet.card}>
            <Text style={sheet.label}>Trip checks · {trips.length}</Text>
            <Text style={sheet.hint}>Choose one result per check. Yes means a leak is present or ST is due. The deliveryman can type a name to sign.</Text>
            <InspectionTable columns={pdcColumns} rows={trips}
              onEdit={(i, field, value) => setTrips(old => old.map((r, j) => i === j ? { ...r, [field]: value } : r))}
              onRemove={i => setTrips(old => old.filter((_, j) => i !== j))} />
            <TouchableOpacity accessibilityRole="button" style={sheet.addRow} onPress={() => setTrips(old => {
              let index = old.length;
              while (old.some(row => row.tripNo.trim().toLowerCase() === newTrip(index).tripNo.toLowerCase())) index++;
              return [...old, newTrip(index)];
            })}>
              <Ionicons name="add-circle-outline" color={DS.primary} size={20} />
              <Text style={sheet.link}>Add trip</Text>
            </TouchableOpacity>
            {!!error && <Text style={sheet.error}>{error}</Text>}
            <TouchableOpacity style={sheet.submit} onPress={save} disabled={saving}>
              <Text style={[sheet.label, { color: DS.white }]}>{saving ? 'Saving…' : 'Save checks'}</Text>
            </TouchableOpacity>
          </View>
        </> : loading ? <ActivityIndicator /> : <>
          {!loadError && !groups.length && <Text style={sheet.hint}>No checks in the selected date range.</Text>}
          {!loadError && groups.map(([key, rows]) => {
            const head = rows[0];
            return <View key={key} style={sheet.card}>
              <Text style={sheet.label}>Vehicle No. {head.vehicleNumber} · Date {head.checkDate}</Text>
              <Text style={sheet.hint}>{head.driverName} · {head.categoryName} · {rows.reduce((sum, r) => sum + r.cylinderCount, 0)} cylinders</Text>
              <InspectionTable columns={pdcColumns} rows={[...rows].sort((a, b) => a.id - b.id)} />
            </View>;
          })}
        </>}
      </View>
    </ScreenContainer>
  );
}
