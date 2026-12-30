import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  InteractionManager,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import AppHeader from "../components/common/AppHeader";
import DashboardLoadingState from "../components/common/DashboardLoadingState";
import ScreenContainer from "../components/common/ScreenContainer";
import { showToast } from "../components/common/ToastManager";
import ConfirmDeliveryModal from "../components/ui/ConfirmDeliveryModal";
import DeliveryCard from "../components/ui/DeliveryCard";
import { APP_ROLES } from "../constants/appRole";
import { AUTH_USER_KEY, getHomeRouteByRole } from "../constants/auth";
import { DS, PALETTE, RADIUS, TYPO } from "../constants/designSystem";
import { useDateRange } from "../context/DateRangeContext";
import { useNetworkActions, useNetworkStatus } from "../context/NetworkContext";
import api, { isRequestCancellation } from "../services/api";
import { networkMonitor } from "../services/network/networkMonitor";
import { deliveryCache } from "../services/offline/deliveryCache";
import { offlineQueue } from "../services/offline/offlineQueue";
import { syncEngine } from "../services/offline/syncEngine";
import { DriverDeliveriesResponse, DriverDeliveryItem } from "../types";

type FinderMode = "NUMBER" | "SCAN" | "QR";

type TransactionType = "SALE" | "RETURN";
type ReturnCategory = "COMMERCIAL" | "DOMESTIC";
type ReturnPaymentMethod = "CASH" | "UPI" | "CARD";
type ReturnReason = "DISCONNECTION" | "TRANSFER" | "SURRENDER" | "OTHER";

type ReturnProduct = {
  id: number;
  name: string;
  type: string;
  price: number;
  categoryName: string;
};

const RETURN_REASONS: { key: ReturnReason; label: string }[] = [
  { key: "DISCONNECTION", label: "Disconnection" },
  { key: "TRANSFER", label: "Transfer" },
  { key: "SURRENDER", label: "Surrender" },
  { key: "OTHER", label: "Other" },
];

type FoundCustomer = {
  id: number | null;
  name: string;
  phone: string;
  address?: string;
  consumerNumber?: string;
  consumerId?: string;
  bookingNumber?: string;
  bookingStatus?: "PENDING" | "DELIVERED";
  bookDate?: string;
  cashmemoNumber?: string;
  equipment?: string;
  totalAmount?: number | null;
  pendingBookingsCount?: number;
  customerType?: "NEW" | "EXISTING";
  canReturnCylinder?: boolean;
  productType?: string;
  type?: string;
  quantity?: number;
};

type BatchItem = {
  allocationSaleId: number;
  allocationSalesItemId: number;
  batchNo: string;
  productId: number;
  productName: string;
  productType: "DOMESTIC" | "COMMERCIAL";
  productPrice: number;
  size?: string;
  totalAllocated: number;
  delivered: number;
  returned: number;
  defective: number;
  pending: number;
  allocatedAt: string;
};

const formatBatchType = (type?: string) => {
  if (type === "DOMESTIC") return "Domestic";
  if (type === "COMMERCIAL") return "Commercial";
  return type || "Domestic";
};

const formatSize = (batch: BatchItem) => {
  if (batch.size) return batch.size;
  const match = batch.productName?.match(/\d+\.?\d*\s?kg/i);
  return match?.[0] || "";
};

const extractBookingCode = (rawInput: string): string => {
  const raw = String(rawInput ?? "").trim();
  if (!raw) return "";

  if (raw.startsWith("{") && raw.endsWith("}")) {
    try {
      const parsed = JSON.parse(raw);
      for (const key of [
        "bookingNumber",
        "booking_number",
        "bookingNo",
        "bookNo",
        "book_no",
        "bookingId",
        "booking_id",
        "orderNumber",
        "order_number",
        "orderNo",
        "order_no",
        "orderId",
        "order_id",
      ]) {
        if (parsed?.[key]) return String(parsed[key]).trim();
      }
    } catch {
      // Fall through to text parsing
    }
  }

  const kvMatch = raw.match(
    /(?:book(?:ing)?\s*(?:no|number|id)?|order\s*(?:no|number|id)?)\s*[:=-]\s*([A-Za-z0-9\-/_.]+)/i,
  );
  if (kvMatch?.[1]) {
    return kvMatch[1].trim();
  }

  if (/^https?:\/\//i.test(raw) || raw.includes("?")) {
    try {
      const queryPart = raw.includes("?") ? raw.split("?")[1] : "";
      const params = new URLSearchParams(queryPart);
      for (const key of [
        "bookingNo",
        "booking_no",
        "bookingNumber",
        "booking_number",
        "bookNo",
        "orderNo",
        "order_no",
        "orderNumber",
        "bookingId",
      ]) {
        const val = params.get(key);
        if (val) return val.trim();
      }
    } catch {
      // Ignore query parse failures
    }
  }

  return raw;
};

