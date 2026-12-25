import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AppHeader from '../../components/common/AppHeader';
import ScreenContainer from '../../components/common/ScreenContainer';
import { DS, RADIUS, TYPO, WEIGHT } from '../../constants/designSystem';
import {
  createPdcEntry,
  getCylinderProducts,
  getDriverLists,
  getGodownVehicles,
  getPdcRegister,
  GodownVehicle,
} from '../../services/godownService';

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function GodownPdcRegisterScreen() {
  const [entries, setEntries] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<GodownVehicle[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [viewMode, setViewMode] = useState<'form' | 'report'>('form');

  const [checkDate, setCheckDate] = useState(todayIso);
  const [selectedVehicleId, setSelectedVehicleId] = useState<number | null>(null);
  const [vehicleNo, setVehicleNo] = useState('');
  const [selectedDriver, setSelectedDriver] = useState<any>(null);
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [tripNo, setTripNo] = useState('');
  const [noOfCylinders, setNoOfCylinders] = useState('');
  const [weightCheck, setWeightCheck] = useState<'OK' | 'NOT_OK'>('OK');
  const [sealOk, setSealOk] = useState<'OK' | 'NOT_OK'>('OK');
  const [bungLeak, setBungLeak] = useState<'NO' | 'YES'>('NO');
  const [bodyLeak, setBodyLeak] = useState<'NO' | 'YES'>('NO');
  const [stDue, setStDue] = useState<'NO' | 'YES'>('NO');
  const [remarks, setRemarks] = useState('');

  const loadData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      const [regList, vehList, drvList, prodData] = await Promise.all([
        getPdcRegister(),
        getGodownVehicles().catch(() => []),
        getDriverLists().catch(() => []),
        getCylinderProducts().catch(() => ({ domestic: [], commercial: [] })),
      ]);
      setEntries(regList);
      setVehicles(vehList);
      setDrivers(drvList);
      const flatProds = [...(prodData?.domestic || []), ...(prodData?.commercial || [])];
      setProducts(flatProds);
      if (!selectedDriver && drvList.length > 0) setSelectedDriver(drvList[0]);
      if (!selectedProduct && flatProds.length > 0) setSelectedProduct(flatProds[0]);
    } catch (err) {
      console.log('PDC load error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData])
  );

  const handleSave = async () => {
    const qty = Number(noOfCylinders);
    if (!qty || qty <= 0) {
      Alert.alert('Required', 'Please enter a valid No. of cylinders.');
      return;
    }
    if (!vehicleNo.trim() && !selectedVehicleId) {
      Alert.alert('Required', 'Please select or enter a Vehicle Number.');
      return;
    }
    try {
      setSubmitting(true);
      await createPdcEntry({
        check_date: checkDate,
        vehicle_id: selectedVehicleId,
        vehicle_no: vehicleNo.trim() || undefined,
        driver_id: selectedDriver?.id || null,
        delivery_boy_name: selectedDriver?.name || undefined,
        product_id: selectedProduct?.id || null,
        category: selectedProduct?.name || selectedProduct?.type || 'Domestic',
        trip_no: tripNo.trim() || undefined,
        no_of_cylinders: qty,
        weight_check: weightCheck,
        seal_ok: sealOk,
        bung_leak: bungLeak,
        body_leak: bodyLeak,
        st_due: stDue,
        remarks: remarks.trim() || undefined,
      });
      Alert.alert('Saved', 'Pre Delivery Check (PDC) entry recorded.');
      setTripNo('');
      setNoOfCylinders('');
      setWeightCheck('OK');
      setSealOk('OK');
      setBungLeak('NO');
      setBodyLeak('NO');
      setStDue('NO');
      setRemarks('');
      await loadData();
      setViewMode('report');
    } catch (error: any) {
      Alert.alert('Error', error?.response?.data?.message || 'Failed to save PDC entry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScreenContainer refreshing={refreshing} onRefresh={() => void loadData(true)}>
      <AppHeader />
      <View style={styles.content}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={23} color={DS.textPrimary} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Pre Delivery Check (PDC)</Text>
            <Text style={styles.subtitle}>Daily cylinder dispatch safety register</Text>
          </View>
        </View>

        <View style={styles.segment}>
          <TouchableOpacity
            style={[styles.segmentBtn, viewMode === 'form' && styles.segmentActive]}
            onPress={() => setViewMode('form')}
          >
            <Text style={[styles.segmentText, viewMode === 'form' && styles.segmentTextActive]}>
              New Check
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segmentBtn, viewMode === 'report' && styles.segmentActive]}
            onPress={() => setViewMode('report')}
          >
            <Text style={[styles.segmentText, viewMode === 'report' && styles.segmentTextActive]}>
              Report ({entries.length})
            </Text>
          </TouchableOpacity>
        </View>

        {loading ? (
          <ActivityIndicator color={DS.primary} style={{ marginTop: 40 }} />
        ) : viewMode === 'form' ? (
          <View style={styles.card}>
            <Text style={styles.label}>CHECK DATE (YYYY-MM-DD)</Text>
            <TextInput style={styles.input} value={checkDate} onChangeText={setCheckDate} />

            <Text style={styles.label}>VEHICLE NUMBER *</Text>
            {vehicles.length > 0 && (
              <View style={styles.chipWrap}>
                {vehicles.map((v) => (
                  <TouchableOpacity
                    key={v.id}
                    style={[styles.chip, selectedVehicleId === v.id && styles.chipActive]}
                    onPress={() => {
                      setSelectedVehicleId(v.id);
                      setVehicleNo(v.vehicleNumber);
                    }}
                  >
                    <Text style={[styles.chipText, selectedVehicleId === v.id && styles.chipTextActive]}>
                      {v.vehicleNumber}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            <TextInput
              style={styles.input}
              placeholder="Or enter vehicle number"
              placeholderTextColor={DS.textTertiary}
              value={vehicleNo}
              onChangeText={(t) => {
                setVehicleNo(t);
                setSelectedVehicleId(null);
              }}
            />

            <Text style={styles.label}>DELIVERY BOY</Text>
            <View style={styles.chipWrap}>
              {drivers.map((d) => (
                <TouchableOpacity
                  key={d.id}
                  style={[styles.chip, selectedDriver?.id === d.id && styles.chipActive]}
                  onPress={() => setSelectedDriver(d)}
                >
                  <Text style={[styles.chipText, selectedDriver?.id === d.id && styles.chipTextActive]}>
                    {d.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>CATEGORY / ITEM</Text>
            <View style={styles.chipWrap}>
              {products.map((p) => (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.chip, selectedProduct?.id === p.id && styles.chipActive]}
                  onPress={() => setSelectedProduct(p)}
                >
                  <Text style={[styles.chipText, selectedProduct?.id === p.id && styles.chipTextActive]}>
                    {p.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>TRIP NO</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. 12"
                  placeholderTextColor={DS.textTertiary}
                  value={tripNo}
                  onChangeText={setTripNo}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>NO. OF CYLINDERS *</Text>
                <TextInput
                  style={styles.input}
                  placeholder="e.g. 40"
                  placeholderTextColor={DS.textTertiary}
                  keyboardType="number-pad"
                  value={noOfCylinders}
                  onChangeText={setNoOfCylinders}
                />
              </View>
            </View>

            <TogglePair label="WEIGHT CHECK" value={weightCheck} options={['OK', 'NOT_OK']} onChange={(v: any) => setWeightCheck(v)} />
            <TogglePair label="SEAL OK" value={sealOk} options={['OK', 'NOT_OK']} onChange={(v: any) => setSealOk(v)} />
            <TogglePair label="BUNG LEAK" value={bungLeak} options={['NO', 'YES']} onChange={(v: any) => setBungLeak(v)} badValue="YES" />
            <TogglePair label="BODY LEAK" value={bodyLeak} options={['NO', 'YES']} onChange={(v: any) => setBodyLeak(v)} badValue="YES" />
            <TogglePair label="ST DUE" value={stDue} options={['NO', 'YES']} onChange={(v: any) => setStDue(v)} badValue="YES" />

            <Text style={styles.label}>REMARKS</Text>
            <TextInput
              style={[styles.input, { minHeight: 68, textAlignVertical: 'top' }]}
              placeholder="Optional remarks..."
              placeholderTextColor={DS.textTertiary}
              multiline
              value={remarks}
              onChangeText={setRemarks}
            />

            <TouchableOpacity
              style={[styles.saveBtn, submitting && { opacity: 0.5 }]}
              onPress={handleSave}
              disabled={submitting}
            >
              <Text style={styles.saveBtnText}>{submitting ? 'Saving...' : 'Save PDC Entry'}</Text>
            </TouchableOpacity>
          </View>
        ) : entries.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>No PDC register entries yet.</Text>
          </View>
        ) : (
          entries.map((row) => (
            <View key={row.id} style={styles.reportCard}>
              <View style={styles.reportTop}>
                <Text style={styles.reportTitle}>
                  {row.vehicleNumber || row.vehicleNo || '-'} {row.tripNo ? `· Trip #${row.tripNo}` : ''}
                </Text>
                <Text style={styles.reportDate}>{row.checkDate}</Text>
              </View>
              <Text style={styles.reportSub}>
                {row.driverName || row.deliveryBoyName || '-'} · {row.categoryName || row.category || '-'} · {row.cylinderCount ?? row.noOfCylinders ?? 0} cylinders
              </Text>
              <View style={styles.badgeWrap}>
                <Badge label={`Wt: ${row.weightCheck}`} ok={row.weightCheck === 'OK'} />
                <Badge label={`Seal: ${row.sealOk}`} ok={row.sealOk === 'OK'} />
                <Badge label={`Bung: ${row.bungLeak}`} ok={row.bungLeak === 'NO'} />
                <Badge label={`Body: ${row.bodyLeak}`} ok={row.bodyLeak === 'NO'} />
                <Badge label={`ST Due: ${row.stDue}`} ok={row.stDue === 'NO'} />
              </View>
              {row.remarks ? <Text style={styles.remarks}>{row.remarks}</Text> : null}
            </View>
          ))
        )}
      </View>
    </ScreenContainer>
  );
}

function TogglePair({ label, value, options, onChange, badValue = 'NOT_OK' }: any) {
  return (
    <View style={styles.toggleRow}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {options.map((opt: string) => {
          const active = value === opt;
          const isBad = opt === badValue;
          return (
            <TouchableOpacity
              key={opt}
              style={[
                styles.toggleBtn,
                active && {
                  backgroundColor: isBad ? DS.redSoft : DS.greenSoft,
                  borderColor: isBad ? DS.red : DS.green,
                },
              ]}
              onPress={() => onChange(opt)}
            >
              <Text
                style={[
                  styles.toggleText,
                  active && { color: isBad ? DS.red : DS.green, fontWeight: WEIGHT.bold },
                ]}
              >
                {opt.replace('_', ' ')}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function Badge({ label, ok }: { label: string; ok: boolean }) {
  return (
    <View style={[styles.badge, { backgroundColor: ok ? DS.greenSoft : DS.redSoft }]}>
      <Text style={[styles.badgeText, { color: ok ? DS.green : DS.red }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 100 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  title: { ...TYPO.h5, color: DS.textPrimary },
  subtitle: { ...TYPO.c1, color: DS.textSecondary },
  segment: { flexDirection: 'row', backgroundColor: DS.surface, borderRadius: RADIUS.md, padding: 4, marginBottom: 14 },
  segmentBtn: { flex: 1, paddingVertical: 10, borderRadius: RADIUS.sm, alignItems: 'center' },
  segmentActive: { backgroundColor: DS.white, borderWidth: 1, borderColor: DS.border },
  segmentText: { ...TYPO.c2, color: DS.textSecondary, fontWeight: WEIGHT.semibold },
  segmentTextActive: { color: DS.primary },
  card: { backgroundColor: DS.white, borderWidth: 1, borderColor: DS.border, borderRadius: RADIUS.lg, padding: 14 },
  label: { ...TYPO.c2, fontWeight: WEIGHT.bold, color: DS.textSecondary, marginTop: 10, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: DS.border, borderRadius: RADIUS.md, paddingHorizontal: 12, paddingVertical: 10, color: DS.textPrimary, backgroundColor: DS.white },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: DS.border, backgroundColor: DS.surface },
  chipActive: { borderColor: DS.primary, backgroundColor: DS.primarySoft },
  chipText: { ...TYPO.c1, color: DS.textPrimary },
  chipTextActive: { color: DS.primary, fontWeight: WEIGHT.bold },
  twoCol: { flexDirection: 'row', gap: 10 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: DS.divider },
  toggleLabel: { ...TYPO.c2, fontWeight: WEIGHT.semibold, color: DS.textPrimary },
  toggleBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: DS.border },
  toggleText: { ...TYPO.c1, color: DS.textSecondary },
  saveBtn: { marginTop: 18, backgroundColor: DS.primary, paddingVertical: 14, borderRadius: RADIUS.md, alignItems: 'center' },
  saveBtnText: { ...TYPO.s2, color: DS.white },
  emptyBox: { padding: 30, alignItems: 'center', backgroundColor: DS.white, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: DS.border },
  emptyText: { ...TYPO.b4, color: DS.textSecondary },
  reportCard: { backgroundColor: DS.white, borderWidth: 1, borderColor: DS.border, borderRadius: RADIUS.lg, padding: 14, marginBottom: 10 },
  reportTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reportTitle: { ...TYPO.s2, color: DS.textPrimary },
  reportDate: { ...TYPO.c1, color: DS.textSecondary },
  reportSub: { ...TYPO.c1, color: DS.textSecondary, marginTop: 4 },
  badgeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: RADIUS.sm },
  badgeText: { ...TYPO.c2, fontWeight: WEIGHT.semibold },
  remarks: { ...TYPO.c1, color: DS.textSecondary, marginTop: 8, fontStyle: 'italic' },
});
