import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import AppHeader from '../../components/common/AppHeader';
import ScreenContainer from '../../components/common/ScreenContainer';
import { DS, RADIUS, TYPO } from '../../constants/designSystem';
import {
  DriverInHandStockRow,
  getDriverInHandStock,
} from '../../services/godownService';

type AgentGroup = {
  driverId: number;
  driverName: string;
  items: DriverInHandStockRow[];
};

export default function GodownDriverInHandStockScreen() {
  const [rows, setRows] = useState<DriverInHandStockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const fetchReport = useCallback(async () => {
    try {
      setError('');
      setRows(await getDriverInHandStock());
    } catch (err: any) {
      console.error('Delivery agent in-hand stock error:', err?.response?.data || err);
      setError('Could not load the in-hand stock report. Please try again.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      getDriverInHandStock()
        .then((data) => {
          if (active) {
            setRows(data);
            setError('');
          }
        })
        .catch((err: any) => {
          console.error('Delivery agent in-hand stock error:', err?.response?.data || err);
          if (active) setError('Could not load the in-hand stock report. Please try again.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, []),
  );

  const groups = useMemo(() => {
    const grouped = new Map<number, AgentGroup>();
    rows.forEach((row) => {
      const group = grouped.get(row.driverId) ?? {
        driverId: row.driverId,
        driverName: row.driverName,
        items: [],
      };
      group.items.push(row);
      grouped.set(row.driverId, group);
    });
    return Array.from(grouped.values());
  }, [rows]);

  const totalInHand = rows.reduce((sum, row) => sum + Number(row.inHandQty || 0), 0);
  const totalAgents = groups.length;

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchReport();
    setRefreshing(false);
  };

  return (
    <ScreenContainer
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <AppHeader />
      <View style={styles.content}>
        <View style={styles.titleRow}>
          <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={23} color={DS.textPrimary} />
          </TouchableOpacity>
          <View style={styles.titleCopy}>
            <Text style={styles.title}>In-Hand Stock</Text>
            <Text style={styles.subtitle}>Current cylinder quantities by delivery agent</Text>
          </View>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.summaryIcon}>
            <Ionicons name="cube-outline" size={22} color={DS.primary} />
          </View>
          <View style={styles.summaryMetric}>
            <Text style={styles.summaryValue}>{totalInHand}</Text>
            <Text style={styles.summaryLabel}>Cylinders currently with agents</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.agentMetric}>
            <Text style={styles.summaryValue}>{totalAgents}</Text>
            <Text style={styles.summaryLabel}>Agents</Text>
          </View>
        </View>

        {loading ? (
          <View style={styles.stateBox}>
            <ActivityIndicator color={DS.primary} />
            <Text style={styles.stateText}>Loading in-hand stock…</Text>
          </View>
        ) : error ? (
          <View style={styles.stateBox}>
            <Ionicons name="alert-circle-outline" size={30} color={DS.red} />
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={fetchReport}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : groups.length === 0 ? (
          <View style={styles.stateBox}>
            <Ionicons name="file-tray-outline" size={34} color={DS.textTertiary} />
            <Text style={styles.emptyTitle}>No cylinders currently in hand</Text>
            <Text style={styles.stateText}>Agent stock will appear here after allocation.</Text>
          </View>
        ) : (
          groups.map((group) => (
            <View key={group.driverId} style={styles.agentCard}>
              <View style={styles.agentHeader}>
                <View style={styles.agentAvatar}>
                  <Ionicons name="person-outline" size={19} color={DS.primary} />
                </View>
                <View style={styles.agentTitleCopy}>
                  <Text style={styles.agentName}>{group.driverName}</Text>
                  <Text style={styles.agentSub}>{group.items.length} cylinder type{group.items.length === 1 ? '' : 's'}</Text>
                </View>
                <Text style={styles.agentTotal}>
                  {group.items.reduce((sum, row) => sum + Number(row.inHandQty || 0), 0)}
                </Text>
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View>
                  <View style={styles.tableHeader}>
                    <Text style={[styles.tableHead, styles.itemColumn]}>Item Name</Text>
                    <Text style={styles.tableHead}>Allocated</Text>
                    <Text style={styles.tableHead}>Delivered</Text>
                    <Text style={styles.tableHead}>Empty returned</Text>
                    <Text style={[styles.tableHead, styles.inHandHead]}>In hand</Text>
                  </View>
                  {group.items.map((row) => (
                    <View key={`${row.driverId}-${row.productId}`} style={styles.tableRow}>
                      <View style={styles.itemColumn}>
                        <Text style={styles.itemName} numberOfLines={2}>{row.productName}</Text>
                        {!!row.productType && <Text style={styles.itemType}>{row.productType}</Text>}
                      </View>
                      <Text style={styles.quantity}>{row.allocatedQty}</Text>
                      <Text style={styles.quantity}>{row.deliveredQty}</Text>
                      <Text style={styles.quantity}>{row.emptyReturnedQty}</Text>
                      <Text style={[styles.quantity, styles.inHandValue]}>{row.inHandQty}</Text>
                    </View>
                  ))}
                </View>
              </ScrollView>
              {group.items.some((row) => row.defectiveReturnedQty > 0) ? (
                <Text style={styles.note}>In-hand balance also accounts for defective cylinders returned to the godown.</Text>
              ) : null}
            </View>
          ))
        )}
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 18 },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.md,
    backgroundColor: DS.card,
    borderWidth: 1,
    borderColor: DS.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  titleCopy: { flex: 1 },
  title: { ...TYPO.s1, color: DS.textPrimary },
  subtitle: { ...TYPO.c1, color: DS.textSecondary, marginTop: 2 },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DS.primarySoft,
    borderColor: DS.primarySoftBorder,
    borderWidth: 1,
    borderRadius: RADIUS.lg,
    padding: 16,
    marginBottom: 18,
  },
  summaryIcon: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.md,
    backgroundColor: DS.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  summaryMetric: { flex: 1 },
  agentMetric: { alignItems: 'flex-end', minWidth: 48 },
  summaryValue: { ...TYPO.s1, color: DS.textPrimary },
  summaryLabel: { ...TYPO.c1, color: DS.textSecondary, marginTop: 2 },
  summaryDivider: { height: 38, width: 1, backgroundColor: DS.primarySoftBorder, marginHorizontal: 14 },
  stateBox: {
    backgroundColor: DS.card,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.lg,
    minHeight: 190,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateText: { ...TYPO.b4, color: DS.textSecondary, textAlign: 'center', marginTop: 10 },
  errorText: { ...TYPO.b3, color: DS.red, textAlign: 'center', marginTop: 10 },
  emptyTitle: { ...TYPO.s2, color: DS.textPrimary, marginTop: 10 },
  retryButton: { marginTop: 14, paddingVertical: 9, paddingHorizontal: 18, backgroundColor: DS.primary, borderRadius: RADIUS.md },
  retryText: { ...TYPO.b4, color: DS.white },
  agentCard: {
    backgroundColor: DS.card,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.lg,
    marginBottom: 12,
    overflow: 'hidden',
  },
  agentHeader: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  agentAvatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: DS.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  agentTitleCopy: { flex: 1 },
  agentName: { ...TYPO.s2, color: DS.textPrimary },
  agentSub: { ...TYPO.c1, color: DS.textSecondary, marginTop: 2 },
  agentTotal: { ...TYPO.s1, color: DS.primary },
  tableHeader: { flexDirection: 'row', alignItems: 'center', backgroundColor: DS.surface, borderTopWidth: 1, borderBottomWidth: 1, borderColor: DS.border, paddingHorizontal: 12, paddingVertical: 9 },
  tableHead: { width: 88, textAlign: 'center', ...TYPO.c2, color: DS.textSecondary, paddingHorizontal: 3 },
  itemColumn: { width: 138, textAlign: 'left' },
  inHandHead: { color: DS.primary, fontWeight: '700' },
  tableRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: DS.divider },
  itemName: { ...TYPO.b4, color: DS.textPrimary },
  itemType: { ...TYPO.c2, color: DS.textSecondary, marginTop: 2 },
  quantity: { width: 88, textAlign: 'center', ...TYPO.b4, color: DS.textPrimary },
  inHandValue: { color: DS.orangeText, fontWeight: '700' },
  note: { ...TYPO.c2, color: DS.textSecondary, paddingHorizontal: 12, paddingTop: 9, paddingBottom: 11 },
});
