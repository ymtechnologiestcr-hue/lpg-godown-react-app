import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import AppHeader from '../../components/common/AppHeader';
import ScreenContainer from '../../components/common/ScreenContainer';
import { DS, RADIUS, TYPO, WEIGHT } from '../../constants/designSystem';
import { getSqcRegister } from '../../services/godownService';

export default function GodownSqcRegisterScreen() {
  const [entries, setEntries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      const list = await getSqcRegister();
      setEntries(list);
    } catch (err) {
      console.log('SQC register error:', err);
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

  return (
    <ScreenContainer refreshing={refreshing} onRefresh={() => void loadData(true)}>
      <AppHeader />
      <View style={styles.content}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={23} color={DS.textPrimary} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>SQC Register</Text>
            <Text style={styles.subtitle}>
              Statistical Quality Check records from approved purchase loads
            </Text>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator color={DS.primary} style={{ marginTop: 40 }} />
        ) : entries.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="clipboard-outline" size={32} color={DS.textTertiary} />
            <Text style={styles.emptyText}>No SQC inspection entries yet.</Text>
            <Text style={styles.emptySub}>
              Record SQC checks while approving incoming purchase loads.
            </Text>
          </View>
        ) : (
          entries.map((row) => (
            <View key={row.id} style={styles.card}>
              <View style={styles.topRow}>
                <Text style={styles.cardTitle}>
                  Invoice: {row.invoiceNumber || row.invoiceNo || '-'} {(row.truckNumber || row.truckNo) ? `· ${row.truckNumber || row.truckNo}` : ''}
                </Text>
                <Text style={styles.date}>{row.checkDate}</Text>
              </View>
              <Text style={styles.meta}>
                Qty: {row.totalQuantity ?? row.quantity ?? '-'} · Drawn by: {row.drawnBy || '-'} · Inv Date: {row.invoiceDate || '-'}
              </Text>
              <Text style={styles.meta}>
                Serial: {row.serialNumber || '-'} · Test Date: {row.testDate || '-'}
              </Text>
              <Text style={styles.weightRow}>
                Gross: {row.grossWeight ?? '-'} kg · Tare: {row.tareWeight ?? '-'} kg · Net: {row.netWeight ?? '-'} kg
              </Text>
              <View style={styles.badgeWrap}>
                <Badge label={`Seal: ${row.presenceOfSeal || 'YES'}`} ok={row.presenceOfSeal !== 'NO'} />
                <Badge label={`Bung: ${row.bungLeak || 'NO'}`} ok={row.bungLeak !== 'YES'} />
                <Badge label={`Body: ${row.bodyLeak || 'NO'}`} ok={row.bodyLeak !== 'YES'} />
              </View>
              {row.remarks ? <Text style={styles.remarks}>{row.remarks}</Text> : null}
            </View>
          ))
        )}
      </View>
    </ScreenContainer>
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
  emptyBox: { padding: 30, alignItems: 'center', gap: 6, backgroundColor: DS.white, borderRadius: RADIUS.lg, borderWidth: 1, borderColor: DS.border },
  emptyText: { ...TYPO.s2, color: DS.textPrimary },
  emptySub: { ...TYPO.c1, color: DS.textSecondary, textAlign: 'center' },
  card: { backgroundColor: DS.white, borderWidth: 1, borderColor: DS.border, borderRadius: RADIUS.lg, padding: 14, marginBottom: 10 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { ...TYPO.s2, color: DS.textPrimary, flex: 1 },
  date: { ...TYPO.c1, color: DS.textSecondary },
  meta: { ...TYPO.c1, color: DS.textSecondary, marginTop: 4 },
  weightRow: { ...TYPO.c2, fontWeight: WEIGHT.semibold, color: DS.primary, marginTop: 6 },
  badgeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: RADIUS.sm },
  badgeText: { ...TYPO.c2, fontWeight: WEIGHT.semibold },
  remarks: { ...TYPO.c1, color: DS.textSecondary, marginTop: 8, fontStyle: 'italic' },
});