export default function DeliveriesScreen() {
  const router = useRouter();
  const { range, rangeKey } = useDateRange();
  const rangeStartDate = range?.startDate;
  const rangeEndDate = range?.endDate;
  const { isOnline, isSlowNetwork } = useNetworkStatus();
  const { syncNow } = useNetworkActions();
  const [driverId, setDriverId] = useState<number | null>(null);
  const driverIdRef = useRef<number | null>(driverId);
  const [agencyId, setAgencyId] = useState<number | null>(null);
  const agencyIdRef = useRef<number | null>(agencyId);

  const [dashboard, setDashboard] = useState<DriverDeliveriesResponse | null>(
    null,
  );
  const dashboardRef = useRef(dashboard);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [activeTab, setActiveTab] = useState<"TODAY" | "COMMERCIAL" | "COMPLAINTS">("TODAY");
  const [driverComplaints, setDriverComplaints] = useState<any[]>([]);
  const [complaintsLoading, setComplaintsLoading] = useState(false);
  const [acceptingComplaintId, setAcceptingComplaintId] = useState<number | null>(null);
  const [rejectComplaintTarget, setRejectComplaintTarget] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectingComplaintId, setRejectingComplaintId] = useState<number | null>(null);
  const [activeComplaint, setActiveComplaint] = useState<any | null>(null);

  const [confirmVisible, setConfirmVisible] = useState(false);
  const [selectedSale, setSelectedSale] = useState<DriverDeliveryItem | null>(
    null,
  );
  const [confirmLoading, setConfirmLoading] = useState(false);

  const [finderVisible, setFinderVisible] = useState(false);
  const [finderMode, setFinderMode] = useState<FinderMode>("QR");
  const [consumerNumber, setConsumerNumber] = useState("");
  const [findingCustomer, setFindingCustomer] = useState(false);
  const [scanned, setScanned] = useState(false);

  const [foundCustomer, setFoundCustomer] = useState<FoundCustomer | null>(
    null,
  );

  const [batchModalVisible, setBatchModalVisible] = useState(false);
  const [availableBatches, setAvailableBatches] = useState<BatchItem[]>([]);
  const [batchLoading, setBatchLoading] = useState(false);
  const [selectedBatch, setSelectedBatch] = useState<BatchItem | null>(null);
  const [pendingCreateSaleOpen, setPendingCreateSaleOpen] = useState(false);

  const [createSaleVisible, setCreateSaleVisible] = useState(false);
  const [createSaleLoading, setCreateSaleLoading] = useState(false);

  const [salePaymentMethod, setSalePaymentMethod] = useState<
    "CASH" | "UPI" | "ONLINE" | "CREDIT"
  >("CASH");
  const [saleAmount, setSaleAmount] = useState("950");
  const [transportCash, setTransportCash] = useState(false);
  const [transportationCharge, setTransportationCharge] = useState("");
  const [emptyCylinderQty, setEmptyCylinderQty] = useState(1);
  const [saleQty, setSaleQty] = useState(1);
  const [otp, setOtp] = useState("");

  // Sale vs Return toggle (chosen inside the batch/return modal).
  const [transactionType, setTransactionType] =
    useState<TransactionType>("SALE");

  // Return flow state.
  const [returnCategory, setReturnCategory] =
    useState<ReturnCategory>("COMMERCIAL");
  const [returnProducts, setReturnProducts] = useState<ReturnProduct[]>([]);
  const [returnProductsLoading, setReturnProductsLoading] = useState(false);
  const [selectedReturnProduct, setSelectedReturnProduct] =
    useState<ReturnProduct | null>(null);
  const [returnQty, setReturnQty] = useState(1);
  const [returnPaymentMethod, setReturnPaymentMethod] =
    useState<ReturnPaymentMethod>("CASH");
  const [returnAmount, setReturnAmount] = useState("0");
  const [returnReason, setReturnReason] =
    useState<ReturnReason>("DISCONNECTION");
  const [returnOtp, setReturnOtp] = useState("");
  const [returnSubmitting, setReturnSubmitting] = useState(false);

  const [permission, requestPermission] = useCameraPermissions();

  useEffect(() => {
    dashboardRef.current = dashboard;
  }, [dashboard]);

  const resolveDriverId = useCallback(async (): Promise<number | null> => {
    if (driverIdRef.current) return driverIdRef.current;
    try {
      const raw = await AsyncStorage.getItem(AUTH_USER_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (parsed?.role && parsed.role !== APP_ROLES.DRIVER) {
        return null;
      }
      const aid = Number(parsed?.agency_id || parsed?.agencyId);
      if (aid && !Number.isNaN(aid)) {
        agencyIdRef.current = aid;
        setAgencyId(aid);
      }
      const id = Number(parsed?.driver_id || parsed?.id || parsed?.user_id);
      if (id && !Number.isNaN(id)) {
        driverIdRef.current = id;
        setDriverId(id);
        return id;
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  const resolveDriverAgencyId = useCallback(async (): Promise<number | null> => {
    if (agencyIdRef.current) return agencyIdRef.current;
    try {
      const raw = await AsyncStorage.getItem(AUTH_USER_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      const aid = Number(parsed?.agency_id || parsed?.agencyId);
      if (aid && !Number.isNaN(aid)) {
        agencyIdRef.current = aid;
        setAgencyId(aid);
        return aid;
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  const fetchDeliveries = useCallback(
    async (isSilent = false) => {
      try {
        if (!isSilent) {
          setLoading(true);
        }
        setError("");

        const raw = await AsyncStorage.getItem(AUTH_USER_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed?.role && parsed.role !== APP_ROLES.DRIVER) {
          router.replace(getHomeRouteByRole(parsed.role) as any);
          return;
        }

        let activeDriverId = await resolveDriverId();

        if (!activeDriverId) {
          // Cold launch retry: wait 200ms in case AsyncStorage is resolving
          await new Promise((r) => setTimeout(r, 200));
          activeDriverId = await resolveDriverId();
        }

        if (!activeDriverId) {
          setError("Driver session not found");
          return;
        }

        // 1. Instantly load cached deliveries first so the driver is never blocked by network latency
        const cached = await deliveryCache.getCachedDeliveries(activeDriverId);
        const pending = await offlineQueue.getPendingActions();
        if (cached) {
          const merged = deliveryCache.mergePendingActions(cached, pending);
          setDashboard(merged);
          if (!isSilent) {
            setLoading(false);
          }
        }

        // 2. If completely offline, don't attempt network fetch
        const netState = networkMonitor.getState();
        if (!netState.isOnline || netState.isSimulatedOffline) {
          if (!cached) {
            setError("No connection and no local delivery data found");
          }
          return;
        }

        const params = new URLSearchParams();
        if (rangeStartDate && rangeEndDate) {
          params.append("startDate", rangeStartDate);
          params.append("endDate", rangeEndDate);
        }
        const queryStr = params.toString() ? `?${params.toString()}` : "";

        let response;
        try {
          response = await api.get(
            `/drivers/${activeDriverId}/app-deliveries${queryStr}`,
            // Allow for a cold backend / slow connection; the cache is already
            // rendered while this request completes.
            { timeout: 30000 },
          );
        } catch (initialErr: any) {
          // If no local cache exists and initial call experiences a transient hiccup
          // (e.g. backend spinup/network handshake), retry once automatically before erroring out.
          if (!cached && !dashboardRef.current) {
            await new Promise((r) => setTimeout(r, 450));
            response = await api.get(
              `/drivers/${activeDriverId}/app-deliveries${queryStr}`,
              { timeout: 30000 },
            );
          } else {
            throw initialErr;
          }
        }

        if (response.data?.success) {
          await deliveryCache.saveDeliveries(activeDriverId, response.data.data);
          const currentPending = await offlineQueue.getPendingActions();
          const mergedWithPending = deliveryCache.mergePendingActions(
            response.data.data,
            currentPending,
          );
          setDashboard(mergedWithPending);
        } else if (!cached) {
          setError("Failed to load deliveries");
        }
      } catch (err: any) {
        console.warn(
          "fetchDeliveries error:",
          err?.response?.data || err.message,
        );
        // If we don't have any cached data displayed, show error
        if (!dashboardRef.current) {
          setError("Failed to load deliveries");
        }
      } finally {
        setLoading(false);
      }
    },
    [resolveDriverId, rangeStartDate, rangeEndDate],
  );

  useEffect(() => {
    const unsub = syncEngine.onSyncComplete(() => {
      fetchDeliveries(true);
    });
    return unsub;
  }, [fetchDeliveries]);

  const fetchDriverComplaints = useCallback(async () => {
    try {
      const activeDriverId = await resolveDriverId();
      if (!activeDriverId) return;
      setComplaintsLoading(true);
      const res = await api.get(`/drivers/${activeDriverId}/complaints`);
      if (res.data?.success && Array.isArray(res.data.data)) {
        setDriverComplaints(res.data.data);
      }
    } catch {
      // non-blocking when offline
    } finally {
      setComplaintsLoading(false);
    }
  }, [resolveDriverId]);

  useFocusEffect(
    useCallback(() => {
      fetchDeliveries();
      void fetchDriverComplaints();
    }, [fetchDeliveries, fetchDriverComplaints, rangeKey]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchDeliveries(true);
    setRefreshing(false);
  };

  const handleOpenConfirm = (item: DriverDeliveryItem) => {
    setSelectedSale(item);
    setConfirmVisible(true);
  };

  const handleConfirmDelivery = async (payload: {
    payment_method: "CASH" | "UPI" | "ONLINE" | "CREDIT";
    empty_cylinder_qty: number;
  }) => {
    if (!selectedSale) return;

    const activeDriverId = (await resolveDriverId()) || driverId;
    const saleToConfirm = selectedSale;
    const isLowNetwork = !isOnline || isSlowNetwork;

    const saveOfflineAndProceed = async (reason?: string) => {
      if (activeDriverId) {
        await offlineQueue.enqueue({
          type: "CONFIRM_DELIVERY",
          endpoint: `/drivers/sale/${saleToConfirm.saleId}/deliver`,
          method: "PUT",
          payload: {
            payment_method: payload.payment_method,
            empty_cylinder_qty: payload.empty_cylinder_qty,
            empty_product_id: 8,
            created_by: 7,
          },
          metadata: {
            title: `Delivery: ${saleToConfirm.customerName}`,
            subtitle: `${payload.payment_method} ₹${saleToConfirm.totalAmount} • ${payload.empty_cylinder_qty} Empty`,
            customerName: saleToConfirm.customerName,
            saleId: saleToConfirm.saleId,
            amount: saleToConfirm.totalAmount,
            emptyCylinderQty: payload.empty_cylinder_qty,
            createdAt: new Date().toISOString(),
            driverId: activeDriverId,
          },
        });

        // Optimistically update local cache and state
        const updated = await deliveryCache.applyOptimisticDelivery(
          activeDriverId,
          saleToConfirm.saleId,
          payload,
        );
        if (updated) {
          setDashboard(updated);
        }
      }

      setConfirmVisible(false);
      setSelectedSale(null);
      showToast(
        reason || "Delivery saved offline! Will sync automatically when connection recovers.",
        "info",
      );
      if (isOnline) {
        syncNow();
      }
    };

    // If slow network or offline, save immediately without keeping driver waiting
    if (isLowNetwork) {
      await saveOfflineAndProceed();
      return;
    }

    try {
      setConfirmLoading(true);

      await api.put(
        `/drivers/sale/${saleToConfirm.saleId}/deliver`,
        {
          payment_method: payload.payment_method,
          empty_cylinder_qty: payload.empty_cylinder_qty,
          empty_product_id: 8,
          created_by: 7,
        },
        { timeout: 7000 },
      );

      setConfirmVisible(false);
      setSelectedSale(null);
      setConfirmLoading(false);
      fetchDeliveries(true).catch((e) => console.warn("Background fetchDeliveries error:", e));
    } catch (err: any) {
      console.warn("Confirm delivery API error:", err?.response?.data || err.message);

      const isNetworkIssue =
        !isRequestCancellation(err) &&
        (!err.response ||
        err.code === "ECONNABORTED" ||
        err.message?.includes("timeout") ||
        err.message?.includes("Network Error"));

      if (isNetworkIssue) {
        // Fallback to offline queue smoothly
        await saveOfflineAndProceed(
          "Poor network detected — delivery saved locally and will sync in background.",
        );
      } else {
        Alert.alert("Error", err?.response?.data?.message || "Failed to confirm");
      }
    } finally {
      setConfirmLoading(false);
    }
  };

  const resetCreateSaleForm = (isNewCustomer = false) => {
    setSalePaymentMethod("CASH");
    setSaleAmount("950");
    setTransportCash(false);
    setTransportationCharge("");
    setEmptyCylinderQty(isNewCustomer ? 0 : 1);
    setSaleQty(1);
    setOtp("");
    setSelectedBatch(null);
    setAvailableBatches([]);
  };

  const resetReturnForm = (category: ReturnCategory = "COMMERCIAL") => {
    setReturnCategory(category);
    setReturnProducts([]);
    setSelectedReturnProduct(null);
    setReturnQty(1);
    setReturnPaymentMethod("CASH");
    setReturnAmount("0");
    setReturnReason("DISCONNECTION");
    setReturnOtp("");
    setReturnSubmitting(false);
  };

  const handleOpenFinder = async () => {
    setFinderVisible(true);
    setFinderMode("QR");
    setConsumerNumber("");
    setScanned(false);

    if (!permission?.granted) {
      await requestPermission();
    }
  };

  const handleCloseFinder = () => {
    setFinderVisible(false);
    setConsumerNumber("");
    setScanned(false);
    Keyboard.dismiss();
  };

  const handleSwitchFinderMode = async (mode: FinderMode) => {
    setFinderMode(mode);
    setScanned(false);

    if (mode === "QR" && !permission?.granted) {
      await requestPermission();
    }
  };

  const fetchAvailableBatches = async () => {
    const activeDriverId = await resolveDriverId();
    if (!activeDriverId) {
      setAvailableBatches([]);
      return;
    }

    try {
      setBatchLoading(true);

      // Load cached batches first
      const cachedBatches = await deliveryCache.getCachedBatches(activeDriverId);
      if (cachedBatches && cachedBatches.length > 0) {
        setAvailableBatches(cachedBatches);
      }

      if (!isOnline) {
        return;
      }

      const response = await api.get(
        `/drivers/${activeDriverId}/available-batches`,
        { timeout: 7000 },
      );

      if (response.data?.success) {
        const batches = response.data.data || [];
        setAvailableBatches(batches);
        await deliveryCache.saveBatches(activeDriverId, batches);
      }
    } catch (err: any) {
      console.warn("fetchAvailableBatches error:", err?.response?.data || err.message);
      const cachedBatches = await deliveryCache.getCachedBatches(activeDriverId);
      if (cachedBatches && cachedBatches.length > 0) {
        setAvailableBatches(cachedBatches);
      }
    } finally {
      setBatchLoading(false);
    }
  };

  const handleFindCustomer = async (
    value?: string,
    source: "MANUAL" | "QR" = "MANUAL",
  ) => {
    const rawValue = (value || consumerNumber).trim();
    const searchValue = source === "QR" ? extractBookingCode(rawValue) : rawValue;

    if (!searchValue) {
      Alert.alert(
        "Required",
        "Please enter Booking Number, Consumer Number, or Phone number",
      );
      return;
    }

    try {
      setFindingCustomer(true);

      const setupCustomerFound = async (customer: {
        id?: number | null;
        name: string;
        phone: string;
        address?: string;
        consumerNumber?: string;
        consumerId?: string;
        bookingNumber?: string;
        bookingStatus?: "PENDING" | "DELIVERED";
        bookDate?: string;
        cashmemoNumber?: string;
        equipment?: string;
        totalAmount?: number | null;
        pendingBookingsCount?: number;
        customerType?: "NEW" | "EXISTING";
        canReturnCylinder?: boolean;
        productType?: string;
        quantity?: number;
        agencyId?: number;
      }) => {
        const validId = customer.id && Number(customer.id) > 0 ? Number(customer.id) : null;
        const resolvedCustomerType: "NEW" | "EXISTING" =
          customer.customerType === "NEW" || customer.canReturnCylinder === false
            ? "NEW"
            : "EXISTING";
        const resolvedCanReturn = resolvedCustomerType === "EXISTING";

        setFoundCustomer({
          id: validId,
          name: customer.name || "",
          phone: customer.phone || "",
          address: customer.address || "",
          consumerNumber: customer.consumerNumber || undefined,
          consumerId: customer.consumerId || undefined,
          bookingNumber: customer.bookingNumber || undefined,
          bookingStatus: customer.bookingStatus || (customer.bookingNumber ? "PENDING" : undefined),
          bookDate: customer.bookDate || undefined,
          cashmemoNumber: customer.cashmemoNumber || undefined,
          equipment: customer.equipment || undefined,
          totalAmount: customer.totalAmount ?? null,
          pendingBookingsCount: customer.pendingBookingsCount,
          customerType: resolvedCustomerType,
          canReturnCylinder: resolvedCanReturn,
          productType: customer.productType || "Domestic",
          quantity: Number(customer.quantity || 1),
        });

        const activeAgencyId = await resolveDriverAgencyId();

        // Cache customer record scoped by agency
        await deliveryCache.cacheCustomer(
          {
            id: validId,
            name: customer.name || "",
            phone: customer.phone || "",
            address: customer.address || "",
            consumerNumber: customer.consumerNumber || undefined,
            consumerId: customer.consumerId || undefined,
            bookingNumber: customer.bookingNumber || undefined,
            bookingStatus: customer.bookingStatus || (customer.bookingNumber ? "PENDING" : undefined),
            bookDate: customer.bookDate || undefined,
            cashmemoNumber: customer.cashmemoNumber || undefined,
            equipment: customer.equipment || undefined,
            totalAmount: customer.totalAmount ?? null,
            customerType: resolvedCustomerType,
            canReturnCylinder: resolvedCanReturn,
            productType: customer.productType || "Domestic",
            quantity: Number(customer.quantity || 1),
            agencyId: activeAgencyId || undefined,
          },
          activeAgencyId || undefined,
        );

        handleCloseFinder();
        resetCreateSaleForm(!resolvedCanReturn);

        const defaultCategory: ReturnCategory = String(
          customer.productType || "",
        )
          .toUpperCase()
          .includes("COMMERCIAL")
          ? "COMMERCIAL"
          : "DOMESTIC";
        setTransactionType("SALE");
        resetReturnForm(defaultCategory);

        await fetchAvailableBatches();
        setBatchModalVisible(true);
      };

      const activeAgencyId = await resolveDriverAgencyId();

      // Prevent duplicate offline/queued deliveries for the same Booking Number
      if (await deliveryCache.isBookingDeliveredOffline(activeAgencyId, searchValue)) {
        Alert.alert("Booking Already Delivered", "This Booking Is Already Delivered");
        return;
      }

      // 1. If completely offline, search offline cache and assigned deliveries
      if (!isOnline) {
        const cachedCustomer = activeAgencyId
          ? await deliveryCache.findCachedCustomer(searchValue, activeAgencyId)
          : null;
        if (cachedCustomer) {
          if (cachedCustomer.bookingStatus === "DELIVERED") {
            Alert.alert("Booking Already Delivered", "This Booking Is Already Delivered");
            return;
          }
          await setupCustomerFound(cachedCustomer);
          showToast("Customer found from offline records", "info");
          return;
        }

        const match = dashboard?.deliveries?.find(
          (d) =>
            d.bookingNumber?.toLowerCase() === searchValue.toLowerCase() ||
            d.consumerNumber?.includes(searchValue) ||
            d.customerName?.toLowerCase().includes(searchValue.toLowerCase()),
        );

        if (match) {
          if (match.bookingNumber && match.status === "Delivered") {
            Alert.alert("Booking Already Delivered", "This Booking Is Already Delivered");
            return;
          }
          await setupCustomerFound({
            id: match.customerId || null,
            name: match.customerName,
            phone: searchValue,
            address: match.address,
            consumerNumber: match.consumerNumber || undefined,
            bookingNumber: match.bookingNumber || undefined,
            customerType: match.customerType,
            canReturnCylinder: match.canReturnCylinder,
            productType: match.cylinderType || "Domestic",
            quantity: match.quantity || 1,
            agencyId: activeAgencyId || undefined,
          });
          showToast("Customer matched from assigned deliveries", "info");
          return;
        }

        Alert.alert(
          "Offline Search",
          "No local record found for this Booking / Consumer number. Search requires network when record is not cached.",
        );
        return;
      }

      // 2. Online lookup (IOC Pending Booking by Booking/Order No + Customer Directory fallback)
      const response = await api.get(
        `/drivers/bookings/lookup?code=${encodeURIComponent(searchValue)}&source=${encodeURIComponent(source)}`,
        { timeout: 7000 },
      );

      if (response.data?.success && response.data?.data) {
        const customer = response.data.data;
        const bookingInfo = customer.booking || null;

        await setupCustomerFound({
          id: customer.id ? Number(customer.id) : null,
          name: customer.name || bookingInfo?.customerName || "",
          phone: customer.phone || bookingInfo?.customerMobile || "",
          address: customer.address || "",
          consumerNumber: customer.consumerNumber || bookingInfo?.consumerNumber || undefined,
          consumerId: customer.consumerId || bookingInfo?.consumerId || undefined,
          bookingNumber: customer.bookingNumber || bookingInfo?.bookingNumber || undefined,
          bookingStatus: customer.bookingStatus || bookingInfo?.status || undefined,
          bookDate: bookingInfo?.bookDate || undefined,
          cashmemoNumber: bookingInfo?.cashmemoNumber || undefined,
          equipment: bookingInfo?.equipment || undefined,
          totalAmount: bookingInfo?.totalAmount ?? null,
          pendingBookingsCount:
            typeof customer.pendingBookingsCount === "number"
              ? customer.pendingBookingsCount
              : undefined,
          customerType: customer.customerType || "NEW",
          canReturnCylinder: customer.canReturnCylinder !== false,
          productType: customer.productType || bookingInfo?.productType || customer.type || "Domestic",
          quantity: Number(customer.quantity || bookingInfo?.quantity || 1),
          agencyId: activeAgencyId || undefined,
        });

        if (customer.bookingNumber || bookingInfo?.bookingNumber) {
          showToast("Customer details retrieved successfully", "success");
        }
      } else {
        Alert.alert("Booking Not Found", response.data?.message || "Booking Not Found");
      }
    } catch (err: any) {
      console.warn("handleFindCustomer error:", err?.response?.data || err.message);

      const errCode = err?.response?.data?.code;
      const errMsg = err?.response?.data?.message;

      if (err?.response?.status === 409 || errCode === "BOOKING_ALREADY_DELIVERED") {
        const activeAgencyId = await resolveDriverAgencyId();
        const deliveredBookingNo = err?.response?.data?.data?.bookingNumber;
        if (activeAgencyId && deliveredBookingNo) {
          await deliveryCache.markBookingDeliveredOffline(activeAgencyId, deliveredBookingNo);
        }
        Alert.alert("Already Delivered", errMsg || "This Booking Is Already Delivered");
        return;
      }

      if (err?.response?.status === 404) {
        const alertTitle =
          errCode === "NO_BOOKING_EXCEL_UPLOADED" || errCode === "EXCEL_NOT_UPLOADED_TODAY"
            ? "Booking Excel Update Needed"
            : "Booking Not Found";
        Alert.alert(alertTitle, errMsg || "Booking Not Found");
        return;
      }

      if (err?.response?.status === 403) {
        Alert.alert(
          "Access Denied",
          errMsg || "Driver agency could not be determined. Please log in again.",
        );
        return;
      }

      // Only check offline cache if this was a network connectivity failure
      const activeAgencyId = await resolveDriverAgencyId();
      const cachedCustomer = activeAgencyId
        ? await deliveryCache.findCachedCustomer(searchValue, activeAgencyId)
        : null;

      if (cachedCustomer) {
        if (cachedCustomer.bookingStatus === "DELIVERED") {
          Alert.alert("Already Delivered", "This Booking Is Already Delivered");
          return;
        }
        const cachedIsNew =
          cachedCustomer.customerType === "NEW" ||
          cachedCustomer.canReturnCylinder === false;
        setFoundCustomer({
          id: cachedCustomer.id,
          name: cachedCustomer.name,
          phone: cachedCustomer.phone,
          address: cachedCustomer.address || "",
          consumerNumber: cachedCustomer.consumerNumber,
          consumerId: cachedCustomer.consumerId,
          bookingNumber: cachedCustomer.bookingNumber,
          bookingStatus: cachedCustomer.bookingStatus,
          bookDate: cachedCustomer.bookDate,
          cashmemoNumber: cachedCustomer.cashmemoNumber,
          equipment: cachedCustomer.equipment,
          totalAmount: cachedCustomer.totalAmount,
          customerType: cachedIsNew ? "NEW" : "EXISTING",
          canReturnCylinder: !cachedIsNew,
          productType: cachedCustomer.productType || "Domestic",
          quantity: Number(cachedCustomer.quantity || 1),
        });
        handleCloseFinder();
        resetCreateSaleForm(cachedIsNew);
        setTransactionType("SALE");
        await fetchAvailableBatches();
        setBatchModalVisible(true);
        showToast("Loaded customer from offline cache", "info");
      } else {
        Alert.alert("Error", errMsg || "Could not reach server and no offline record was found");
      }
    } finally {
      setFindingCustomer(false);
    }
  };

  const handleBarcodeScanned = ({ data }: { data: string }) => {
    if (scanned || findingCustomer) return;

    const extracted = extractBookingCode(data) || String(data || "").trim();
    if (!extracted) return;

    setScanned(true);
    setConsumerNumber(extracted);
    handleFindCustomer(extracted, "QR");
  };

  const handleAcceptComplaint = async (complaint: any) => {
    try {
      setAcceptingComplaintId(complaint.id);
      await api.put(`/drivers/complaints/${complaint.id}/accept`);
      await fetchDriverComplaints();
      Alert.alert("Accepted", "Complaint accepted. You can now supply a ₹0 replacement cylinder.");
    } catch (err: any) {
      Alert.alert("Error", err?.response?.data?.message || "Failed to accept complaint.");
    } finally {
      setAcceptingComplaintId(null);
    }
  };

  const handleOpenRejectComplaint = (complaint: any) => {
    setRejectComplaintTarget(complaint);
    setRejectReason("");
  };

  const handleConfirmRejectComplaint = async () => {
    if (!rejectComplaintTarget) return;
    try {
      setRejectingComplaintId(rejectComplaintTarget.id);
      await api.put(`/drivers/complaints/${rejectComplaintTarget.id}/reject`, {
        reason: rejectReason.trim() || undefined,
      });
      setRejectComplaintTarget(null);
      setRejectReason("");
      await fetchDriverComplaints();
      Alert.alert("Rejected", "Complaint rejected and sent back to support.");
    } catch (err: any) {
      Alert.alert("Error", err?.response?.data?.message || "Failed to reject complaint.");
    } finally {
      setRejectingComplaintId(null);
    }
  };

  const handleStartComplaintSupply = async (complaint: any) => {
    setActiveComplaint(complaint);
    setFoundCustomer({
      id: complaint.customerId || 0,
      name: complaint.customerName || "Customer",
      phone: complaint.phone || "",
      address: complaint.address || "",
      consumerNumber: complaint.consumerNumber || "",
      customerType: complaint.customerType || "EXISTING",
      canReturnCylinder: true,
    } as any);
    resetCreateSaleForm(false);
    setTransactionType("SALE");
    setSaleAmount("0");
    await fetchAvailableBatches();
    setBatchModalVisible(true);
  };

  const handleBatchSelect = (batch: BatchItem) => {
    const isNewCustomer =
      foundCustomer?.canReturnCylinder === false ||
      foundCustomer?.customerType === "NEW";
    const isLeakageSupply =
      Boolean(activeComplaint) &&
      String(activeComplaint.issueType || "").trim().toUpperCase() === "LEAKAGE";
    setSelectedBatch(batch);
    setSaleQty(1);
    setSaleAmount(activeComplaint ? "0" : String(batch.productPrice || 0));
    setTransportCash(false);
    setTransportationCharge("");
    setEmptyCylinderQty(isNewCustomer || isLeakageSupply ? 0 : 1);
    setPendingCreateSaleOpen(true);
    setBatchModalVisible(false);
  };

  const fetchReturnProducts = useCallback(async (category: ReturnCategory) => {
    try {
      setReturnProductsLoading(true);

      const response = await api.get(
        `/drivers/products/search?type=${category}`,
      );

      if (response.data?.success) {
        setReturnProducts(response.data.data || []);
      } else {
        setReturnProducts([]);
      }
    } catch (err: any) {
      console.error(
        "fetchReturnProducts error:",
        err?.response?.data || err.message,
      );
      setReturnProducts([]);
    } finally {
      setReturnProductsLoading(false);
    }
  }, []);

  // Load the returnable products for the chosen category whenever the Return
  // tab is active in the open modal.
  useEffect(() => {
    if (!batchModalVisible || transactionType !== "RETURN") return;
    fetchReturnProducts(returnCategory);
  }, [batchModalVisible, transactionType, returnCategory, fetchReturnProducts]);

  const handleSelectReturnProduct = (product: ReturnProduct) => {
    setSelectedReturnProduct(product);
  };

  const handleSubmitReturn = async () => {
    if (!foundCustomer) return;

    if (
      foundCustomer.canReturnCylinder === false ||
      foundCustomer.customerType === "NEW"
    ) {
      Alert.alert(
        "Return Not Allowed",
        "New customers who have not purchased a cylinder before cannot return empty cylinders.",
      );
      return;
    }

    if (!selectedReturnProduct) {
      Alert.alert("Required", "Please select a cylinder type");
      return;
    }

    if (returnQty <= 0) {
      Alert.alert("Required", "Quantity must be at least 1");
      return;
    }

    if (returnOtp.length !== 6) {
      Alert.alert("Required", "Please enter 6 digit OTP");
      return;
    }

    if (returnCategory === "COMMERCIAL") {
      const amountValue = Number(returnAmount || 0);
      if (Number.isNaN(amountValue) || amountValue < 0) {
        Alert.alert("Required", "Please enter a valid amount");
        return;
      }
    }

    try {
      setReturnSubmitting(true);

      const activeDriverId = await resolveDriverId();
      const activeAgencyId = await resolveDriverAgencyId();
      if (!activeDriverId) {
        Alert.alert("Error", "Driver session not found");
        return;
      }

      const returnPayload = {
        driver_id: activeDriverId,
        customer_id:
          foundCustomer.id && Number(foundCustomer.id) > 0
            ? Number(foundCustomer.id)
            : undefined,
        customer_name: foundCustomer.name,
        phone: foundCustomer.phone,
        address: foundCustomer.address,

        category: returnCategory,
        product_id: selectedReturnProduct.id,
        quantity: returnQty,

        return_reason: returnCategory === "DOMESTIC" ? returnReason : null,
        payment_method:
          returnCategory === "COMMERCIAL" ? returnPaymentMethod : null,
        amount: returnCategory === "COMMERCIAL" ? Number(returnAmount || 0) : 0,

        otp: returnOtp,
      };

      const isLowNetwork = !isOnline || isSlowNetwork;

      const saveReturnOffline = async (reason?: string) => {
        await offlineQueue.enqueue({
          type: "CREATE_RETURN",
          endpoint: "/drivers/returns",
          method: "POST",
          payload: returnPayload,
          metadata: {
            title: `Customer Return: ${foundCustomer.name}`,
            subtitle: `${returnCategory} • Qty: ${returnQty}`,
            customerName: foundCustomer.name,
            quantity: returnQty,
            createdAt: new Date().toISOString(),
            driverId: activeDriverId,
          },
        });

        setBatchModalVisible(false);
        setPendingCreateSaleOpen(false);
        setFoundCustomer(null);
        resetReturnForm();
        setTransactionType("SALE");
        showToast(
          reason || "Return saved offline! Will sync automatically when connection recovers.",
          "info",
        );
        if (isOnline) {
          syncNow();
        }
      };

      if (isLowNetwork) {
        await saveReturnOffline();
        return;
      }

      await api.post("/drivers/returns", returnPayload, { timeout: 10000 });

      setBatchModalVisible(false);
      setPendingCreateSaleOpen(false);
      setFoundCustomer(null);
      resetReturnForm();
      setTransactionType("SALE");
      await fetchDeliveries(true);

      Alert.alert("Success", "Return recorded successfully");
    } catch (err: any) {
      console.warn("handleSubmitReturn error:", err?.response?.data || err.message);

      const isNetworkIssue =
        !isRequestCancellation(err) &&
        (!err.response ||
        err.code === "ECONNABORTED" ||
        err.message?.includes("timeout") ||
        err.message?.includes("Network Error"));

      if (isNetworkIssue) {
        const activeDriverId = await resolveDriverId();
        if (activeDriverId) {
          await offlineQueue.enqueue({
            type: "CREATE_RETURN",
            endpoint: "/drivers/returns",
            method: "POST",
            payload: {
              driver_id: activeDriverId,
              customer_id:
                foundCustomer.id && Number(foundCustomer.id) > 0
                  ? Number(foundCustomer.id)
                  : undefined,
              customer_name: foundCustomer.name,
              phone: foundCustomer.phone,
              address: foundCustomer.address,
              category: returnCategory,
              product_id: selectedReturnProduct.id,
              quantity: returnQty,
              return_reason: returnCategory === "DOMESTIC" ? returnReason : null,
              payment_method: returnCategory === "COMMERCIAL" ? returnPaymentMethod : null,
              amount: returnCategory === "COMMERCIAL" ? Number(returnAmount || 0) : 0,
              otp: returnOtp,
            },
            metadata: {
              title: `Customer Return: ${foundCustomer.name}`,
              subtitle: `${returnCategory} • Qty: ${returnQty}`,
              customerName: foundCustomer.name,
              quantity: returnQty,
              createdAt: new Date().toISOString(),
              driverId: activeDriverId,
            },
          });
          setBatchModalVisible(false);
          setPendingCreateSaleOpen(false);
          setFoundCustomer(null);
          resetReturnForm();
          setTransactionType("SALE");
          showToast("Poor network — return saved locally and will sync in background.", "info");
        }
      } else {
        Alert.alert(
          "Error",
          err?.response?.data?.message || "Failed to record return",
        );
      }
    } finally {
      setReturnSubmitting(false);
    }
  };

  useEffect(() => {
    if (!pendingCreateSaleOpen || batchModalVisible) return;

    const task = InteractionManager.runAfterInteractions(() => {
      setCreateSaleVisible(true);
      setPendingCreateSaleOpen(false);
    });

    return () => task.cancel();
  }, [pendingCreateSaleOpen, batchModalVisible]);

  useEffect(() => {
    if (!selectedBatch) return;

    if (activeComplaint) {
      setSaleAmount("0");
      return;
    }
    const isNewCust =
      foundCustomer?.canReturnCylinder === false ||
      foundCustomer?.customerType === "NEW";
    const unitPrice = Number(selectedBatch.productPrice || 0);
    const orderedQty =
      selectedBatch.productType === "COMMERCIAL" || isNewCust ? saleQty : 1;
    setSaleAmount(String(unitPrice * orderedQty));
  }, [selectedBatch, saleQty, salePaymentMethod, foundCustomer, activeComplaint]);

  const handleCreateSaleFromCustomer = async (skipOtp = false) => {
    if (!foundCustomer) return;

    if (!selectedBatch) {
      Alert.alert("Required", "Please select batch");
      return;
    }

    if (skipOtp !== true && otp.length !== 6) {
      Alert.alert("Required", "Please enter 6 digit OTP");
      return;
    }

    // Keep the same id for the direct request and its offline retry if the
    // server commits the sale but the response times out.
    const clientTxId = `ctx_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    try {
      setCreateSaleLoading(true);

      const activeDriverId = await resolveDriverId();
      const activeAgencyId = await resolveDriverAgencyId();
      if (!activeDriverId) {
        Alert.alert("Error", "Driver session not found");
        setCreateSaleLoading(false);
        return;
      }

      const isNewCustomer =
        foundCustomer.canReturnCylinder === false ||
        foundCustomer.customerType === "NEW";
      const isComplaintSupply = Boolean(activeComplaint);
      const isLeakageComplaintSupply =
        isComplaintSupply &&
        String(activeComplaint.issueType || "").trim().toUpperCase() === "LEAKAGE";
      const orderedQty =
        selectedBatch.productType === "COMMERCIAL" || isNewCustomer ? saleQty : 1;
      const isDomestic = selectedBatch.productType !== "COMMERCIAL";
      const effectiveEmptyQty =
        isNewCustomer || isLeakageComplaintSupply ? 0 : Number(emptyCylinderQty || 0);

      // Empty cylinders must match the delivered quantity only for existing DOMESTIC customers.
      // For NEW customers (first purchase) and LEAKAGE complaint replacements, no empty cylinder is returned;
      // for COMMERCIAL it can differ.
      if (!isNewCustomer && !isLeakageComplaintSupply && isDomestic && effectiveEmptyQty !== orderedQty) {
        Alert.alert(
          "Empty Cylinders Mismatch",
          `You are delivering ${orderedQty} cylinder${orderedQty !== 1 ? "s" : ""} but collecting ${effectiveEmptyQty} empty cylinder${effectiveEmptyQty !== 1 ? "s" : ""}. Please collect exactly ${orderedQty} empty cylinder${orderedQty !== 1 ? "s" : ""}.`,
        );
        setCreateSaleLoading(false);
        return;
      }

      if (selectedBatch.pending < orderedQty) {
        Alert.alert("Error", "Selected batch does not have enough cylinders");
        setCreateSaleLoading(false);
        return;
      }

      const emptyCylinderStatus =
        effectiveEmptyQty > 0 ? "DELIVERED" : "PENDING";

      const unitPrice = Number(selectedBatch.productPrice || 0);
      const baseAmount = isComplaintSupply
        ? 0
        : unitPrice > 0
          ? unitPrice * orderedQty
          : Number(saleAmount || 0);
      const transportationChargeAmount = isComplaintSupply ? 0 : Number(transportationCharge) || 0;
      const transportationTaxRate = selectedBatch.productType === "COMMERCIAL" ? 0.18 : 0.05;
      const transportationChargeTax = Math.round(transportationChargeAmount * transportationTaxRate * 100) / 100;
      const totalAmount = baseAmount + transportationChargeAmount + transportationChargeTax;
      const salePayload = {
        client_tx_id: clientTxId,
        driver_id: activeDriverId,
        customer_id: foundCustomer.id && Number(foundCustomer.id) > 0 ? Number(foundCustomer.id) : undefined,
        customer_name: foundCustomer.name,
        phone: foundCustomer.phone,
        address: foundCustomer.address,
        booking_number: foundCustomer.bookingNumber || undefined,
        consumer_number: foundCustomer.consumerNumber || undefined,
        consumer_id: foundCustomer.consumerId || undefined,
        ...(isComplaintSupply
          ? { complaint_id: activeComplaint.id, is_complaint_replacement: true }
          : {}),

        cylinder_type: selectedBatch.productType,
        product_id: selectedBatch.productId,
        quantity: orderedQty,

        payment_method: salePaymentMethod,
        amount: baseAmount,
        transportation_charge: transportationChargeAmount,
        transportation_cash: transportCash && salePaymentMethod === "ONLINE" && transportationChargeAmount > 0,

        empty_cylinder_collected: effectiveEmptyQty > 0,
        delivered_qty: orderedQty,
        empty_cylinder_qty: effectiveEmptyQty,
        empty_cylinder_status: emptyCylinderStatus,
        defective_qty: isLeakageComplaintSupply ? orderedQty : 0,

        allocation_sale_id: selectedBatch.allocationSaleId,
        allocation_sales_item_id: selectedBatch.allocationSalesItemId,
        batch_no: selectedBatch.batchNo,

        otp: isLeakageComplaintSupply ? "" : otp,
      };

      const isLowNetwork = !isOnline || isSlowNetwork;

      const saveSaleOfflineAndProceed = async (reason?: string) => {
        const tempSaleId = -Date.now();
        await offlineQueue.enqueue({
          type: "CREATE_SALE",
          endpoint: "/drivers/sales",
          method: "POST",
          payload: salePayload,
          metadata: {
            title: `Spot Sale: ${foundCustomer.name}`,
            subtitle: `${selectedBatch.productType} • ${salePaymentMethod} ₹${totalAmount}`,
            customerName: foundCustomer.name,
            saleId: tempSaleId,
            amount: totalAmount,
            transportationCharge: transportationChargeAmount,
            quantity: orderedQty,
            emptyCylinderQty: effectiveEmptyQty,
            createdAt: new Date().toISOString(),
            driverId: activeDriverId,
          },
        });

        // Optimistically update local cached batch
        await deliveryCache.decrementBatchPending(
          activeDriverId,
          selectedBatch.allocationSalesItemId,
          orderedQty,
        );

        // Cache customer record as EXISTING after first purchase
        await deliveryCache.cacheCustomer(
          {
            ...foundCustomer,
            bookingStatus: foundCustomer.bookingNumber ? "DELIVERED" : foundCustomer.bookingStatus,
            customerType: "EXISTING",
            canReturnCylinder: true,
          },
          activeAgencyId || undefined,
        );

        if (foundCustomer.bookingNumber) {
          await deliveryCache.markBookingDeliveredOffline(
            activeAgencyId,
            foundCustomer.bookingNumber,
          );
        }

        // Optimistically update dashboard
        setDashboard((prev) => {
          if (!prev) return prev;
          const pendingAction = {
            id: `temp_${Date.now()}`,
            type: "CREATE_SALE" as const,
            endpoint: "/drivers/sales",
            method: "POST" as const,
            payload: salePayload,
            metadata: {
              title: `Spot Sale: ${foundCustomer.name}`,
              subtitle: `${selectedBatch.productType} • ${salePaymentMethod} ₹${totalAmount}`,
              customerName: foundCustomer.name,
              saleId: tempSaleId,
              amount: totalAmount,
              transportationCharge: transportationChargeAmount,
              quantity: orderedQty,
              emptyCylinderQty: effectiveEmptyQty,
              createdAt: new Date().toISOString(),
              driverId: activeDriverId,
            },
            status: "PENDING" as const,
            retryCount: 0,
            maxRetries: 5,
            createdAt: new Date().toISOString(),
          };
          return deliveryCache.mergePendingActions(prev, [pendingAction]);
        });

        setCreateSaleVisible(false);
        setActiveComplaint(null);
        setFoundCustomer(null);
        resetCreateSaleForm();
        showToast(
          reason || "Spot sale saved offline! Will sync automatically when connection recovers.",
          "info",
        );
        if (isOnline) {
          syncNow();
        }
      };

      if (isLowNetwork) {
        await saveSaleOfflineAndProceed();
        return;
      }

      const saleRes = await api.post("/drivers/sales", salePayload);

      // Optimistically decrement local cached batch so immediate next sale has fresh count
      await deliveryCache.decrementBatchPending(
        activeDriverId,
        selectedBatch.allocationSalesItemId,
        orderedQty,
      );

      // Cache customer as EXISTING on success
      await deliveryCache.cacheCustomer(
        {
          ...foundCustomer,
          bookingStatus: foundCustomer.bookingNumber ? "DELIVERED" : foundCustomer.bookingStatus,
          customerType: "EXISTING",
          canReturnCylinder: true,
        },
        activeAgencyId || undefined,
      );

      if (foundCustomer.bookingNumber) {
        await deliveryCache.markBookingDeliveredOffline(
          activeAgencyId,
          foundCustomer.bookingNumber,
        );
        const serverPending = saleRes?.data?.data?.booking?.pendingBookingsCount;
        setDashboard((prev) => {
          if (!prev) return prev;
          const prevPending = Number(prev.stats?.pendingIocBookings || 0);
          const nextPending =
            typeof serverPending === "number"
              ? serverPending
              : Math.max(0, prevPending - 1);
          return {
            ...prev,
            stats: {
              ...prev.stats,
              pendingIocBookings: nextPending,
              deliveredIocBookings: (prev.stats?.deliveredIocBookings || 0) + 1,
            },
          };
        });
      }

      const wasLeakageSupply = isLeakageComplaintSupply;
      setCreateSaleVisible(false);
      if (activeComplaint) {
        setActiveComplaint(null);
        void fetchDriverComplaints();
      }
      setFoundCustomer(null);
      resetCreateSaleForm();
      setCreateSaleLoading(false);
      Alert.alert(
        "Success",
        wasLeakageSupply
          ? "Leakage replacement verified and sent to godown for defective approval"
          : "Sale created successfully",
      );
      fetchDeliveries(true).catch((e) => console.warn("Background fetchDeliveries error:", e));
    } catch (err: any) {
      console.warn(
        "handleCreateSaleFromCustomer error:",
        err?.response?.data || err.message,
      );

      const isNetworkIssue =
        !isRequestCancellation(err) &&
        (!err.response ||
        err.code === "ECONNABORTED" ||
        err.message?.includes("timeout") ||
        err.message?.includes("Network Error"));

      if (isNetworkIssue) {
        const activeDriverId = await resolveDriverId();
        if (activeDriverId && foundCustomer && selectedBatch) {
          const isNewCustomerFallback =
            foundCustomer.canReturnCylinder === false ||
            foundCustomer.customerType === "NEW";
          const isComplaintFallback = Boolean(activeComplaint);
          const isLeakageFallback =
            isComplaintFallback &&
            String(activeComplaint.issueType || "").trim().toUpperCase() === "LEAKAGE";
          const orderedQty =
            selectedBatch.productType === "COMMERCIAL" || isNewCustomerFallback
              ? saleQty
              : 1;
          const fallbackEmptyQty =
            isNewCustomerFallback || isLeakageFallback
              ? 0
              : Number(emptyCylinderQty || 0);
          const unitPrice = Number(selectedBatch.productPrice || 0);
          const baseAmount = activeComplaint
            ? 0
            : unitPrice > 0
              ? unitPrice * orderedQty
              : Number(saleAmount || 0);
          const transportationChargeAmount = activeComplaint ? 0 : Number(transportationCharge) || 0;
          const transportationTaxRate = selectedBatch.productType === "COMMERCIAL" ? 0.18 : 0.05;
          const transportationChargeTax = Math.round(transportationChargeAmount * transportationTaxRate * 100) / 100;
          const totalAmount = baseAmount + transportationChargeAmount + transportationChargeTax;
          const tempSaleId = -Date.now();

          await offlineQueue.enqueue({
            type: "CREATE_SALE",
            endpoint: "/drivers/sales",
            method: "POST",
            payload: {
              // Reuse the same request ID from the original attempt. A timeout
              // only means the response was not received; the server may have
              // committed this sale already.
              client_tx_id: clientTxId,
              driver_id: activeDriverId,
              customer_id: foundCustomer.id && Number(foundCustomer.id) > 0 ? Number(foundCustomer.id) : undefined,
              customer_name: foundCustomer.name,
              phone: foundCustomer.phone,
              address: foundCustomer.address,
              booking_number: foundCustomer.bookingNumber || undefined,
              consumer_number: foundCustomer.consumerNumber || undefined,
              consumer_id: foundCustomer.consumerId || undefined,
              ...(isComplaintFallback
                ? { complaint_id: activeComplaint.id, is_complaint_replacement: true }
                : {}),
              cylinder_type: selectedBatch.productType,
              product_id: selectedBatch.productId,
              quantity: orderedQty,
              payment_method: salePaymentMethod,
              amount: baseAmount,
              transportation_charge: transportationChargeAmount,
              transportation_cash: transportCash && salePaymentMethod === "ONLINE" && transportationChargeAmount > 0,
              empty_cylinder_collected: fallbackEmptyQty > 0,
              delivered_qty: orderedQty,
              empty_cylinder_qty: fallbackEmptyQty,
              empty_cylinder_status: fallbackEmptyQty > 0 ? "DELIVERED" : "PENDING",
              defective_qty: isLeakageFallback ? orderedQty : 0,
              allocation_sale_id: selectedBatch.allocationSaleId,
              allocation_sales_item_id: selectedBatch.allocationSalesItemId,
              batch_no: selectedBatch.batchNo,
              otp: isLeakageFallback ? "" : otp,
            },
            metadata: {
              title: `Spot Sale: ${foundCustomer.name}`,
              subtitle: `${selectedBatch.productType} • ${salePaymentMethod} ₹${totalAmount}`,
              customerName: foundCustomer.name,
              saleId: tempSaleId,
              amount: totalAmount,
              transportationCharge: transportationChargeAmount,
              quantity: orderedQty,
              emptyCylinderQty: fallbackEmptyQty,
              createdAt: new Date().toISOString(),
              driverId: activeDriverId,
            },
          });

          const fallbackAgencyId = await resolveDriverAgencyId();
          await deliveryCache.markBookingDeliveredOffline(
            fallbackAgencyId,
            foundCustomer.bookingNumber,
          );
          setCreateSaleVisible(false);
          setActiveComplaint(null);
          setFoundCustomer(null);
          resetCreateSaleForm();
          showToast("Poor network — sale saved locally and will sync in background.", "info");
        }
      } else if (
        err?.response?.status === 409 ||
        err?.response?.data?.code === "BOOKING_ALREADY_DELIVERED"
      ) {
        const activeAgencyId = await resolveDriverAgencyId();
        if (foundCustomer?.bookingNumber) {
          await deliveryCache.markBookingDeliveredOffline(
            activeAgencyId,
            foundCustomer.bookingNumber,
          );
        }
        Alert.alert(
          "Already Delivered",
          err?.response?.data?.message || "This Booking Is Already Delivered",
        );
      } else {
        Alert.alert(
          "Error",
          err?.response?.data?.message || "Failed to create sale",
        );
      }
    } finally {
      setCreateSaleLoading(false);
    }
  };

  const metrics = useMemo(() => {
    const emptiesRemaining = Number(dashboard?.stats?.empties ?? 0);
    const emptiesOriginal = Number(
      dashboard?.stats?.emptiesOriginal ?? emptiesRemaining,
    );

    const inHandRemaining = Number(dashboard?.stats?.inHand ?? 0);
    const inHandOriginal = Number(
      dashboard?.stats?.inHandOriginal ?? inHandRemaining,
    );

    return {
      allocated: Number(dashboard?.stats?.allocated ?? 0),
      // Left over from previous days and rolled into today's allocated total.
      carriedForward: Number(dashboard?.stats?.carriedForward ?? 0),
      delivered: Number(dashboard?.stats?.delivered ?? 0),
      pendingCollection: Number(dashboard?.stats?.pendingCollection ?? 0),
      emptiesRemaining,
      emptiesOriginal,
      inHandRemaining,
      inHandOriginal,
      systemStock: Number(dashboard?.stats?.systemStock ?? 0),
      pendingIocBookings: Number(dashboard?.stats?.pendingIocBookings ?? 0),
      totalIocBookings: Number(dashboard?.stats?.totalIocBookings ?? 0),
    };
  }, [dashboard]);

  const filteredDeliveries = useMemo(() => {
    const deliveries = dashboard?.deliveries || [];

    if (activeTab === "COMMERCIAL") {
      return deliveries.filter((item) => item.cylinderType === "COMMERCIAL");
    }

    return deliveries;
  }, [dashboard, activeTab]);

  return (
    <View style={styles.screenRoot}>
      <ScreenContainer
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        <AppHeader />

        <View style={styles.content}>
          {loading ? (
            <DashboardLoadingState />
          ) : error ? (
            <View style={styles.centerBox}>
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity
                style={styles.retryButton}
                onPress={() => fetchDeliveries()}
              >
                <Text style={styles.retryButtonText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {/* Allocated Cylinders */}
              <TouchableOpacity
                activeOpacity={0.85}
                style={styles.allocatedCard}
                onPress={() => router.push("/allocated-cylinders")}
              >
                <View style={styles.allocatedTopRow}>
                  <View
                    style={[
                      styles.allocatedIconWrap,
                      { backgroundColor: "transparent" },
                    ]}
                  >
                    <Image
                      source={require("../../assets/images/Cylinder.png")}
                      style={{ width: 42, height: 48, resizeMode: "contain" }}
                    />
                  </View>

                  <View style={styles.allocatedTitleWrap}>
                    <Text style={styles.allocatedTitle}>Allocated</Text>
                    <Text style={[styles.allocatedTitle, { marginTop: -4 }]}>
                      Cylinders
                    </Text>
                  </View>

                  <View style={styles.allocatedValueWrap}>
                    <Text style={styles.allocatedValue}>
                      {metrics.allocated}
                    </Text>
                    {/* <View style={styles.allocatedValueUnderline} /> */}
                  </View>
                </View>

                <View style={styles.allocatedBottomRow}>
                  <Text style={styles.allocatedMeta}>
                    {metrics.carriedForward > 0
                      ? `Includes ${metrics.carriedForward} carried forward`
                      : "Cylinders allocated to you"}
                  </Text>
                  <View style={styles.viewDetailsBtn}>
                    <Text style={styles.viewDetailsText}>View Details</Text>
                  </View>
                </View>
              </TouchableOpacity>

              {/* Today's Delivery Details */}
              <View style={styles.sectionHeaderRow}>
                <Ionicons name="car-outline" size={20} color={DS.textPrimary} />
                <Text style={styles.sectionHeaderTitle}>
                  Today&apos;s Delivery Details
                </Text>
              </View>

              <View style={styles.detailsContainer}>
                <TouchableOpacity
                  activeOpacity={0.7}
                  style={styles.detailRow}
                  onPress={() => router.push("/delivered-cylinders")}
                >
                  <View style={styles.detailIconTransparent}>
                    <MaterialCommunityIcons
                      name="meter-gas-outline"
                      size={20}
                      color="black"
                    />
                  </View>
                  <Text style={styles.detailLabel}>Delivered Cylinders</Text>
                  <Text
                    style={[
                      styles.detailValue,
                      { color: PALETTE.green600, fontWeight: "bold" },
                    ]}
                  >
                    {String(metrics.delivered).padStart(2, "0")}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.7}
                  style={styles.detailRow}
                  onPress={() => router.push("/empty-cylinders")}
                >
                  <View style={styles.detailIconTransparent}>
                    <Ionicons
                      name="arrow-undo-outline"
                      size={20}
                      color={DS.textPrimary}
                    />
                  </View>
                  <Text style={styles.detailLabel}>Empty Return Cylinders</Text>
                  <Text
                    style={[
                      styles.detailValue,
                      { color: DS.red, fontWeight: "bold" },
                    ]}
                  >
                    {String(metrics.emptiesRemaining).padStart(2, "0")}
                  </Text>
                </TouchableOpacity>

                <View style={styles.detailRow}>
                  <View style={styles.detailIconTransparent}>
                    <Ionicons
                      name="warning-outline"
                      size={20}
                      color={DS.textPrimary}
                    />
                  </View>
                  <Text style={styles.detailLabel}>System Stock</Text>
                  <Text
                    style={[
                      styles.detailValue,
                      { color: DS.textPrimary, fontWeight: "bold" },
                    ]}
                  >
                    {String(metrics.systemStock).padStart(2, "0")}
                  </Text>
                </View>

                {metrics.totalIocBookings > 0 && (
                  <View style={styles.detailRow}>
                    <View style={styles.detailIconTransparent}>
                      <Ionicons
                        name="qr-code-outline"
                        size={20}
                        color={DS.primary}
                      />
                    </View>
                    <Text style={styles.detailLabel}>Pending IOC Bookings</Text>
                    <Text
                      style={[
                        styles.detailValue,
                        { color: DS.primary, fontWeight: "bold" },
                      ]}
                    >
                      {String(metrics.pendingIocBookings).padStart(2, "0")}
                    </Text>
                  </View>
                )}

                <TouchableOpacity
                  activeOpacity={0.7}
                  style={styles.detailRow}
                  onPress={() => router.push("/collection")}
                >
                  <View style={styles.detailIconTransparent}>
                    <MaterialCommunityIcons
                      name="currency-inr"
                      size={20}
                      color={DS.textPrimary}
                    />
                  </View>
                  <Text style={styles.detailLabel}>Total Collection</Text>
                  <Text
                    style={[
                      styles.detailValue,
                      { color: DS.textPrimary, fontWeight: "bold" },
                    ]}
                  >
                    ₹{metrics.pendingCollection.toLocaleString("en-IN")}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Cylinder in Hand + Scanner */}
              <View style={styles.inHandCard}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  style={styles.inHandTopRow}
                  onPress={() => router.push("/in-hand-cylinders")}
                >
                  <Text style={styles.inHandTitle}>Cylinder in Hand</Text>
                  <Text style={styles.inHandValue}>
                    {metrics.inHandRemaining}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.9}
                  style={styles.scanButton}
                  onPress={handleOpenFinder}
                >
                  <Ionicons name="scan-outline" size={24} color={DS.white} />
                  <Text style={styles.scanButtonText}>
                    Scan Customer QR code
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.segmentWrap}>
                <TouchableOpacity
                  style={[
                    styles.segmentTab,
                    activeTab === "TODAY" && styles.segmentTabActive,
                  ]}
                  onPress={() => setActiveTab("TODAY")}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      activeTab === "TODAY" && styles.segmentTextActive,
                    ]}
                  >
                    Today&apos;s Deliveries
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.segmentTab,
                    activeTab === "COMMERCIAL" && styles.segmentTabActive,
                  ]}
                  onPress={() => setActiveTab("COMMERCIAL")}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      activeTab === "COMMERCIAL" && styles.segmentTextActive,
                    ]}
                  >
                    Commercial
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.segmentTab,
                    activeTab === "COMPLAINTS" && styles.segmentTabActive,
                  ]}
                  onPress={() => {
                    setActiveTab("COMPLAINTS");
                    void fetchDriverComplaints();
                  }}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      activeTab === "COMPLAINTS" && styles.segmentTextActive,
                    ]}
                  >
                    Complaints{driverComplaints.filter((c) => c.status !== "RESOLVED").length > 0
                      ? ` (${driverComplaints.filter((c) => c.status !== "RESOLVED").length})`
                      : ""}
                  </Text>
                </TouchableOpacity>
              </View>

              {activeTab === "COMPLAINTS" ? (
                complaintsLoading ? (
                  <View style={styles.emptyBox}>
                    <ActivityIndicator color={DS.primary} />
                  </View>
                ) : driverComplaints.length ? (
                  driverComplaints.map((c) => (
                    <View
                      key={`complaint-${c.id}`}
                      style={{
                        backgroundColor: DS.white,
                        borderWidth: 1,
                        borderColor: DS.border,
                        borderRadius: 12,
                        padding: 14,
                        marginBottom: 10,
                      }}
                    >
                      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                        <Text style={{ fontWeight: "700", fontSize: 15, color: DS.textPrimary }}>
                          {c.customerName}
                        </Text>
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: "700",
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: 10,
                            backgroundColor:
                              c.status === "RESOLVED"
                                ? "#DCFCE7"
                                : c.status === "IN_PROGRESS"
                                  ? "#DBEAFE"
                                  : c.status === "REJECTED"
                                    ? "#FEE2E2"
                                    : "#FEF3C7",
                            color:
                              c.status === "RESOLVED"
                                ? "#166534"
                                : c.status === "IN_PROGRESS"
                                  ? "#1E40AF"
                                  : c.status === "REJECTED"
                                    ? "#991B1B"
                                    : "#92400E",
                          }}
                        >
                          {c.status}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 12, color: DS.textSecondary, marginTop: 4 }}>
                        Consumer #: {c.consumerNumber || "-"} · {c.phone || "-"}
                      </Text>
                      <Text style={{ fontSize: 13, fontWeight: "600", color: DS.red, marginTop: 4 }}>
                        {c.issueType}{c.priority ? ` · ${c.priority}` : ""}
                      </Text>
                      {c.description ? (
                        <Text style={{ fontSize: 12, color: DS.textSecondary, marginTop: 2 }}>
                          {c.description}
                        </Text>
                      ) : null}
                      {c.address ? (
                        <Text style={{ fontSize: 12, color: DS.textSecondary, marginTop: 2 }}>
                          📍 {c.address}
                        </Text>
                      ) : null}
                      {c.status === "OPEN" ? (
                        <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                          <TouchableOpacity
                            style={{
                              flex: 1,
                              backgroundColor: DS.primary,
                              paddingVertical: 10,
                              borderRadius: 8,
                              alignItems: "center",
                            }}
                            disabled={acceptingComplaintId === c.id || rejectingComplaintId === c.id}
                            onPress={() => handleAcceptComplaint(c)}
                          >
                            <Text style={{ color: DS.white, fontWeight: "700", fontSize: 13 }}>
                              {acceptingComplaintId === c.id ? "Accepting..." : "Accept Complaint"}
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={{
                              paddingHorizontal: 18,
                              backgroundColor: "#FEE2E2",
                              borderWidth: 1,
                              borderColor: "#FCA5A5",
                              paddingVertical: 10,
                              borderRadius: 8,
                              alignItems: "center",
                            }}
                            disabled={acceptingComplaintId === c.id || rejectingComplaintId === c.id}
                            onPress={() => handleOpenRejectComplaint(c)}
                          >
                            <Text style={{ color: "#991B1B", fontWeight: "700", fontSize: 13 }}>
                              Reject
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : c.status === "IN_PROGRESS" ? (
                        <TouchableOpacity
                          style={{
                            marginTop: 10,
                            backgroundColor: "#15803D",
                            paddingVertical: 10,
                            borderRadius: 8,
                            alignItems: "center",
                          }}
                          onPress={() => handleStartComplaintSupply(c)}
                        >
                          <Text style={{ color: DS.white, fontWeight: "700", fontSize: 13 }}>
                            Supply Replacement (₹0)
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  ))
                ) : (
                  <View style={styles.emptyBox}>
                    <Text style={styles.infoText}>No complaints assigned</Text>
                  </View>
                )
              ) : filteredDeliveries.length ? (
                filteredDeliveries.map((item) => (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => router.push(`/delivery/${item.saleId}`)}
                    key={item.saleId}
                  >
                    <DeliveryCard
                      name={item.customerName}
                      consumerNumber={item.consumerNumber}
                      customerType={item.customerType}
                      address={item.address}
                      type={item.product}
                      qty={item.quantity}
                      status={item.status}
                      showMarkDelivered={item.showMarkDelivered}
                      onMarkDelivered={() => handleOpenConfirm(item)}
                      isOfflinePending={Boolean((item as any).isOfflineQueued)}
                    />
                  </TouchableOpacity>
                ))
              ) : (
                <View style={styles.emptyBox}>
                  <Text style={styles.infoText}>
                    {activeTab === "COMMERCIAL"
                      ? "No commercial deliveries found"
                      : "No deliveries found"}
                  </Text>
                </View>
              )}
            </>
          )}
        </View>

        <ConfirmDeliveryModal
          visible={confirmVisible}
          onClose={() => {
            setConfirmVisible(false);
            setSelectedSale(null);
          }}
          onSubmit={handleConfirmDelivery}
          loading={confirmLoading}
          sale={
            selectedSale
              ? {
                  customerName: selectedSale.customerName,
                  customerType: selectedSale.customerType,
                  canReturnCylinder: selectedSale.canReturnCylinder,
                  address: selectedSale.address,
                  product: selectedSale.product,
                  quantity: selectedSale.quantity,
                  totalAmount: selectedSale.totalAmount,
                }
              : null
          }
        />
      </ScreenContainer>

      <FindCustomerModal
        visible={finderVisible}
        finderMode={finderMode}
        consumerNumber={consumerNumber}
        findingCustomer={findingCustomer}
        pendingBookingsCount={metrics.pendingIocBookings}
        permission={permission}
        scanned={scanned}
        onResetScan={() => setScanned(false)}
        onClose={handleCloseFinder}
        onModeChange={handleSwitchFinderMode}
        onConsumerNumberChange={setConsumerNumber}
        onFind={() => handleFindCustomer(undefined, "MANUAL")}
        onBarcodeScanned={handleBarcodeScanned}
        requestPermission={requestPermission}
      />

      <BatchSelectionModal
        visible={batchModalVisible}
        loading={batchLoading}
        customer={foundCustomer}
        batches={availableBatches}
        onBack={() => {
          setPendingCreateSaleOpen(false);
          setBatchModalVisible(false);
          setFinderVisible(true);
        }}
        onClose={() => {
          setPendingCreateSaleOpen(false);
          setBatchModalVisible(false);
        }}
        onSelect={handleBatchSelect}
        transactionType={transactionType}
        onTransactionTypeChange={setTransactionType}
        ret={{
          category: returnCategory,
          onCategoryChange: setReturnCategory,
          products: returnProducts,
          productsLoading: returnProductsLoading,
          selectedProduct: selectedReturnProduct,
          onSelectProduct: handleSelectReturnProduct,
          qty: returnQty,
          onQtyMinus: () => setReturnQty((prev) => Math.max(1, prev - 1)),
          onQtyPlus: () => setReturnQty((prev) => prev + 1),
          paymentMethod: returnPaymentMethod,
          onPaymentMethodChange: setReturnPaymentMethod,
          amount: returnAmount,
          onAmountChange: setReturnAmount,
          reason: returnReason,
          onReasonChange: setReturnReason,
          otp: returnOtp,
          onOtpChange: setReturnOtp,
          submitting: returnSubmitting,
          onSubmit: handleSubmitReturn,
        }}
      />

      <ConfirmNewSaleModal
        visible={createSaleVisible}
        customer={foundCustomer}
        batch={selectedBatch}
        paymentMethod={salePaymentMethod}
        amount={saleAmount}
        transportationCharge={transportationCharge}
        transportCash={transportCash}
        onTransportCashChange={setTransportCash}
        emptyCylinderQty={emptyCylinderQty}
        saleQty={saleQty}
        otp={otp}
        loading={createSaleLoading}
        isComplaintReplacement={Boolean(activeComplaint)}
        isLeakageComplaint={
          Boolean(activeComplaint) &&
          String(activeComplaint.issueType || "").trim().toUpperCase() === "LEAKAGE"
        }
        onClose={() => {
          setCreateSaleVisible(false);
          setActiveComplaint(null);
        }}
        onPaymentMethodChange={method => {
          if (method !== "ONLINE") setTransportCash(false);
          setSalePaymentMethod(method);
        }}
        onAmountChange={setSaleAmount}
        onTransportationChargeChange={setTransportationCharge}
        onEmptyMinus={() =>
          setEmptyCylinderQty((prev) => Math.max(0, prev - 1))
        }
        onEmptyPlus={() => setEmptyCylinderQty((prev) => prev + 1)}
        onSaleQtyMinus={() => setSaleQty((prev) => Math.max(1, prev - 1))}
        onSaleQtyPlus={() =>
          setSaleQty((prev) =>
            selectedBatch
              ? Math.min(prev + 1, Math.max(1, selectedBatch.pending))
              : prev + 1,
          )
        }
        onOtpChange={setOtp}
        onSubmit={() => handleCreateSaleFromCustomer(false)}
        onSkip={() => handleCreateSaleFromCustomer(true)}
      />

      <Modal
        visible={Boolean(rejectComplaintTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!rejectingComplaintId) setRejectComplaintTarget(null);
        }}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(15, 23, 42, 0.5)",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <View
            style={{
              backgroundColor: DS.white,
              borderRadius: 14,
              padding: 18,
              gap: 12,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "700", color: DS.textPrimary }}>
              Reject Complaint
            </Text>
            <Text style={{ fontSize: 13, color: DS.textSecondary }}>
              {rejectComplaintTarget?.customerName || "Customer"} —{" "}
              {rejectComplaintTarget?.issueType || "Complaint"}
            </Text>
            <TextInput
              value={rejectReason}
              onChangeText={setRejectReason}
              placeholder="Reason for rejecting (optional)"
              placeholderTextColor={DS.textTertiary}
              multiline
              style={{
                borderWidth: 1,
                borderColor: DS.border,
                borderRadius: 8,
                paddingHorizontal: 12,
                paddingVertical: 10,
                minHeight: 74,
                textAlignVertical: "top",
                color: DS.textPrimary,
              }}
            />
            <View style={{ flexDirection: "row", gap: 10, justifyContent: "flex-end" }}>
              <TouchableOpacity
                disabled={Boolean(rejectingComplaintId)}
                onPress={() => setRejectComplaintTarget(null)}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: DS.border,
                }}
              >
                <Text style={{ color: DS.textSecondary, fontWeight: "600" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={Boolean(rejectingComplaintId)}
                onPress={handleConfirmRejectComplaint}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 8,
                  backgroundColor: "#DC2626",
                }}
              >
                <Text style={{ color: DS.white, fontWeight: "700" }}>
                  {rejectingComplaintId ? "Rejecting..." : "Confirm Reject"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function FindCustomerModal({
  visible,
  finderMode,
  consumerNumber,
  findingCustomer,
  pendingBookingsCount,
  permission,
  scanned,
  onResetScan,
  onClose,
  onModeChange,
  onConsumerNumberChange,
  onFind,
  onBarcodeScanned,
  requestPermission,
}: {
  visible: boolean;
  finderMode: FinderMode;
  consumerNumber: string;
  findingCustomer: boolean;
  pendingBookingsCount?: number;
  permission: any;
  scanned: boolean;
  onResetScan: () => void;
  onClose: () => void;
  onModeChange: (mode: FinderMode) => void;
  onConsumerNumberChange: (value: string) => void;
  onFind: () => void;
  onBarcodeScanned: ({ data }: { data: string }) => void;
  requestPermission: () => void;
}) {
  // Track the keyboard height so the bottom sheet can lift above it. This is
  // more reliable than KeyboardAvoidingView inside a Modal on Android (where the
  // Modal is a separate window and 'height' behavior does not shift the sheet).
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const { height: windowHeight } = useWindowDimensions();

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

    const showSub = Keyboard.addListener(showEvent, (event) => {
      setKeyboardHeight(event.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0));

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.finderOverlay}>
          <TouchableWithoutFeedback onPress={() => {}}>
            <View
              style={[
                styles.keyboardView,
                // Lift the sheet manually by the keyboard height so it doesn't get covered
                { marginBottom: keyboardHeight },
              ]}
            >
              <View
                style={[
                  styles.finderSheet,
                  // Never fill the whole screen: cap the height so the ScrollView
                  // scrolls internally instead of the sheet stretching to the top.
                  {
                    maxHeight: Math.max(
                      windowHeight * 0.4,
                      windowHeight - keyboardHeight - 40,
                    ),
                  },
                ]}
              >
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.finderScrollContent}
                >
                  <View style={styles.finderHandle} />

                  <View style={styles.finderHeader}>
                    <View>
                      <Text style={styles.finderTitle}>Find Customer / Booking</Text>
                      {typeof pendingBookingsCount === "number" && pendingBookingsCount > 0 ? (
                        <Text style={styles.pendingBookingHint}>
                          Pending IOC Bookings: {pendingBookingsCount}
                        </Text>
                      ) : null}
                    </View>

                    <TouchableOpacity onPress={onClose}>
                      <Ionicons
                        name="close-outline"
                        size={34}
                        color={DS.textSecondary}
                      />
                    </TouchableOpacity>
                  </View>

                  <View style={styles.finderTabs}>
                    <TouchableOpacity
                      style={[
                        styles.finderTab,
                        finderMode === "QR" && styles.finderTabActive,
                      ]}
                      onPress={() => onModeChange("QR")}
                    >
                      <Ionicons
                        name="qr-code-outline"
                        size={22}
                        color={finderMode === "QR" ? DS.white : DS.textPrimary}
                      />
                      <Text
                        style={[
                          styles.finderTabText,
                          finderMode === "QR" && styles.finderTabTextActive,
                        ]}
                      >
                        Scan QR
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.finderTab,
                        finderMode === "NUMBER" && styles.finderTabActive,
                      ]}
                      onPress={() => onModeChange("NUMBER")}
                    >
                      <Ionicons
                        name="search-outline"
                        size={24}
                        color={
                          finderMode === "NUMBER" ? DS.white : DS.textPrimary
                        }
                      />
                      <Text
                        style={[
                          styles.finderTabText,
                          finderMode === "NUMBER" && styles.finderTabTextActive,
                        ]}
                      >
                        Enter Number
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {finderMode === "NUMBER" ? (
                    <View>
                      <Text style={styles.inputLabel}>
                        Booking Number / Consumer # / Phone
                      </Text>

                      <TextInput
                        style={styles.consumerInput}
                        placeholder="e.g. 2-006199463297 or 9876543210"
                        placeholderTextColor={DS.textSecondary}
                        keyboardType="default"
                        autoCapitalize="characters"
                        autoCorrect={false}
                        value={consumerNumber}
                        onChangeText={onConsumerNumberChange}
                      />

                      <TouchableOpacity
                        style={[
                          styles.findCustomerButton,
                          (!consumerNumber.trim() || findingCustomer) &&
                            styles.findCustomerButtonDisabled,
                        ]}
                        disabled={!consumerNumber.trim() || findingCustomer}
                        onPress={onFind}
                      >
                        {findingCustomer ? (
                          <ActivityIndicator color={DS.white} />
                        ) : (
                          <>
                            <Ionicons
                              name="search-outline"
                              size={24}
                              color={DS.white}
                            />
                            <Text style={styles.findCustomerButtonText}>
                              Find Customer
                            </Text>
                          </>
                        )}
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <View style={styles.cameraBlock}>
                      {!permission ? (
                        <View style={styles.permissionBox}>
                          <ActivityIndicator color={DS.primary} />
                          <Text style={styles.permissionText}>
                            Checking camera permission...
                          </Text>
                        </View>
                      ) : !permission.granted ? (
                        <View style={styles.permissionBox}>
                          <Text style={styles.permissionTitle}>
                            Camera permission needed
                          </Text>
                          <Text style={styles.permissionText}>
                            Please allow camera access to scan customer QR code.
                          </Text>
                          <TouchableOpacity
                            style={styles.permissionButton}
                            onPress={requestPermission}
                          >
                            <Text style={styles.permissionButtonText}>
                              Allow Camera
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <>
                          <View style={styles.cameraPreview}>
                            <CameraView
                              style={StyleSheet.absoluteFillObject}
                              facing="back"
                              barcodeScannerSettings={{
                                barcodeTypes: [
                                  "qr",
                                  "code128",
                                  "code39",
                                  "ean13",
                                  "pdf417",
                                  "datamatrix",
                                ],
                              }}
                              onBarcodeScanned={
                                scanned || findingCustomer ? undefined : onBarcodeScanned
                              }
                            />

                            <View style={styles.scanFrame}>
                              <View
                                style={[styles.corner, styles.cornerTopLeft]}
                              />
                              <View
                                style={[styles.corner, styles.cornerTopRight]}
                              />
                              <View
                                style={[styles.corner, styles.cornerBottomLeft]}
                              />
                              <View
                                style={[
                                  styles.corner,
                                  styles.cornerBottomRight,
                                ]}
                              />
                            </View>

                            {findingCustomer ? (
                              <View style={styles.scanOverlayStatus}>
                                <ActivityIndicator color={DS.white} />
                                <Text style={styles.scanOverlayStatusText}>
                                  Fetching booking details...
                                </Text>
                              </View>
                            ) : scanned ? (
                              <TouchableOpacity
                                style={styles.scanAgainButton}
                                onPress={onResetScan}
                              >
                                <Ionicons
                                  name="refresh-outline"
                                  size={20}
                                  color={DS.white}
                                />
                                <Text style={styles.scanOverlayStatusText}>
                                  Tap to Scan Again
                                </Text>
                              </TouchableOpacity>
                            ) : null}
                          </View>

                          <Text style={styles.scanHelp}>
                            Point camera at the IOC invoice QR code (Booking Number), or switch to Enter Number if unreadable.
                          </Text>
                        </>
                      )}
                    </View>
                  )}
                </ScrollView>
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

type ReturnProps = {
  category: ReturnCategory;
  onCategoryChange: (category: ReturnCategory) => void;
  products: ReturnProduct[];
  productsLoading: boolean;
  selectedProduct: ReturnProduct | null;
  onSelectProduct: (product: ReturnProduct) => void;
  qty: number;
  onQtyMinus: () => void;
  onQtyPlus: () => void;
  paymentMethod: ReturnPaymentMethod;
  onPaymentMethodChange: (method: ReturnPaymentMethod) => void;
  amount: string;
  onAmountChange: (value: string) => void;
  reason: ReturnReason;
  onReasonChange: (reason: ReturnReason) => void;
  otp: string;
  onOtpChange: (value: string) => void;
  submitting: boolean;
  onSubmit: () => void;
};

function BatchSelectionModal({
  visible,
  loading,
  customer,
  batches,
  onBack,
  onClose,
  onSelect,
  transactionType,
  onTransactionTypeChange,
  ret,
}: {
  visible: boolean;
  loading: boolean;
  customer: FoundCustomer | null;
  batches: BatchItem[];
  onBack: () => void;
  onClose: () => void;
  onSelect: (batch: BatchItem) => void;
  transactionType: TransactionType;
  onTransactionTypeChange: (type: TransactionType) => void;
  ret: ReturnProps;
}) {
  // Only cylinders that are actually in stock (undelivered/in-hand) can be sold.
  const inStockBatches = batches.filter((batch) => batch.pending > 0);
  const isReturn = transactionType === "RETURN";

  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const { height: windowHeight } = useWindowDimensions();

  useEffect(() => {
    const showEvent =
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent =
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const showSub = Keyboard.addListener(showEvent, (e) =>
      setKeyboardHeight(e.endCoordinates?.height ?? 0),
    );
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return (
    <Modal
      visible={visible}
      transparent={false}
      animationType="slide"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.fullScreenOverlay} edges={["top"]}>
        <View
          style={[
            styles.batchSheet,
            {
              marginBottom: keyboardHeight,
            },
          ]}
        >
          <View style={styles.batchHeader}>
            <TouchableOpacity onPress={onBack}>
              <Ionicons name="arrow-back" size={28} color={DS.textSecondary} />
            </TouchableOpacity>

            <Text style={styles.batchTitle}>
              {isReturn ? "Collect Return" : "Select Cylinder Batch"}
            </Text>

            <TouchableOpacity onPress={onClose}>
              <Ionicons
                name="close-outline"
                size={34}
                color={DS.textSecondary}
              />
            </TouchableOpacity>
          </View>

          <View style={styles.batchCustomerBox}>
            <View style={styles.customerNameBadgeRow}>
              <Text style={styles.batchCustomerName}>{customer?.name || ""}</Text>
              <View
                style={[
                  styles.customerTypePill,
                  customer?.canReturnCylinder === false ||
                  customer?.customerType === "NEW"
                    ? styles.newCustomerTypePill
                    : styles.existingCustomerTypePill,
                ]}
              >
                <Text
                  style={[
                    styles.customerTypePillText,
                    customer?.canReturnCylinder === false ||
                    customer?.customerType === "NEW"
                      ? styles.newCustomerTypePillText
                      : styles.existingCustomerTypePillText,
                  ]}
                >
                  {customer?.canReturnCylinder === false ||
                  customer?.customerType === "NEW"
                    ? "New Customer"
                    : "Existing Customer"}
                </Text>
              </View>
            </View>
            <Text style={styles.batchCustomerMeta}>
              {customer?.phone ? `Mobile: ${customer.phone}` : ""}
              {customer?.consumerNumber ? `${customer?.phone ? " · " : ""}Consumer #: ${customer.consumerNumber}` : ""}
            </Text>
            {customer?.bookingNumber ? (
              <View style={styles.bookingDetailsCard}>
                <Text style={styles.bookingDetailsTitle}>Customer Booking Details</Text>
                <Text style={styles.bookingDetailLine}>
                  Booking Number: <Text style={styles.bookingDetailStrong}>{customer.bookingNumber}</Text>
                </Text>
                <Text style={styles.bookingDetailLine}>
                  Consumer Number: <Text style={styles.bookingDetailStrong}>{customer.consumerNumber || "-"}</Text>
                </Text>
                <Text style={styles.bookingDetailLine}>
                  Booking Status:{" "}
                  <Text style={styles.bookingDetailStrong}>
                    {customer.bookingStatus === "DELIVERED" ? "Delivered" : "Pending"}
                  </Text>
                </Text>
                {customer.equipment ? (
                  <Text style={styles.bookingDetailLine}>
                    Equipment: {customer.equipment} (Qty: {customer.quantity || 1})
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>

          {(customer?.canReturnCylinder === false ||
            customer?.customerType === "NEW") && (
            <View style={styles.newCustomerNoticeBox}>
              <Ionicons
                name="information-circle-outline"
                size={18}
                color="#92400E"
              />
              <Text style={styles.newCustomerNoticeText}>
                New customer — cylinder return is disabled until they complete their first cylinder purchase.
              </Text>
            </View>
          )}

          <>
              <Text style={styles.batchSubtitle}>
                Choose a batch to allocate for this delivery.
              </Text>

              {loading ? (
                <View style={styles.centerBox}>
                  <ActivityIndicator color={DS.primary} />
                  <Text style={styles.infoText}>Loading batches...</Text>
                </View>
              ) : (
                <ScrollView showsVerticalScrollIndicator={false}>
                  {inStockBatches.map((batch) => (
                    <TouchableOpacity
                      key={`${batch.batchNo}-${batch.allocationSalesItemId}`}
                      activeOpacity={0.85}
                      style={styles.batchCard}
                      onPress={() => onSelect(batch)}
                    >
                      <View style={styles.batchIconBox}>
                        <Ionicons
                          name="cube-outline"
                          size={34}
                          color={DS.primary}
                        />
                      </View>

                      <View style={styles.batchInfoBox}>
                        <View style={styles.batchProductRow}>
                          <Text
                            style={styles.batchProductName}
                            numberOfLines={1}
                          >
                            {batch.productName}
                          </Text>

                          <View style={styles.batchTypePill}>
                            <Text style={styles.batchTypeText}>
                              {formatBatchType(batch.productType)}
                            </Text>
                          </View>
                        </View>

                        <Text style={styles.batchMetaText}>
                          {formatSize(batch)} · Batch {batch.batchNo}
                        </Text>

                        <Text style={styles.batchInStockText}>
                          In stock: {batch.pending} of {batch.totalAllocated}
                        </Text>
                      </View>

                      <Ionicons
                        name="chevron-forward"
                        size={30}
                        color={DS.textSecondary}
                      />
                    </TouchableOpacity>
                  ))}

                  {!inStockBatches.length && (
                    <View style={styles.emptyBox}>
                      <Text style={styles.infoText}>
                        No cylinders in stock. All allocated cylinders are sold.
                      </Text>
                    </View>
                  )}
                </ScrollView>
              )}
          </>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function ReturnForm({ ret }: { ret: ReturnProps }) {
  const isCommercial = ret.category === "COMMERCIAL";

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.returnScrollContent}
    >
      {/* Category */}
      <Text style={styles.returnLabel}>Category</Text>
      <View style={styles.returnCategoryRow}>
        {(["COMMERCIAL", "DOMESTIC"] as const).map((cat) => (
          <TouchableOpacity
            key={cat}
            style={[
              styles.returnCategoryButton,
              ret.category === cat && styles.returnCategoryButtonActive,
            ]}
            onPress={() => ret.onCategoryChange(cat)}
          >
            <Text
              style={[
                styles.returnCategoryText,
                ret.category === cat && styles.returnCategoryTextActive,
              ]}
            >
              {cat === "COMMERCIAL" ? "Commercial" : "Domestic"}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Cylinder type (product) */}
      <Text style={styles.returnLabel}>Cylinder Type</Text>
      {ret.productsLoading ? (
        <View style={styles.returnInlineLoader}>
          <ActivityIndicator color={DS.primary} />
        </View>
      ) : ret.products.length ? (
        ret.products.map((product) => {
          const selected = ret.selectedProduct?.id === product.id;
          return (
            <TouchableOpacity
              key={product.id}
              activeOpacity={0.85}
              style={[
                styles.returnProductCard,
                selected && styles.returnProductCardActive,
              ]}
              onPress={() => ret.onSelectProduct(product)}
            >
              <Ionicons
                name={selected ? "radio-button-on" : "radio-button-off"}
                size={22}
                color={selected ? DS.primary : DS.textSecondary}
              />
              <View style={styles.returnProductInfo}>
                <Text style={styles.returnProductName} numberOfLines={1}>
                  {product.name}
                </Text>
                <Text style={styles.returnProductMeta}>
                  {product.categoryName || formatBatchType(product.type)}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })
      ) : (
        <View style={styles.emptyBox}>
          <Text style={styles.infoText}>
            No {isCommercial ? "commercial" : "domestic"} products found.
          </Text>
        </View>
      )}

      {/* Quantity */}
      <Text style={styles.returnLabel}>Cylinders Returned</Text>
      <View style={styles.emptyCounterRow}>
        <TouchableOpacity
          style={styles.emptyCounterButton}
          onPress={ret.onQtyMinus}
        >
          <Text style={styles.emptyCounterText}>-</Text>
        </TouchableOpacity>
        <View style={styles.emptyCounterValueBox}>
          <Text style={styles.emptyCounterValue}>{ret.qty}</Text>
        </View>
        <TouchableOpacity
          style={styles.emptyCounterButton}
          onPress={ret.onQtyPlus}
        >
          <Text style={styles.emptyCounterText}>+</Text>
        </TouchableOpacity>
      </View>

      {isCommercial ? (
        <>
          <Text style={styles.returnLabel}>Payment Method</Text>
          <View style={styles.paymentRow}>
            {(["CASH", "UPI", "CARD"] as const).map((method) => (
              <TouchableOpacity
                key={method}
                style={[
                  styles.paymentButton,
                  ret.paymentMethod === method && styles.paymentButtonActive,
                ]}
                onPress={() => ret.onPaymentMethodChange(method)}
              >
                <Text
                  style={[
                    styles.paymentButtonText,
                    ret.paymentMethod === method &&
                      styles.paymentButtonTextActive,
                  ]}
                >
                  {method === "CASH"
                    ? "Cash"
                    : method === "UPI"
                      ? "UPI"
                      : "Card"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.returnLabel}>Amount (₹)</Text>
          <TextInput
            style={styles.amountInput}
            keyboardType="numeric"
            value={ret.amount}
            onChangeText={ret.onAmountChange}
            placeholder="0"
            placeholderTextColor={DS.textSecondary}
          />
        </>
      ) : (
        <>
          <Text style={styles.returnLabel}>Return Reason</Text>
          <View style={styles.returnReasonWrap}>
            {RETURN_REASONS.map((item) => (
              <TouchableOpacity
                key={item.key}
                style={[
                  styles.returnReasonButton,
                  ret.reason === item.key && styles.returnReasonButtonActive,
                ]}
                onPress={() => ret.onReasonChange(item.key)}
              >
                <Text
                  style={[
                    styles.returnReasonText,
                    ret.reason === item.key && styles.returnReasonTextActive,
                  ]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}

      <Text style={styles.returnLabel}>Customer DAC Code (6-digit)</Text>
      <TextInput
        style={styles.otpInput}
        keyboardType="number-pad"
        maxLength={6}
        value={ret.otp}
        onChangeText={ret.onOtpChange}
      />

      <TouchableOpacity
        style={[
          styles.verifyButton,
          (!ret.selectedProduct ||
            ret.qty <= 0 ||
            ret.otp.length !== 6 ||
            ret.submitting) &&
            styles.verifyButtonDisabled,
        ]}
        disabled={
          !ret.selectedProduct ||
          ret.qty <= 0 ||
          ret.otp.length !== 6 ||
          ret.submitting
        }
        onPress={ret.onSubmit}
      >
        {ret.submitting ? (
          <ActivityIndicator color={DS.white} />
        ) : (
          <>
            <Ionicons
              name="checkmark-circle-outline"
              size={26}
              color={DS.white}
            />
            <Text style={styles.verifyButtonText}>Submit Return</Text>
          </>
        )}
      </TouchableOpacity>
    </ScrollView>
  );
}

function ConfirmNewSaleModal({
  visible,
  customer,
  batch,
  paymentMethod,
  amount,
  transportationCharge,
  transportCash,
  onTransportCashChange,
  emptyCylinderQty,
  saleQty,
  otp,
  loading,
  isComplaintReplacement = false,
  isLeakageComplaint = false,
  onClose,
  onPaymentMethodChange,
  onAmountChange,
  onTransportationChargeChange,
  onEmptyMinus,
  onEmptyPlus,
  onSaleQtyMinus,
  onSaleQtyPlus,
  onOtpChange,
  onSubmit,
  onSkip,
}: {
  visible: boolean;
  customer: FoundCustomer | null;
  batch: BatchItem | null;
  paymentMethod: "CASH" | "UPI" | "ONLINE" | "CREDIT";
  amount: string;
  transportationCharge: string;
  transportCash: boolean;
  onTransportCashChange: (value: boolean) => void;
  emptyCylinderQty: number;
  saleQty: number;
  otp: string;
  loading: boolean;
  isComplaintReplacement?: boolean;
  isLeakageComplaint?: boolean;
  onClose: () => void;
  onPaymentMethodChange: (value: "CASH" | "UPI" | "ONLINE" | "CREDIT") => void;
  onAmountChange: (value: string) => void;
  onTransportationChargeChange: (value: string) => void;
  onEmptyMinus: () => void;
  onEmptyPlus: () => void;
  onSaleQtyMinus: () => void;
  onSaleQtyPlus: () => void;
  onOtpChange: (value: string) => void;
  onSubmit: () => void;
  onSkip: () => void;
}) {
  const isDomesticBatch = batch?.productType !== "COMMERCIAL";
  const isNewCustomer =
    customer?.canReturnCylinder === false || customer?.customerType === "NEW";
  const isLeakageReplacement = Boolean(isComplaintReplacement && isLeakageComplaint);
  const canAdjustQty = batch?.productType === "COMMERCIAL" || isNewCustomer;
  const orderedQty = canAdjustQty ? saleQty : 1;
  const baseAmount = isComplaintReplacement
    ? 0
    : Number(amount) > 0
      ? Number(amount)
      : Number(batch?.productPrice || 0) * orderedQty;
  const chargeAmount = isComplaintReplacement ? 0 : Number(transportationCharge) || 0;
  const transportationTaxRate = batch?.productType === "COMMERCIAL" ? 0.18 : 0.05;
  const transportationChargeTax = Math.round(chargeAmount * transportationTaxRate * 100) / 100;
  const totalAmount = baseAmount + chargeAmount + transportationChargeTax;
  // Equality with the sold quantity is enforced only for existing DOMESTIC deliveries (not leakage replacements).
  const emptyMismatch =
    !isLeakageReplacement && !isNewCustomer && isDomesticBatch && emptyCylinderQty !== orderedQty;

  return (
    <Modal
      visible={visible}
      transparent={false}
      animationType="slide"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.fullScreenOverlay} edges={["top"]}>
        <KeyboardAvoidingView
          style={styles.confirmSaleKeyboardArea}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.confirmSaleSheet}>
            <ScrollView
              style={styles.confirmSaleScroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.confirmSaleScrollContent}
            >
              <View style={styles.finderHeader}>
                <Text style={styles.finderTitle}>Confirm Delivery</Text>

                <TouchableOpacity onPress={onClose}>
                  <Ionicons
                    name="close-outline"
                    size={34}
                    color={DS.textSecondary}
                  />
                </TouchableOpacity>
              </View>

              <View style={styles.customerPreviewBox}>
                <View style={styles.customerNameBadgeRow}>
                  <Text style={styles.customerPreviewName}>
                    {customer?.name || ""}
                  </Text>
                  <View
                    style={[
                      styles.customerTypePill,
                      isNewCustomer
                        ? styles.newCustomerTypePill
                        : styles.existingCustomerTypePill,
                    ]}
                  >
                    <Text
                      style={[
                        styles.customerTypePillText,
                        isNewCustomer
                          ? styles.newCustomerTypePillText
                          : styles.existingCustomerTypePillText,
                      ]}
                    >
                      {isNewCustomer ? "New Customer" : "Existing Customer"}
                    </Text>
                  </View>
                </View>

                {customer?.address ? (
                  <View style={styles.customerAddressRow}>
                    <Ionicons
                      name="location-outline"
                      size={18}
                      color={DS.textSecondary}
                    />
                    <Text style={styles.customerPreviewAddress}>
                      {customer.address}
                    </Text>
                  </View>
                ) : null}

                {customer?.bookingNumber ? (
                  <View style={styles.bookingDetailsCard}>
                    <Text style={styles.bookingDetailsTitle}>Customer Booking Details</Text>
                    <Text style={styles.bookingDetailLine}>
                      Booking Number: <Text style={styles.bookingDetailStrong}>{customer.bookingNumber}</Text>
                    </Text>
                    <Text style={styles.bookingDetailLine}>
                      Consumer Number: <Text style={styles.bookingDetailStrong}>{customer.consumerNumber || "-"}</Text>
                    </Text>
                    <Text style={styles.bookingDetailLine}>
                      Booking Status:{" "}
                      <Text style={styles.bookingDetailStrong}>
                        {customer.bookingStatus === "DELIVERED" ? "Delivered" : "Pending"}
                      </Text>
                    </Text>
                  </View>
                ) : null}

                <Text style={styles.customerPreviewMeta}>
                  {formatBatchType(batch?.productType)} · Qty: {orderedQty}
                  {customer?.phone ? ` · ${customer.phone}` : ""}
                </Text>
              </View>

              {isLeakageReplacement ? (
                <View style={{ backgroundColor: "#FEF3C7", borderColor: "#FCD34D", borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 12, flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Ionicons name="shield-checkmark-outline" size={18} color="#92400E" />
                  <Text style={{ flex: 1, fontSize: 12, fontWeight: "600", color: "#92400E" }}>
                    DAC code is not required for leakage complaint replacements.
                  </Text>
                </View>
              ) : (
                <>
                  <Text style={styles.inputLabel}>Customer DAC Code (6-digit)</Text>
                  <Text style={styles.otpHelp}>
                    Ask the customer for the DAC Code.
                  </Text>
                  <TextInput
                    style={styles.otpInput}
                    keyboardType="number-pad"
                    maxLength={6}
                    value={otp}
                    onChangeText={onOtpChange}
                    placeholder="Enter 6-digit DAC"
                    placeholderTextColor={DS.textTertiary}
                    accessibilityLabel="Customer DAC code, 6 digits"
                  />
                </>
              )}

              <Text style={styles.inputLabel}>Payment Method</Text>

              <View style={styles.paymentRow}>
                {(["CASH", "UPI", "ONLINE", "CREDIT"] as const).map(
                  (method) => (
                    <TouchableOpacity
                      key={method}
                      style={[
                        styles.paymentButton,
                        paymentMethod === method && styles.paymentButtonActive,
                      ]}
                      onPress={() => onPaymentMethodChange(method)}
                    >
                      <Text
                        style={[
                          styles.paymentButtonText,
                          paymentMethod === method &&
                            styles.paymentButtonTextActive,
                        ]}
                      >
                        {method === "CASH"
                          ? "Cash"
                          : method === "UPI"
                            ? "UPI"
                            : method === "ONLINE"
                              ? "Online"
                              : "Credit"}
                      </Text>
                    </TouchableOpacity>
                  ),
                )}
              </View>

              <Text style={styles.inputLabel}>Amount (₹)</Text>

              <TextInput
                style={styles.amountInput}
                keyboardType="numeric"
                value={amount}
                editable={false}
                onChangeText={onAmountChange}
              />

              <Text style={styles.inputLabel}>Transportation Charge (₹) · Optional</Text>
              <TextInput
                style={styles.amountInput}
                keyboardType="decimal-pad"
                value={transportationCharge}
                onChangeText={(value) => {
                  const sanitized = value.replace(/[^0-9.]/g, "");
                  const [whole, ...fraction] = sanitized.split(".");
                  onTransportationChargeChange(
                    fraction.length ? `${whole}.${fraction.join("").slice(0, 2)}` : whole,
                  );
                }}
                placeholder="0"
                placeholderTextColor={DS.textTertiary}
                accessibilityLabel="Optional transportation charge in rupees"
              />
              {paymentMethod === "ONLINE" && !isComplaintReplacement && (
                <TouchableOpacity
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: transportCash }}
                  accessibilityLabel="Cash for transportation including tax"
                  onPress={() => onTransportCashChange(!transportCash)}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}
                >
                  <Ionicons name={transportCash ? "checkbox" : "square-outline"} size={23} color={DS.primary} />
                  <Text style={{ flex: 1, color: DS.textPrimary }}>Cash for transportation (incl. tax)</Text>
                </TouchableOpacity>
              )}
              <View style={styles.saleTaxRow}>
                <Text style={styles.saleTaxLabel}>
                  Transportation tax ({transportationTaxRate * 100}%)
                </Text>
                <Text style={styles.saleTaxValue}>
                  ₹{transportationChargeTax.toFixed(2)}
                </Text>
              </View>
              {paymentMethod === "ONLINE" && !isComplaintReplacement && (
                <View style={styles.saleTaxRow}>
                  <Text style={styles.saleTaxLabel}>Add to cash collection</Text>
                  <Text style={styles.saleTaxValue}>₹{(transportCash ? chargeAmount + transportationChargeTax : 0).toFixed(2)}</Text>
                </View>
              )}
              <View style={styles.saleTotalRow}>
                <Text style={styles.saleTotalLabel}>Total Amount (₹)</Text>
                <Text style={styles.saleTotalValue}>{totalAmount.toFixed(2)}</Text>
              </View>

              {isComplaintReplacement && (
                <View style={{ backgroundColor: "#DCFCE7", borderColor: "#86EFAC", borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 10 }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: "#166534" }}>
                    Complaint Replacement Supply — ₹0 Zero Value
                  </Text>
                </View>
              )}

              {canAdjustQty && batch && (
                <>
                  <Text style={styles.inputLabel}>
                    {batch.productType === "COMMERCIAL" ? "Quantity (Commercial)" : "Quantity (New Domestic Customer)"}
                  </Text>
                  <View style={styles.emptyCounterRow}>
                    <TouchableOpacity
                      style={styles.emptyCounterButton}
                      onPress={onSaleQtyMinus}
                    >
                      <Text style={styles.emptyCounterText}>-</Text>
                    </TouchableOpacity>
                    <View style={styles.emptyCounterValueBox}>
                      <Text style={styles.emptyCounterValue}>{saleQty}</Text>
                    </View>
                    <TouchableOpacity
                      style={[
                        styles.emptyCounterButton,
                        saleQty >= Math.max(1, batch.pending) &&
                          styles.emptyCounterButtonDisabled,
                      ]}
                      onPress={onSaleQtyPlus}
                      disabled={saleQty >= Math.max(1, batch.pending)}
                    >
                      <Text style={styles.emptyCounterText}>+</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.stockAvailableText}>
                    Available in stock: {batch.pending}
                  </Text>
                </>
              )}

              {isNewCustomer ? (
                <View style={styles.newCustomerNoticeBox}>
                  <Ionicons
                    name="information-circle-outline"
                    size={18}
                    color="#92400E"
                  />
                  <Text style={styles.newCustomerNoticeText}>
                    New customer — first cylinder purchase. No empty cylinder return is collected.
                  </Text>
                </View>
              ) : isLeakageReplacement ? (
                <>
                  <Text style={styles.inputLabel}>Empty Cylinders Collected</Text>
                  <View style={[styles.emptyCounterRow, { opacity: 0.5 }]}>
                    <View style={styles.emptyCounterButton}>
                      <Text style={styles.emptyCounterText}>-</Text>
                    </View>
                    <View style={styles.emptyCounterValueBox}>
                      <Text style={styles.emptyCounterValue}>0</Text>
                    </View>
                    <View style={styles.emptyCounterButton}>
                      <Text style={styles.emptyCounterText}>+</Text>
                    </View>
                  </View>
                  <Text style={styles.otpHelp}>
                    Disabled for leakage replacement — defective cylinder will be sent to godown for approval.
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.inputLabel}>Empty Cylinders Collected</Text>

                  <View style={styles.emptyCounterRow}>
                    <TouchableOpacity
                      style={styles.emptyCounterButton}
                      onPress={onEmptyMinus}
                    >
                      <Text style={styles.emptyCounterText}>-</Text>
                    </TouchableOpacity>

                    <View
                      style={[
                        styles.emptyCounterValueBox,
                        emptyMismatch && styles.emptyCounterValueBoxError,
                      ]}
                    >
                      <Text
                        style={[
                          styles.emptyCounterValue,
                          emptyMismatch && styles.emptyCounterValueError,
                        ]}
                      >
                        {emptyCylinderQty}
                      </Text>
                    </View>

                    <TouchableOpacity
                      style={styles.emptyCounterButton}
                      onPress={onEmptyPlus}
                    >
                      <Text style={styles.emptyCounterText}>+</Text>
                    </TouchableOpacity>
                  </View>

                  {emptyMismatch && (
                    <Text style={styles.emptyMismatchText}>
                      Must equal quantity sold ({orderedQty})
                    </Text>
                  )}

                  {!isDomesticBatch && (
                    <Text style={styles.otpHelp}>
                      Empty cylinders can differ from the quantity sold (
                      {orderedQty}).
                    </Text>
                  )}
                </>
              )}

              {isLeakageReplacement ? (
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={[
                      styles.verifyButton,
                      { flex: 1 },
                      (!batch || loading) && styles.verifyButtonDisabled,
                    ]}
                    disabled={!batch || loading}
                    onPress={onSkip}
                  >
                    {loading ? (
                      <ActivityIndicator color={DS.white} />
                    ) : (
                      <>
                        <Ionicons
                          name="checkmark-circle-outline"
                          size={20}
                          color={DS.white}
                        />
                        <Text style={styles.verifyButtonText}>Verify</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={[
                      styles.skipAndSaveButton,
                      loading && styles.verifyButtonDisabled,
                    ]}
                    disabled={loading}
                    onPress={onSkip}
                  >
                    <Text style={styles.skipAndSaveText}>Skip & Save</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.verifyButtonHalf,
                      (otp.length !== 6 || !batch || loading || emptyMismatch) &&
                        styles.verifyButtonDisabled,
                    ]}
                    disabled={
                      otp.length !== 6 || !batch || loading || emptyMismatch
                    }
                    onPress={onSubmit}
                  >
                    {loading ? (
                      <ActivityIndicator color={DS.white} />
                    ) : (
                      <>
                        <Ionicons
                          name="checkmark-circle-outline"
                          size={20}
                          color={DS.white}
                        />
                        <Text style={styles.verifyButtonText}>Verify</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  finderScrollContent: {
    paddingBottom: 12,
  },
  keyboardView: {
    width: "100%",
    justifyContent: "flex-end",
  },
  screenRoot: {
    flex: 1,
    backgroundColor: DS.background,
  },
  content: {
    padding: 16,
  },
  allocatedCard: {
    backgroundColor: DS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: DS.border,
    padding: 16,
    marginBottom: 16,
  },
  allocatedTopRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  allocatedIconWrap: {
    width: 48,
    height: 48,
    justifyContent: "center",
    marginRight: 12,
  },
  allocatedTitleWrap: {
    flex: 1,
  },
  allocatedTitle: {
    ...TYPO.h5,
    color: DS.textPrimary,
  },
  allocatedValueWrap: {
    alignItems: "center",
  },
  allocatedValue: {
    ...TYPO.h2,
    color: DS.textPrimary,
  },
  allocatedValueUnderline: {
    width: "100%",
    height: 3,
    backgroundColor: DS.primary,
    marginTop: 2,
    borderRadius: 2,
  },
  allocatedBottomRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: DS.divider,
  },
  allocatedMeta: {
    ...TYPO.b4,
    color: DS.textSecondary,
    flex: 1,
  },
  viewDetailsBtn: {
    borderWidth: 1.5,
    borderColor: DS.primary,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  viewDetailsText: {
    ...TYPO.b4,
    fontWeight: "bold",
    color: DS.primary,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 8,
    marginBottom: 16,
  },
  sectionHeaderTitle: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },
  detailsContainer: {
    gap: 8,
    marginBottom: 16,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: DS.card,
    borderRadius: RADIUS.md,
    paddingHorizontal: 16,
    paddingVertical: 18,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  detailIconTransparent: {
    width: 28,
    height: 28,
    alignItems: "flex-start",
    justifyContent: "center",
    marginRight: 8,
  },
  detailLabel: {
    ...TYPO.b2,
    color: DS.textPrimary,
    flex: 1,
  },
  detailValue: {
    ...TYPO.s1,
  },
  inHandCard: {
    backgroundColor: DS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 0,
    padding: 20,
    marginBottom: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  inHandTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  inHandTitle: {
    ...TYPO.h5,
    color: DS.textPrimary,
  },
  inHandValue: {
    ...TYPO.h4,
    fontWeight: "bold",
    color: DS.textPrimary,
  },
  scanButton: {
    minHeight: 56,
    borderRadius: RADIUS.sm,
    backgroundColor: "#1E65FF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  scanButtonText: {
    ...TYPO.s1,
    color: DS.white,
  },
  segmentWrap: {
    flexDirection: "row",
    backgroundColor: DS.grey100,
    borderRadius: RADIUS.md,
    padding: 3,
    marginBottom: 12,
  },
  segmentTab: {
    flex: 1,
    height: 34,
    borderRadius: RADIUS.sm,
    justifyContent: "center",
    alignItems: "center",
  },
  segmentTabActive: {
    backgroundColor: DS.card,
  },
  segmentText: {
    ...TYPO.b4,
    color: DS.textSecondary,
  },
  segmentTextActive: {
    color: DS.textPrimary,
  },
  centerBox: {
    paddingVertical: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  infoText: {
    ...TYPO.b3,
    marginTop: 12,
    color: DS.textSecondary,
  },
  errorText: {
    ...TYPO.b3,
    color: DS.red,
    marginBottom: 12,
  },
  retryButton: {
    backgroundColor: DS.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: RADIUS.sm,
  },
  retryButtonText: {
    ...TYPO.b4,
    color: DS.white,
  },
  emptyBox: {
    backgroundColor: DS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: DS.border,
    padding: 18,
    alignItems: "center",
    marginTop: 10,
  },
  finderOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.42)",
    justifyContent: "flex-end",
  },
  fullScreenOverlay: {
    flex: 1,
    backgroundColor: DS.card,
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  finderSheet: {
    backgroundColor: DS.card,
    borderTopLeftRadius: RADIUS.xxl,
    borderTopRightRadius: RADIUS.xxl,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 18,
  },
  finderHandle: {
    width: 42,
    height: 4,
    borderRadius: RADIUS.pill,
    backgroundColor: DS.borderStrong,
    alignSelf: "center",
    marginBottom: 18,
  },
  finderHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  finderTitle: {
    ...TYPO.h5,
    color: DS.textPrimary,
  },
  finderTabs: {
    flexDirection: "row",
    gap: 12,
    marginBottom: 22,
  },
  finderTab: {
    flex: 1,
    minHeight: 56,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: DS.border,
    backgroundColor: DS.card,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
  },
  finderTabActive: {
    backgroundColor: DS.primary,
    borderColor: DS.primary,
  },
  finderTabText: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },
  finderTabTextActive: {
    color: DS.white,
  },
  inputLabel: {
    ...TYPO.s1,
    color: DS.textPrimary,
    marginBottom: 10,
    marginTop: 14,
  },
  consumerInput: {
    ...TYPO.s1,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    padding: 18,
    color: DS.textPrimary,
    backgroundColor: DS.card,
    marginBottom: 18,
  },
  findCustomerButton: {
    minHeight: 56,
    borderRadius: RADIUS.lg,
    backgroundColor: DS.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    paddingHorizontal: 16,
    gap: 12,
  },
  findCustomerButtonDisabled: {
    backgroundColor: PALETTE.primary200,
  },
  findCustomerButtonText: {
    ...TYPO.s1,
    color: DS.white,
  },
  cameraBlock: {
    marginTop: -4,
  },
  cameraPreview: {
    height: 330,
    borderRadius: RADIUS.md,
    overflow: "hidden",
    backgroundColor: DS.grey900,
  },
  scanFrame: {
    position: "absolute",
    left: "18%",
    right: "18%",
    top: 28,
    bottom: 86,
  },
  corner: {
    position: "absolute",
    width: 74,
    height: 74,
    borderColor: DS.white,
  },
  cornerTopLeft: {
    left: 0,
    top: 0,
    borderLeftWidth: 6,
    borderTopWidth: 6,
  },
  cornerTopRight: {
    right: 0,
    top: 0,
    borderRightWidth: 6,
    borderTopWidth: 6,
  },
  cornerBottomLeft: {
    left: 0,
    bottom: 0,
    borderLeftWidth: 6,
    borderBottomWidth: 6,
  },
  cornerBottomRight: {
    right: 0,
    bottom: 0,
    borderRightWidth: 6,
    borderBottomWidth: 6,
  },
  scanHelp: {
    ...TYPO.b3,
    textAlign: "center",
    color: DS.textSecondary,
    marginTop: 18,
  },
  scanOverlayStatus: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    backgroundColor: "rgba(17, 24, 39, 0.85)",
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  scanAgainButton: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    backgroundColor: DS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  scanOverlayStatusText: {
    ...TYPO.b2,
    color: DS.white,
    fontWeight: "600",
  },
  permissionBox: {
    height: 360,
    borderRadius: RADIUS.lg,
    backgroundColor: DS.surface,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  permissionTitle: {
    ...TYPO.s1,
    color: DS.textPrimary,
    marginBottom: 8,
  },
  permissionText: {
    ...TYPO.b3,
    color: DS.textSecondary,
    textAlign: "center",
  },
  permissionButton: {
    marginTop: 18,
    backgroundColor: DS.primary,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
  },
  permissionButtonText: {
    ...TYPO.b4,
    color: DS.white,
  },

  batchSheet: {
    flex: 1,
    backgroundColor: DS.card,
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 24,
  },
  batchHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  batchTitle: {
    ...TYPO.h5,
    flex: 1,
    marginLeft: 18,
    color: DS.textPrimary,
  },
  batchCustomerBox: {
    backgroundColor: DS.surface,
    borderRadius: RADIUS.lg,
    padding: 18,
    marginBottom: 18,
  },
  batchCustomerName: {
    ...TYPO.s1,
    color: DS.textPrimary,
    marginBottom: 6,
  },
  batchCustomerMeta: {
    ...TYPO.b3,
    color: DS.textSecondary,
  },
  pendingBookingHint: {
    ...TYPO.b3,
    color: DS.primary,
    fontWeight: "600",
    marginTop: 2,
  },
  bookingDetailsCard: {
    marginTop: 10,
    backgroundColor: DS.card,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    padding: 10,
    gap: 3,
  },
  bookingDetailsTitle: {
    ...TYPO.b3,
    fontWeight: "700",
    color: DS.primary,
    marginBottom: 2,
  },
  bookingDetailLine: {
    ...TYPO.b3,
    color: DS.textSecondary,
  },
  bookingDetailStrong: {
    fontWeight: "700",
    color: DS.textPrimary,
  },
  batchSubtitle: {
    ...TYPO.b3,
    color: DS.textSecondary,
    marginBottom: 18,
  },
  batchCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: DS.card,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.lg,
    padding: 16,
    marginBottom: 14,
  },
  batchIconBox: {
    width: 72,
    height: 72,
    borderRadius: RADIUS.lg,
    backgroundColor: DS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 14,
  },
  batchInfoBox: {
    flex: 1,
  },
  batchProductRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  batchProductName: {
    ...TYPO.s1,
    color: DS.textPrimary,
    flexShrink: 1,
  },
  batchTypePill: {
    backgroundColor: DS.grey100,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  batchTypeText: {
    ...TYPO.c2,
    color: DS.textSecondary,
  },
  batchMetaText: {
    ...TYPO.b3,
    color: DS.textSecondary,
    marginTop: 6,
  },
  batchPendingText: {
    ...TYPO.b3,
    color: DS.textSecondary,
    marginTop: 4,
  },
  batchInStockText: {
    ...TYPO.b3,
    color: PALETTE.green600,
    marginTop: 4,
  },
  skipBatchButton: {
    minHeight: 56,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: DS.border,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    marginTop: 8,
  },
  skipBatchText: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },

  confirmSaleSheet: {
    flex: 1,
    backgroundColor: DS.card,
    width: "100%",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 18,
  },
  confirmSaleKeyboardArea: {
    flex: 1,
  },
  confirmSaleScroll: {
    flex: 1,
  },
  confirmSaleScrollContent: {
    flexGrow: 1,
    paddingBottom: 100,
  },
  customerPreviewBox: {
    backgroundColor: DS.surface,
    borderRadius: RADIUS.lg,
    padding: 18,
    marginBottom: 18,
  },
  customerPreviewName: {
    ...TYPO.s1,
    color: DS.textPrimary,
    marginBottom: 10,
  },
  customerAddressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 6,
  },
  customerPreviewAddress: {
    ...TYPO.b3,
    color: DS.textSecondary,
    flex: 1,
  },
  customerPreviewMeta: {
    ...TYPO.b3,
    color: DS.textSecondary,
  },
  paymentRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 24,
  },
  paymentButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: DS.card,
    padding: 15,
  },
  paymentButtonActive: {
    backgroundColor: DS.primary,
    borderColor: DS.primary,
  },
  paymentButtonText: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },
  paymentButtonTextActive: {
    color: DS.white,
  },
  amountInput: {
    ...TYPO.s1,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 20,
    color: DS.textPrimary,
    marginBottom: 24,
    padding: 16,
  },
  saleTotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 2,
    marginTop: -12,
    marginBottom: 24,
  },
  saleTaxRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 2,
    marginTop: -14,
    marginBottom: 14,
  },
  saleTotalLabel: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },
  saleTotalValue: {
    ...TYPO.s1,
    color: DS.primary,
    fontWeight: "700",
  },
  saleTaxLabel: {
    ...TYPO.b3,
    color: DS.textSecondary,
  },
  saleTaxValue: {
    ...TYPO.b3,
    color: DS.textSecondary,
  },
  emptyCounterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 18,
  },
  emptyCounterButton: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    backgroundColor: DS.surface,
    borderWidth: 1,
    borderColor: DS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyCounterButtonDisabled: {
    opacity: 0.4,
  },
  stockAvailableText: {
    ...TYPO.b4,
    color: PALETTE.green600,
    marginTop: -10,
    marginBottom: 16,
  },
  emptyCounterText: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },
  emptyCounterValueBox: {
    flex: 1,
    height: 44,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: DS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyCounterValue: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },
  otpHelp: {
    ...TYPO.b3,
    color: DS.textSecondary,
    marginTop: -6,
    marginBottom: 12,
  },
  otpInput: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "600",
    alignSelf: "center",
    width: "100%",
    maxWidth: 300,
    minHeight: 60,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderWidth: 2,
    borderColor: DS.primary,
    borderRadius: RADIUS.md,
    backgroundColor: "#F5F8FF",
    textAlign: "center",
    letterSpacing: 9,
    color: DS.textPrimary,
    marginBottom: 20,
  },
  verifyButton: {
    minHeight: 56,
    borderRadius: RADIUS.lg,
    backgroundColor: DS.buttonGreen,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    padding: 12,
  },
  verifyButtonDisabled: {
    backgroundColor: PALETTE.green100,
  },
  verifyButtonText: {
    ...TYPO.s1,
    color: DS.white,
  },
  actionRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 8,
  },
  skipAndSaveButton: {
    flex: 1,
    minHeight: 56,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: DS.border,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: DS.card,
  },
  skipAndSaveText: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },
  verifyButtonHalf: {
    flex: 1,
    minHeight: 56,
    borderRadius: RADIUS.lg,
    backgroundColor: DS.buttonGreen,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 12,
  },
  emptyCounterValueBoxError: {
    borderColor: DS.red,
    backgroundColor: DS.redSoft,
  },
  emptyCounterValueError: {
    color: DS.red,
  },
  emptyMismatchText: {
    ...TYPO.b4,
    color: DS.red,
    marginTop: -18,
    marginBottom: 20,
  },

  // Sale / Return toggle + return form
  txnToggleWrap: {
    flexDirection: "row",
    backgroundColor: DS.grey100,
    borderRadius: RADIUS.md,
    padding: 4,
    marginBottom: 18,
  },
  txnToggleTab: {
    flex: 1,
    height: 42,
    borderRadius: RADIUS.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  txnToggleTabActive: {
    backgroundColor: DS.primary,
  },
  txnToggleTabDisabled: {
    opacity: 0.45,
  },
  txnToggleText: {
    ...TYPO.s2,
    color: DS.textSecondary,
  },
  txnToggleTextActive: {
    color: DS.white,
  },
  txnToggleTextDisabled: {
    color: DS.textTertiary,
  },
  customerNameBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 4,
    flexWrap: "wrap",
  },
  customerTypePill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  newCustomerTypePill: {
    backgroundColor: "#FEF3C7",
  },
  existingCustomerTypePill: {
    backgroundColor: "#DBEAFE",
  },
  customerTypePillText: {
    ...TYPO.c2,
    fontWeight: "700",
  },
  newCustomerTypePillText: {
    color: "#92400E",
  },
  existingCustomerTypePillText: {
    color: "#1E40AF",
  },
  newCustomerNoticeBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: RADIUS.md,
    padding: 12,
    marginBottom: 16,
  },
  newCustomerNoticeText: {
    ...TYPO.b3,
    color: "#92400E",
    flex: 1,
  },
  returnScrollContent: {
    paddingBottom: 24,
  },
  returnLabel: {
    ...TYPO.s1,
    color: DS.textPrimary,
    marginBottom: 10,
    marginTop: 14,
  },
  returnCategoryRow: {
    flexDirection: "row",
    gap: 10,
  },
  returnCategoryButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: DS.card,
    paddingVertical: 14,
  },
  returnCategoryButtonActive: {
    backgroundColor: DS.primary,
    borderColor: DS.primary,
  },
  returnCategoryText: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },
  returnCategoryTextActive: {
    color: DS.white,
  },
  returnInlineLoader: {
    paddingVertical: 20,
    alignItems: "center",
  },
  returnProductCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: DS.card,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    padding: 14,
    marginBottom: 10,
  },
  returnProductCardActive: {
    borderColor: DS.primary,
    backgroundColor: DS.primarySoft,
  },
  returnProductInfo: {
    flex: 1,
  },
  returnProductName: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },
  returnProductMeta: {
    ...TYPO.b3,
    color: DS.textSecondary,
    marginTop: 2,
  },
  returnReasonWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  returnReasonButton: {
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: DS.card,
  },
  returnReasonButtonActive: {
    backgroundColor: DS.primary,
    borderColor: DS.primary,
  },
  returnReasonText: {
    ...TYPO.b3,
    color: DS.textPrimary,
  },
  returnReasonTextActive: {
    color: DS.white,
  },
});
