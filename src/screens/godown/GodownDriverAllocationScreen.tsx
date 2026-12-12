import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "@react-navigation/native";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  DeviceEventEmitter,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import AppHeader from "../../components/common/AppHeader";
import ScreenContainer from "../../components/common/ScreenContainer";
import {
  DS,
  EYEBROW,
  PALETTE,
  RADIUS,
  TYPO,
} from "../../constants/designSystem";
import {
  createDriverAllocation,
  getCylinderProducts,
} from "../../services/godownService";

export default function GodownDriverAllocationScreen() {
  const {
    id,
    name,
    allocated,
    allocatedToday,
    carriedForward,
    delivered,
    empty,
    inHand,
  } = useLocalSearchParams<{
    id?: string;
    name?: string;
    allocated?: string;
    allocatedToday?: string;
    carriedForward?: string;
    delivered?: string;
    empty?: string;
    inHand?: string;
  }>();

  // Cylinders the driver never returned on a previous day. They no longer
  // block a new allocation - they are carried forward and added on top of it.
  const carriedForwardQty = Number(carriedForward || 0);

  const [products, setProducts] = useState<any>({
    domestic: [],
    commercial: [],
  });
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const allocationRequestRef = useRef<{
    fingerprint: string;
    clientTxId: string;
  } | null>(null);

  const fetchProducts = useCallback(async (showLoader = true) => {
    try {
      if (showLoader) setLoading(true);
      const data = await getCylinderProducts();
      const freshProducts = data || { domestic: [], commercial: [] };
      setProducts(freshProducts);
      return freshProducts;
    } catch (error) {
      console.log("Products error:", error);
      return null;
    } finally {
      if (showLoader) setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void fetchProducts();
      const refreshInterval = setInterval(() => {
        void fetchProducts(false);
      }, 15000);

      return () => clearInterval(refreshInterval);
    }, [fetchProducts]),
  );

  const onRefresh = useCallback(async () => {
    try {
      setRefreshing(true);
      await fetchProducts(false);
    } finally {
      setRefreshing(false);
    }
  }, [fetchProducts]);

  const total = Object.values(quantities).reduce((sum, item) => sum + item, 0);

  const clampQuantitiesToStock = useCallback((freshProducts: any) => {
    const stockByProductId = new Map<number, number>(
      [...(freshProducts?.domestic || []), ...(freshProducts?.commercial || [])]
        .map((product: any) =>
          [Number(product.id), Number(product.availableQuantity || 0)] as [number, number],
        ),
    );

    setQuantities((previous) => {
      let changed = false;
      const next = { ...previous };
      for (const [productId, quantity] of Object.entries(previous)) {
        const available = stockByProductId.get(Number(productId));
        if (available !== undefined && quantity > available) {
          next[Number(productId)] = Math.max(0, available);
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, []);

  useEffect(() => {
    clampQuantitiesToStock(products);
  }, [products, clampQuantitiesToStock]);

  const setQtyFromInput = (
    productId: number,
    text: string,
    available: number,
  ) => {
    const digits = text.replace(/[^0-9]/g, "");
    const parsed = digits === "" ? 0 : parseInt(digits, 10);
    const clamped = Math.min(Math.max(0, parsed), Math.max(0, available));

    setQuantities((prev) => ({
      ...prev,
      [productId]: clamped,
    }));
  };

  const handleConfirm = async () => {
    try {
      if (!id || total <= 0) return;

      setSubmitting(true);

      const freshProducts = await fetchProducts(false);
      if (!freshProducts) {
        Alert.alert(
          "Stock Check Failed",
          "Current stock could not be refreshed. Please try again before allocating.",
        );
        return;
      }

      const freshAllProducts = [
        ...(freshProducts.domestic || []),
        ...(freshProducts.commercial || []),
      ];
      const insufficientItems = freshAllProducts.filter(
        (product: any) =>
          Number(quantities[Number(product.id)] || 0) >
          Number(product.availableQuantity || 0),
      );
      if (insufficientItems.length) {
        clampQuantitiesToStock(freshProducts);
        const first = insufficientItems[0];
        Alert.alert(
          "Stock Changed",
          `${first.name} now has ${Number(first.availableQuantity || 0)} available. The requested quantity has been adjusted; review it and confirm again.`,
        );
        return;
      }

      const items = freshAllProducts
        .map((item: any) => ({
          product_id: item.id,
          quantity: quantities[item.id] || 0,
        }))
        .filter((item) => item.quantity > 0);

      const fingerprint = JSON.stringify({ driver_id: Number(id), items });
      if (allocationRequestRef.current?.fingerprint !== fingerprint) {
        const storageKey = `@lpg_pending_driver_allocation_${id}`;
        let savedRequest: { fingerprint: string; clientTxId: string } | null = null;
        try {
          const raw = await AsyncStorage.getItem(storageKey);
          savedRequest = raw ? JSON.parse(raw) : null;
        } catch {
          savedRequest = null;
        }
        allocationRequestRef.current =
          savedRequest?.fingerprint === fingerprint
            ? savedRequest
            : {
                fingerprint,
                clientTxId: `alloc_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`,
              };
      }

      const storageKey = `@lpg_pending_driver_allocation_${id}`;
      await AsyncStorage.setItem(
        storageKey,
        JSON.stringify(allocationRequestRef.current),
      );

      const result = await createDriverAllocation({
        driver_id: Number(id),
        client_tx_id: allocationRequestRef.current.clientTxId,
        items,
      });

      allocationRequestRef.current = null;
      await AsyncStorage.removeItem(storageKey);

      DeviceEventEmitter.emit("DRIVER_ALLOCATION_CREATED");

      const carried = Number(
        result?.data?.carriedForward ?? carriedForwardQty ?? 0,
      );

      if (carried > 0) {
        Alert.alert(
          "Allocation Confirmed",
          `${total} cylinder(s) allocated. ${carried} cylinder(s) still in hand from previous day(s) have been carried forward, so the driver now holds ${total + carried} in total.`,
          [{ text: "OK", onPress: () => router.back() }],
        );
        return;
      }

      router.back();
    } catch (error: any) {
      const message =
        error?.response?.data?.message ||
        "Failed to create allocation. Please try again.";
      console.log("Create allocation error:", error?.response?.data || error);
      if (error?.response?.status === 400 && /insufficient stock/i.test(message)) {
        const latestStock = error?.response?.data?.availableStock;
        if (latestStock?.productId && Number.isFinite(Number(latestStock.quantity))) {
          const patchedProducts = {
            ...products,
            domestic: (products.domestic || []).map((product: any) =>
              Number(product.id) === Number(latestStock.productId)
                ? { ...product, availableQuantity: Number(latestStock.quantity) }
                : product,
            ),
            commercial: (products.commercial || []).map((product: any) =>
              Number(product.id) === Number(latestStock.productId)
                ? { ...product, availableQuantity: Number(latestStock.quantity) }
                : product,
            ),
          };
          setProducts(patchedProducts);
          clampQuantitiesToStock(patchedProducts);
        }
        const freshProducts = await fetchProducts(false);
        if (freshProducts) clampQuantitiesToStock(freshProducts);
      }
      Alert.alert("Allocation Failed", message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScreenContainer refreshing={refreshing} onRefresh={onRefresh}>
      <AppHeader />

      <View style={styles.content}>
        <View style={styles.titleRow}>
          <TouchableOpacity onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={24} color={DS.textPrimary} />
          </TouchableOpacity>

          <View>
            <Text style={styles.driverName}>{name || "Driver"}</Text>
            <Text style={styles.subText}>{inHand || 0} cylinders in hand</Text>
          </View>
        </View>

        {carriedForwardQty > 0 ? (
          <View style={styles.carryForwardCard}>
            <Ionicons name="repeat-outline" size={20} color={DS.orange} />

            <View style={styles.carryForwardTextBox}>
              <Text style={styles.carryForwardTitle}>
                {carriedForwardQty} cylinder(s) carried forward
              </Text>
              <Text style={styles.carryForwardSub}>
                Not returned on a previous day. They stay with the driver and
                are added on top of whatever you allocate now.
              </Text>
            </View>
          </View>
        ) : null}

        <View style={styles.allocationHeader}>
          <Text style={styles.allocationTitle}>QUANTITY TO ALLOCATE</Text>
          <Text style={styles.totalText}>Total: {total}</Text>
        </View>

        {loading ? (
          <View style={styles.loaderBox}>
            <ActivityIndicator color={DS.primary} />
          </View>
        ) : (
          <>
            <Text style={styles.categoryTitle}>DOMESTIC</Text>

            {(products.domestic || []).map((item: any) => (
              <CylinderRow
                key={item.id}
                item={{
                  id: item.id,
                  title: item.name || "Domestic",
                  subTitle: item.category || "",
                }}
                available={Number(item.availableQuantity || 0)}
                value={quantities[item.id] || 0}
                onChangeQty={(text: string) =>
                  setQtyFromInput(
                    item.id,
                    text,
                    Number(item.availableQuantity || 0),
                  )
                }
              />
            ))}

            <Text style={styles.categoryTitle}>COMMERCIAL</Text>

            {(products.commercial || []).map((item: any) => (
              <CylinderRow
                key={item.id}
                item={{
                  id: item.id,
                  title: item.name || "Commercial",
                  subTitle: item.category || "",
                }}
                available={Number(item.availableQuantity || 0)}
                value={quantities[item.id] || 0}
                onChangeQty={(text: string) =>
                  setQtyFromInput(
                    item.id,
                    text,
                    Number(item.availableQuantity || 0),
                  )
                }
              />
            ))}
          </>
        )}

        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>DRIVER SUMMARY</Text>

          <View style={styles.summaryRow}>
            <Summary
              value={allocated || "0"}
              label="Allocated"
              color={DS.primary}
            />
            <Summary
              value={delivered || "0"}
              label="Delivered"
              color={DS.green}
            />
            <Summary
              value={empty || "0"}
              label="Empty Collected"
              color={DS.textPrimary}
            />
            <Summary value={inHand || "0"} label="In-Hand" color={DS.orange} />
          </View>

          {carriedForwardQty > 0 ? (
            <Text style={styles.summaryFootnote}>
              Allocated includes {carriedForwardQty} carried forward
              {allocatedToday ? ` + ${allocatedToday} allocated today` : ""}.
              This allocation adds {total} more.
            </Text>
          ) : null}
        </View>

        <TouchableOpacity
          activeOpacity={0.85}
          style={[styles.confirmButton, total === 0 && styles.confirmDisabled]}
          disabled={total === 0 || submitting}
          onPress={handleConfirm}
        >
          <Ionicons name="checkmark" size={18} color={DS.white} />
          <Text style={styles.confirmText}>
            {submitting ? "Saving..." : "Confirm Allocation"}
          </Text>
        </TouchableOpacity>
      </View>
    </ScreenContainer>
  );
}

function CylinderRow({ item, value, available, onChangeQty }: any) {
  const outOfStock = available <= 0;
  const atLimit = !outOfStock && value >= available;

  return (
    <View style={styles.cylinderRow}>
      <View style={styles.rowTop}>
        <View style={styles.iconBox}>
          <Ionicons name="cube-outline" size={22} color={DS.textSecondary} />
        </View>

        <View style={styles.cylinderInfo}>
          <Text style={styles.cylinderTitle}>{item.title}</Text>
          <Text style={styles.cylinderSub}>{item.subTitle}</Text>
          <Text
            style={[
              styles.availableText,
              outOfStock && styles.availableTextEmpty,
            ]}
          >
            Available: {available}
          </Text>
        </View>

        <TextInput
          style={[styles.qtyInput, outOfStock && styles.qtyInputDisabled]}
          value={value ? String(value) : ""}
          onChangeText={onChangeQty}
          keyboardType="number-pad"
          placeholder="0"
          placeholderTextColor={DS.textTertiary}
          editable={!outOfStock}
          textAlign="center"
          maxLength={6}
        />
      </View>

      {outOfStock ? (
        <Text style={styles.qtyHelperError}>
          Out of stock — cannot allocate
        </Text>
      ) : atLimit ? (
        <Text style={styles.qtyHelperError}>
          Only {available} available in stock
        </Text>
      ) : null}
    </View>
  );
}

function Summary({ value, label, color }: any) {
  return (
    <View style={styles.summaryItem}>
      <Text style={[styles.summaryValue, { color }]}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 110 },
  loaderBox: { height: 220, alignItems: "center", justifyContent: "center" },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    marginBottom: 20,
  },
  driverName: { ...TYPO.s1, color: DS.textPrimary },
  subText: { ...TYPO.c1, color: DS.textSecondary, marginTop: 2 },
  carryForwardCard: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
    backgroundColor: DS.surface,
    borderWidth: 1,
    borderColor: DS.orange,
    borderRadius: RADIUS.lg,
    padding: 12,
    marginBottom: 16,
  },
  carryForwardTextBox: { flex: 1 },
  carryForwardTitle: { ...TYPO.b4, color: DS.textPrimary },
  carryForwardSub: {
    ...TYPO.c1,
    color: DS.textSecondary,
    marginTop: 2,
  },
  allocationHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  allocationTitle: {
    ...EYEBROW,
    color: DS.textSecondary,
    letterSpacing: 0.8,
  },
  totalText: { ...TYPO.c2, color: DS.textPrimary },
  categoryTitle: {
    ...EYEBROW,
    color: DS.textSecondary,
    letterSpacing: 0.8,
    marginBottom: 8,
    marginTop: 8,
  },
  cylinderRow: {
    backgroundColor: DS.card,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.lg,
    padding: 12,
    marginBottom: 10,
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: RADIUS.md,
    backgroundColor: DS.surface,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  cylinderInfo: { flex: 1 },
  cylinderTitle: { ...TYPO.b4, color: DS.textPrimary },
  cylinderSub: { ...TYPO.c1, color: DS.textSecondary, marginTop: 2 },
  availableText: { ...TYPO.c2, color: DS.primary, marginTop: 4 },
  availableTextEmpty: { color: DS.red },
  qtyInput: {
    width: 100,
    minHeight: 46,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    backgroundColor: DS.card,
    color: DS.textPrimary,
    fontSize: 18,
    fontWeight: "600",
    includeFontPadding: false,
    textAlign: "center",
    textAlignVertical: "center",
    paddingVertical: 0,
    paddingHorizontal: 12,
  },
  qtyInputDisabled: {
    backgroundColor: DS.surface,
    color: DS.textTertiary,
  },
  qtyHelperError: {
    ...TYPO.c2,
    color: DS.red,
    marginTop: 8,
  },
  summaryCard: {
    backgroundColor: DS.surface,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.lg,
    padding: 16,
    marginTop: 8,
  },
  summaryTitle: {
    ...EYEBROW,
    color: DS.textSecondary,
    letterSpacing: 0.8,
    marginBottom: 16,
  },
  summaryRow: { flexDirection: "row", justifyContent: "space-between" },
  summaryFootnote: {
    ...TYPO.c1,
    color: DS.textSecondary,
    marginTop: 14,
  },
  summaryItem: { alignItems: "center", flex: 1 },
  summaryValue: { ...TYPO.s1 },
  summaryLabel: {
    ...TYPO.c3,
    color: DS.textSecondary,
    marginTop: 4,
    textAlign: "center",
  },
  confirmButton: {
    height: 52,
    backgroundColor: DS.primary,
    borderRadius: RADIUS.lg,
    marginTop: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  confirmDisabled: { backgroundColor: PALETTE.primary200 },
  confirmText: { ...TYPO.s2, color: DS.white },
});
