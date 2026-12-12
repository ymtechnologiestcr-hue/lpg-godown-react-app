import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  DeviceEventEmitter,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { AUTH_USER_KEY } from "../../constants/auth";
import { DS, PALETTE, RADIUS, TYPO, WEIGHT } from "../../constants/designSystem";
import {
  acceptEmptyCylinderLoad,
  getEmptyCylinderLoads,
} from "../../services/emptyCylinderLoadService";
import type { EmptyCylinderLoad } from "../../types";

export default function PurchaseSelectReturnLoadScreen() {
  const [loads, setLoads] = useState<EmptyCylinderLoad[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyLoadId, setBusyLoadId] = useState<number | null>(null);

  const fetchLoads = useCallback(async (withRefresh = false) => {
    try {
      if (withRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const rawUser = await AsyncStorage.getItem(AUTH_USER_KEY);
      const parsedUser = rawUser ? JSON.parse(rawUser) : null;
      const localUserId = Number(parsedUser?.id);

      if (!localUserId) return;

      const data = await getEmptyCylinderLoads(
        { purchaseManagerId: localUserId },
        true,
      );

      // Show unassigned active loads (both PENDING awaiting driver accept and already ACCEPTED)
      const availableLoads = data.filter(
        (load) =>
          !load.tripId &&
          (load.status === "PENDING" || load.status === "ACCEPTED"),
      );
      setLoads(availableLoads);
    } catch (error) {
      console.error("Failed to load empty cylinder loads:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchLoads(true);
    }, [fetchLoads]),
  );

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      "PURCHASE_FLOW_UPDATED",
      () => fetchLoads(true),
    );
    return () => subscription.remove();
  }, [fetchLoads]);

  const handleSelectLoad = async (item: EmptyCylinderLoad) => {
    if (item.status === "ACCEPTED") {
      router.push({
        pathname: "/purchase/start-return-trip",
        params: { loadId: item.id },
      } as any);
      return;
    }

    try {
      setBusyLoadId(item.id);
      await acceptEmptyCylinderLoad(item.id);
      DeviceEventEmitter.emit("PURCHASE_FLOW_UPDATED");
      router.push({
        pathname: "/purchase/start-return-trip",
        params: { loadId: item.id },
      } as any);
    } catch (error: any) {
      Alert.alert(
        "Unable to accept load",
        error?.response?.data?.message || "Please try again.",
      );
    } finally {
      setBusyLoadId(null);
    }
  };

  const renderItem = ({ item }: { item: EmptyCylinderLoad }) => {
    const isPending = item.status === "PENDING";
    const defectiveTotal = Number(item.totalDefectiveQuantity || 0);
    const isBusy = busyLoadId === item.id;

    return (
      <View style={styles.card}>
        <TouchableOpacity
          activeOpacity={0.85}
          disabled={isBusy}
          onPress={() => handleSelectLoad(item)}
        >
          <View style={styles.cardHeader}>
            <View>
              <Text style={styles.cardTitle}>
                Load #{item.loadNumber ?? item.id}
              </Text>
              {item.ervNumber ? (
                <Text style={styles.subText}>ERV: {item.ervNumber}</Text>
              ) : null}
            </View>
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: isPending ? DS.orangeSoft : DS.greenSoft },
              ]}
            >
              <Text
                style={[
                  styles.statusBadgeText,
                  { color: isPending ? DS.orangeText : PALETTE.green600 },
                ]}
              >
                {isPending ? "PENDING ACCEPTANCE" : "ACCEPTED"}
              </Text>
            </View>
          </View>

          <View style={styles.cardBody}>
            <Text style={styles.detailText}>Vehicle: {item.vehicleNumber}</Text>
            <Text style={styles.detailText}>
              Total Empties: {item.totalQuantity} (Dom: {item.domesticQuantity}, Com: {item.commercialQuantity})
            </Text>
            <Text style={styles.detailText}>
              Total Defectives: {defectiveTotal}
              {defectiveTotal > 0
                ? ` (Dom: ${item.domesticDefectiveQuantity ?? 0}, Com: ${item.commercialDefectiveQuantity ?? 0})`
                : ""}
            </Text>
          </View>
        </TouchableOpacity>

        <View style={styles.cardActions}>
          <TouchableOpacity
            style={styles.detailButton}
            onPress={() => router.push(`/purchase/empty-load/${item.id}` as any)}
          >
            <Text style={styles.detailButtonText}>View Details</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.acceptButton, isBusy && styles.disabledButton]}
            disabled={isBusy}
            onPress={() => handleSelectLoad(item)}
          >
            {isBusy ? (
              <ActivityIndicator size="small" color={DS.white} />
            ) : (
              <Text style={styles.acceptButtonText}>
                {isPending ? "Accept & Start Trip" : "Start Return Trip"}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
        >
          <Ionicons name="arrow-back" size={20} color={DS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.title}>Select Return Load</Text>
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={DS.primary} />
      ) : (
        <FlatList
          data={loads}
          keyExtractor={(item) => item.id.toString()}
          contentContainerStyle={[
            styles.listContainer,
            loads.length === 0 ? { flexGrow: 1 } : null,
          ]}
          alwaysBounceVertical
          overScrollMode="always"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchLoads(true)}
              colors={[DS.primary]}
              tintColor={DS.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={styles.emptyStateText}>
                No pending or accepted loads available to return.
              </Text>
            </View>
          }
          renderItem={renderItem}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: DS.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: DS.border,
  },
  backButton: { marginRight: 16 },
  title: { ...TYPO.s1, color: DS.textPrimary },
  listContainer: { padding: 16, gap: 12 },
  card: {
    backgroundColor: DS.white,
    borderRadius: RADIUS.md,
    padding: 16,
    borderWidth: 1,
    borderColor: DS.border,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 8,
  },
  cardTitle: { ...TYPO.s2, color: DS.textPrimary },
  subText: { ...TYPO.c1, color: DS.textSecondary, marginTop: 2 },
  statusBadge: {
    borderRadius: RADIUS.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusBadgeText: {
    ...TYPO.c3,
    fontWeight: WEIGHT.semibold,
  },
  cardBody: { gap: 4 },
  detailText: { ...TYPO.c1, color: DS.textSecondary },
  cardActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: DS.border,
  },
  detailButton: {
    flex: 1,
    height: 40,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: DS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  detailButtonText: { ...TYPO.c2, color: DS.textPrimary },
  acceptButton: {
    flex: 1.4,
    height: 40,
    borderRadius: RADIUS.md,
    backgroundColor: DS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  acceptButtonText: { ...TYPO.c2, color: DS.white },
  disabledButton: { opacity: 0.6 },
  emptyState: { padding: 32, alignItems: "center" },
  emptyStateText: { ...TYPO.b3, color: DS.textTertiary },
});
