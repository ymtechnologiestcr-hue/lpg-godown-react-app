import { Ionicons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as MediaLibrary from "expo-media-library";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  DeviceEventEmitter,
  Image,
  Platform,
  Share,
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
  RADIUS,
  TYPO,
  WEIGHT,
} from "../../constants/designSystem";
import { useDateRange } from "../../context/DateRangeContext";
import { API_BASE_URL } from "../../services/api";
import {
  approveStockInLoad,
  getStockInLoadDetail,
} from "../../services/godownService";
import { getCachedAuthToken } from "../../services/storage/appStorageCache";
import { resolveMediaUrl } from "../../utils/mediaUrl";

const getDownloadFileName = (url: string, fallbackName: string) => {
  const cleanUrl = url.split("?")[0];
  const lastSegment = cleanUrl.split("/").pop();
  if (!lastSegment) return fallbackName;
  if (!lastSegment.includes(".")) return fallbackName;

  try {
    return decodeURIComponent(lastSegment);
  } catch {
    return lastSegment;
  }
};

const triggerWebBlobDownload = (blob: Blob, fileName: string) => {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
};

const isSupportedInvoiceMimeType = (contentType: string) => {
  if (!contentType) return true;
  const normalized = contentType.toLowerCase();
  return (
    normalized.startsWith("image/") ||
    normalized.includes("application/pdf") ||
    normalized.includes("application/octet-stream")
  );
};

export default function GodownLoadDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { rangeKey } = useDateRange();
  const [loadData, setLoadData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [approving, setApproving] = useState(false);
  const [failedInvoicePreviewUrl, setFailedInvoicePreviewUrl] = useState<
    string | null
  >(null);
  // Req 9: Optional SQC Inspection details captured during Approve Purchase Load
  const [sqcOpen, setSqcOpen] = useState(false);
  const [sqcDrawnBy, setSqcDrawnBy] = useState("");
  const [sqcSerialNumber, setSqcSerialNumber] = useState("");
  const [sqcTestDate, setSqcTestDate] = useState("");
  const [sqcPresenceOfSeal, setSqcPresenceOfSeal] = useState<"YES" | "NO">("YES");
  const [sqcBungLeak, setSqcBungLeak] = useState<"NO" | "YES">("NO");
  const [sqcBodyLeak, setSqcBodyLeak] = useState<"NO" | "YES">("NO");
  const [sqcGrossWeight, setSqcGrossWeight] = useState("");
  const [sqcTareWeight, setSqcTareWeight] = useState("");
  const [sqcRemarks, setSqcRemarks] = useState("");

  const fetchLoadDetail = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      const data = await getStockInLoadDetail(id);
      setLoadData(data);
    } catch (error) {
      console.log("Stock in detail error:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  const onRefresh = useCallback(() => {
    void fetchLoadDetail(true);
  }, [fetchLoadDetail]);

  useEffect(() => {
    fetchLoadDetail();
  }, [fetchLoadDetail]);

  useEffect(() => {
    fetchLoadDetail();
  }, [rangeKey, fetchLoadDetail]);

  const invoiceImageUrl = resolveMediaUrl(loadData?.invoiceImageUrl);

  useEffect(() => {
    setFailedInvoicePreviewUrl(null);
  }, [invoiceImageUrl]);

  const isTripActive = Boolean(
    loadData?.isTripActive ||
      (loadData?.tripId &&
        (loadData?.tripStatus === "IN_PROGRESS" || !loadData?.tripEndedAt))
  );
  const isApproved = loadData?.status === "APPROVED";
  const canApprove = Boolean(
    loadData?.canApprove ??
      (!isTripActive &&
        !isApproved &&
        (loadData?.status === "WAITING_APPROVAL" ||
          loadData?.rawStatus === "PENDING"))
  );

  const handleApprove = async () => {
    if (!canApprove || isApproved || isTripActive) {
      if (isTripActive) {
        Alert.alert(
          "Trip In Progress",
          "Approval is not available while the purchase trip is active. The purchase driver must complete End Trip first."
        );
      }
      return;
    }

    try {
      setApproving(true);
      const hasSqcInput = Boolean(
        sqcSerialNumber.trim() ||
          sqcDrawnBy.trim() ||
          sqcGrossWeight.trim() ||
          sqcTareWeight.trim() ||
          sqcRemarks.trim()
      );
      const grossNum = sqcGrossWeight.trim() ? Number(sqcGrossWeight.trim()) : null;
      const tareNum = sqcTareWeight.trim() ? Number(sqcTareWeight.trim()) : null;
      const netNum =
        grossNum !== null && tareNum !== null && !Number.isNaN(grossNum) && !Number.isNaN(tareNum)
          ? Math.round((grossNum - tareNum) * 100) / 100
          : null;

      await approveStockInLoad(
        id,
        hasSqcInput
          ? {
              sqcEntries: [
                {
                  truck_no: loadData?.vehicle && loadData.vehicle !== "N/A" ? loadData.vehicle : null,
                  invoice_no: loadData?.invoice || null,
                  invoice_date: loadData?.date ? String(loadData.date).slice(0, 10) : null,
                  quantity: Number(loadData?.qty || 0),
                  drawn_by: sqcDrawnBy.trim() || null,
                  serial_number: sqcSerialNumber.trim() || null,
                  test_date: sqcTestDate.trim() || null,
                  presence_of_seal: sqcPresenceOfSeal,
                  bung_leak: sqcBungLeak,
                  body_leak: sqcBodyLeak,
                  gross_weight: grossNum,
                  tare_weight: tareNum,
                  net_weight: netNum,
                  remarks: sqcRemarks.trim() || null,
                },
              ],
            }
          : undefined
      );
      DeviceEventEmitter.emit("STOCK_IN_APPROVED", Number(id));
      router.back();
    } catch (error: any) {
      console.log("Approve stock in error:", error);
      const msg =
        error?.response?.data?.message ||
        "Failed to approve stock. Please try again.";
      Alert.alert("Approval Failed", msg);
    } finally {
      setApproving(false);
    }
  };

  if (loading) {
    return (
      <ScreenContainer>
        <AppHeader />
        <View style={styles.loaderBox}>
          <ActivityIndicator color={DS.primary} />
        </View>
      </ScreenContainer>
    );
  }

  if (!loadData) {
    return (
      <ScreenContainer refreshing={refreshing} onRefresh={onRefresh}>
        <AppHeader />
        <View style={styles.content}>
          <Text>No load data found</Text>
        </View>
      </ScreenContainer>
    );
  }

  const handleDownloadInvoice = async () => {
    if (!invoiceImageUrl) {
      Alert.alert("Download unavailable", "Invoice photo is not available.");
      return;
    }

    const fallbackName = `invoice-${loadData.invoice || id}.jpg`;
    const fileName = getDownloadFileName(invoiceImageUrl, fallbackName);

    try {
      if (Platform.OS === "web") {
        // Prefer direct Vercel Blob fetch when CORS allows it, then fall back to
        // our authenticated backend attachment proxy so download always succeeds.
        const token = await getCachedAuthToken();
        const proxyUrl = `${API_BASE_URL}/upload/download?url=${encodeURIComponent(invoiceImageUrl)}&filename=${encodeURIComponent(fileName)}`;
        const candidates: Array<{ url: string; init?: RequestInit }> = [
          { url: invoiceImageUrl },
          {
            url: proxyUrl,
            init: token
              ? { headers: { Authorization: `Bearer ${token}` } }
              : undefined,
          },
        ];

        for (const candidate of candidates) {
          try {
            const response = await fetch(candidate.url, candidate.init);
            if (!response.ok) {
              continue;
            }
            const blob = await response.blob();
            const contentType = response.headers.get("content-type") || "";
            if (!isSupportedInvoiceMimeType(contentType) || !blob.size) {
              continue;
            }
            triggerWebBlobDownload(blob, fileName);
            return;
          } catch {
            // Try next candidate cleanly.
          }
        }

        if (typeof window !== "undefined") {
          window.open(invoiceImageUrl, "_blank", "noopener,noreferrer");
          return;
        }
        throw new Error("Could not fetch invoice photo for download");
      }

      // Native mobile download: fetch via direct URL or authenticated proxy into local cache,
      // then save directly to MediaLibrary (Photos/Downloads) with StorageAccessFramework / Share fallback.
      const targetDir = FileSystem.documentDirectory ?? FileSystem.cacheDirectory ?? "";
      const localUri = `${targetDir}${fileName}`;
      const token = await getCachedAuthToken();
      const proxyUrl = `${API_BASE_URL}/upload/download?url=${encodeURIComponent(invoiceImageUrl)}&filename=${encodeURIComponent(fileName)}`;

      let downloadedUri: string | null = null;
      const nativeCandidates: Array<{ uri: string; headers?: Record<string, string> }> = [
        { uri: invoiceImageUrl },
        {
          uri: proxyUrl,
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        },
      ];

      for (const candidate of nativeCandidates) {
        try {
          const result = await FileSystem.downloadAsync(candidate.uri, localUri, {
            headers: candidate.headers,
          });
          if (result.status >= 200 && result.status < 300) {
            downloadedUri = result.uri;
            break;
          }
        } catch {
          // Try next source
        }
      }

      if (!downloadedUri) {
        throw new Error("Could not download invoice image");
      }

      const ext = (fileName.split(".").pop() || "jpg").toLowerCase();
      const isImageFile = ["jpg", "jpeg", "png", "webp", "heic"].includes(ext);

      if (isImageFile) {
        try {
          const perm = await MediaLibrary.requestPermissionsAsync(true);
          if (perm.granted) {
            await MediaLibrary.saveToLibraryAsync(downloadedUri);
            Alert.alert("Downloaded", "Invoice image has been saved to your device Gallery / Downloads.");
            return;
          }
        } catch {
          // Fall through to SAF / Share fallback
        }
      }

      if (Platform.OS === "android" && FileSystem.StorageAccessFramework) {
        try {
          const safPerm =
            await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
          if (safPerm.granted) {
            const base64 = await FileSystem.readAsStringAsync(downloadedUri, {
              encoding: FileSystem.EncodingType.Base64,
            });
            const mime =
              ext === "png"
                ? "image/png"
                : ext === "pdf"
                ? "application/pdf"
                : "image/jpeg";
            const destUri =
              await FileSystem.StorageAccessFramework.createFileAsync(
                safPerm.directoryUri,
                fileName,
                mime,
              );
            await FileSystem.writeAsStringAsync(destUri, base64, {
              encoding: FileSystem.EncodingType.Base64,
            });
            Alert.alert("Downloaded", "Invoice file saved to the selected folder.");
            return;
          }
        } catch {
          // Fall through to Share fallback
        }
      }

      await Share.share({
        url: downloadedUri,
        title: fileName,
      });
    } catch (error) {
      console.log("Invoice download error:", error);
      Alert.alert(
        "Download failed",
        "Could not download the invoice photo. Please try again.",
      );
    }
  };

  return (
    <ScreenContainer refreshing={refreshing} onRefresh={onRefresh}>
      <AppHeader />

      <View style={styles.content}>
        <View style={styles.pageHeader}>
          <TouchableOpacity onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={23} color={DS.textPrimary} />
          </TouchableOpacity>

          <View style={styles.titleBox}>
            <Text style={styles.title}>{loadData.load}</Text>
            <Text style={styles.date}>
              {loadData.date
                ? new Date(loadData.date).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })
                : "N/A"}
            </Text>
          </View>

          <View style={styles.totalBox}>
            <Text style={styles.totalValue}>{loadData.qty}</Text>
            <Text style={styles.totalLabel}>CYLINDERS</Text>
          </View>
        </View>

        <View style={styles.infoCard}>
          <InfoRow
            icon="car-outline"
            label="VEHICLE"
            value={loadData.vehicle}
          />
          <InfoRow
            icon="person-outline"
            label="DRIVER"
            value={loadData.driver}
          />
          {loadData.depot ? (
            <InfoRow icon="cube-outline" label="DEPOT" value={loadData.depot} />
          ) : null}
          {loadData.tripId ? (
            <InfoRow
              icon="navigate-outline"
              label="TRIP"
              value={`#${loadData.tripNumber ?? loadData.tripId} (${
                isTripActive ? "IN PROGRESS" : "COMPLETED"
              })`}
            />
          ) : null}
        </View>

        {isTripActive && (
          <View style={styles.tripAlertBanner}>
            <Ionicons name="time-outline" size={20} color={DS.orangeText} />
            <View style={styles.tripAlertTextContainer}>
              <Text style={styles.tripAlertTitle}>
                Purchase Trip #{loadData.tripNumber ?? loadData.tripId} In Progress
              </Text>
              <Text style={styles.tripAlertDesc}>
                Stock approval is disabled while the trip is active. The purchase driver must complete End Trip before stock can be approved.
              </Text>
            </View>
          </View>
        )}

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>ITEM-WISE STOCK</Text>
        </View>

        <View style={styles.tableCard}>
          <View style={styles.tableHead}>
            <Text style={styles.tableHeadText}>ITEM</Text>
            <Text style={styles.tableHeadText}>QTY</Text>
          </View>

          {loadData.items?.map((item: any) => (
            <StockRow
              key={item.transaction_id}
              label={item.item}
              value={item.quantity}
            />
          ))}

          <View style={styles.totalRow}>
            <Text style={styles.totalRowText}>TOTAL</Text>
            <Text style={styles.totalRowValue}>{loadData.qty}</Text>
          </View>
        </View>

        <Text style={styles.sectionTitleSmall}>INVOICE DETAILS</Text>

        <View style={styles.invoiceCard}>
          <View style={styles.invoiceRow}>
            <View style={styles.invoiceLeft}>
              <Ionicons
                name="document-text-outline"
                size={16}
                color={DS.textSecondary}
              />
              <Text style={styles.invoiceLabel}>Invoice No.</Text>
            </View>
            <Text style={styles.invoiceValue}>{loadData.invoice}</Text>
          </View>

          <View style={styles.invoiceRow}>
            <View style={styles.invoiceLeft}>
              <Ionicons
                name="calendar-outline"
                size={16}
                color={DS.textSecondary}
              />
              <Text style={styles.invoiceLabel}>Invoice Date</Text>
            </View>
            <Text style={styles.invoiceValue}>
              {loadData.date
                ? new Date(loadData.date).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })
                : "N/A"}
            </Text>
          </View>
        </View>

        <View style={styles.photoHeader}>
          <Text style={styles.sectionTitleSmall}>INVOICE PHOTO</Text>

          <TouchableOpacity
            style={[
              styles.downloadPill,
              !invoiceImageUrl && styles.downloadPillDisabled,
            ]}
            onPress={handleDownloadInvoice}
            disabled={!invoiceImageUrl}
          >
            <Ionicons
              name="download-outline"
              size={14}
              color={DS.textPrimary}
            />
            <Text style={styles.downloadText}>DOWNLOAD</Text>
          </TouchableOpacity>
        </View>

        {invoiceImageUrl && failedInvoicePreviewUrl !== invoiceImageUrl ? (
          <Image
            key={invoiceImageUrl}
            source={{ uri: invoiceImageUrl }}
            style={styles.invoiceImage}
            resizeMode="contain"
            onError={() => setFailedInvoicePreviewUrl(invoiceImageUrl)}
          />
        ) : (
          <View style={styles.invoiceEmptyBox}>
            <Ionicons
              name="image-outline"
              size={26}
              color={DS.textSecondary}
            />
            <Text style={styles.invoiceEmptyText}>
              {invoiceImageUrl
                ? "Invoice photo could not be loaded"
                : "Invoice photo not uploaded"}
            </Text>
          </View>
        )}

        {canApprove && !isApproved && !isTripActive && (
          <View style={styles.invoiceCard}>
            <TouchableOpacity
              onPress={() => setSqcOpen((prev) => !prev)}
              style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 4 }}
            >
              <Text style={[styles.sectionTitleSmall, { marginBottom: 0, marginTop: 0 }]}>
                SQC INSPECTION (OPTIONAL)
              </Text>
              <Ionicons name={sqcOpen ? "chevron-up" : "chevron-down"} size={18} color={DS.textSecondary} />
            </TouchableOpacity>
            {sqcOpen && (
              <View style={{ marginTop: 10, gap: 8 }}>
                <TextInput
                  placeholder="Drawn by (Inspector Name)"
                  placeholderTextColor={DS.textTertiary}
                  value={sqcDrawnBy}
                  onChangeText={setSqcDrawnBy}
                  style={{ borderWidth: 1, borderColor: DS.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: DS.textPrimary }}
                />
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TextInput
                    placeholder="Serial Number"
                    placeholderTextColor={DS.textTertiary}
                    value={sqcSerialNumber}
                    onChangeText={setSqcSerialNumber}
                    style={{ flex: 1, borderWidth: 1, borderColor: DS.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: DS.textPrimary }}
                  />
                  <TextInput
                    placeholder="Test Date (YYYY-MM-DD)"
                    placeholderTextColor={DS.textTertiary}
                    value={sqcTestDate}
                    onChangeText={setSqcTestDate}
                    style={{ flex: 1, borderWidth: 1, borderColor: DS.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: DS.textPrimary }}
                  />
                </View>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TextInput
                    placeholder="Gross Wt (kg)"
                    placeholderTextColor={DS.textTertiary}
                    keyboardType="decimal-pad"
                    value={sqcGrossWeight}
                    onChangeText={setSqcGrossWeight}
                    style={{ flex: 1, borderWidth: 1, borderColor: DS.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: DS.textPrimary }}
                  />
                  <TextInput
                    placeholder="Tare Wt (kg)"
                    placeholderTextColor={DS.textTertiary}
                    keyboardType="decimal-pad"
                    value={sqcTareWeight}
                    onChangeText={setSqcTareWeight}
                    style={{ flex: 1, borderWidth: 1, borderColor: DS.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: DS.textPrimary }}
                  />
                </View>
                {sqcGrossWeight.trim() && sqcTareWeight.trim() && !Number.isNaN(Number(sqcGrossWeight) - Number(sqcTareWeight)) ? (
                  <Text style={{ fontSize: 12, color: DS.primary, fontWeight: "600" }}>
                    Calculated Net Weight: {(Number(sqcGrossWeight) - Number(sqcTareWeight)).toFixed(2)} kg
                  </Text>
                ) : null}
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text style={{ fontSize: 12, color: DS.textSecondary, fontWeight: "600" }}>Seal Present:</Text>
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    {(["YES", "NO"] as const).map((v) => (
                      <TouchableOpacity
                        key={v}
                        onPress={() => setSqcPresenceOfSeal(v)}
                        style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, borderWidth: 1, borderColor: sqcPresenceOfSeal === v ? DS.primary : DS.border, backgroundColor: sqcPresenceOfSeal === v ? DS.blueSoft : DS.white }}
                      >
                        <Text style={{ fontSize: 12, color: sqcPresenceOfSeal === v ? DS.primary : DS.textSecondary }}>{v}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text style={{ fontSize: 12, color: DS.textSecondary, fontWeight: "600" }}>Bung Leak:</Text>
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    {(["NO", "YES"] as const).map((v) => (
                      <TouchableOpacity
                        key={v}
                        onPress={() => setSqcBungLeak(v)}
                        style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, borderWidth: 1, borderColor: sqcBungLeak === v ? (v === "YES" ? DS.red : DS.green) : DS.border, backgroundColor: sqcBungLeak === v ? (v === "YES" ? DS.redSoft : DS.greenSoft) : DS.white }}
                      >
                        <Text style={{ fontSize: 12, color: sqcBungLeak === v ? (v === "YES" ? DS.red : DS.green) : DS.textSecondary }}>{v}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text style={{ fontSize: 12, color: DS.textSecondary, fontWeight: "600" }}>Body Leak:</Text>
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    {(["NO", "YES"] as const).map((v) => (
                      <TouchableOpacity
                        key={v}
                        onPress={() => setSqcBodyLeak(v)}
                        style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, borderWidth: 1, borderColor: sqcBodyLeak === v ? (v === "YES" ? DS.red : DS.green) : DS.border, backgroundColor: sqcBodyLeak === v ? (v === "YES" ? DS.redSoft : DS.greenSoft) : DS.white }}
                      >
                        <Text style={{ fontSize: 12, color: sqcBodyLeak === v ? (v === "YES" ? DS.red : DS.green) : DS.textSecondary }}>{v}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <TextInput
                  placeholder="SQC Remarks"
                  placeholderTextColor={DS.textTertiary}
                  value={sqcRemarks}
                  onChangeText={setSqcRemarks}
                  style={{ borderWidth: 1, borderColor: DS.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: DS.textPrimary }}
                />
              </View>
            )}
          </View>
        )}

        <View style={styles.bottomAction}>
          <TouchableOpacity
            style={[
              styles.approveButton,
              isApproved && styles.approveButtonDone,
              (isTripActive || !canApprove) &&
                !isApproved &&
                styles.approveButtonDisabled,
            ]}
            onPress={handleApprove}
            disabled={approving || !canApprove || isApproved || isTripActive}
          >
            <Ionicons
              name={
                isApproved
                  ? "checkmark-done"
                  : isTripActive
                  ? "lock-closed-outline"
                  : "checkmark"
              }
              size={18}
              color={isApproved || canApprove ? DS.white : "#64748B"}
            />
            <Text
              style={[
                styles.approveText,
                (isTripActive || !canApprove) &&
                  !isApproved &&
                  styles.approveTextDisabled,
              ]}
            >
              {isApproved
                ? "Approved"
                : isTripActive
                ? "Trip Active — Waiting for End Trip"
                : !canApprove
                ? "Waiting for submit"
                : approving
                ? "Approving..."
                : `Approve All Stock (${loadData.qty})`}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </ScreenContainer>
  );
}

function InfoRow({ icon, label, value }: any) {
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIcon}>
        <Ionicons name={icon} size={23} color={DS.primary} />
      </View>

      <View>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue}>{value}</Text>
      </View>
    </View>
  );
}

function StockRow({ label, value }: any) {
  return (
    <View style={styles.stockRow}>
      <Text style={styles.stockLabel}>{label}</Text>
      <Text style={styles.stockValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loaderBox: {
    height: 400,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    padding: 16,
    paddingBottom: 24,
  },
  pageHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 18,
  },
  titleBox: {
    flex: 1,
    marginLeft: 18,
  },
  title: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },
  date: {
    ...TYPO.c1,
    color: DS.textSecondary,
    marginTop: 2,
  },
  totalBox: {
    alignItems: "flex-end",
  },
  totalValue: {
    ...TYPO.h5,
    color: DS.textPrimary,
  },
  totalLabel: {
    ...TYPO.c3,
    fontWeight: WEIGHT.semibold,
    color: DS.textSecondary,
    letterSpacing: 0.8,
  },
  infoCard: {
    backgroundColor: DS.card,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.lg,
    padding: 14,
    marginBottom: 18,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 13,
  },
  infoIcon: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.sm,
    backgroundColor: DS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  infoLabel: {
    ...EYEBROW,
    color: DS.textSecondary,
  },
  infoValue: {
    ...TYPO.b4,
    color: DS.textPrimary,
    marginTop: 1,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  sectionTitle: {
    ...EYEBROW,
    color: DS.textSecondary,
    letterSpacing: 0.8,
  },
  sectionTitleSmall: {
    ...EYEBROW,
    color: DS.textSecondary,
    letterSpacing: 0.8,
    marginBottom: 8,
    marginTop: 18,
  },
  tableCard: {
    backgroundColor: DS.card,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    overflow: "hidden",
    marginTop: 8,
  },
  tableHead: {
    backgroundColor: DS.surface,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: DS.border,
  },
  tableHeadText: {
    ...EYEBROW,
    color: DS.textSecondary,
  },
  stockRow: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: DS.divider,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  stockLabel: {
    ...TYPO.b4,
    color: DS.textPrimary,
  },
  stockValue: {
    ...TYPO.s2,
    color: DS.textPrimary,
  },
  totalRow: {
    minHeight: 52,
    backgroundColor: DS.surface,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  totalRowText: {
    ...TYPO.b4,
    fontWeight: WEIGHT.semibold,
    color: DS.textPrimary,
  },
  totalRowValue: {
    ...TYPO.s1,
    color: DS.primary,
  },
  invoiceCard: {
    backgroundColor: DS.card,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    padding: 14,
    gap: 12,
  },
  invoiceRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  invoiceLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  invoiceLabel: {
    ...TYPO.b3,
    color: DS.textSecondary,
  },
  invoiceValue: {
    ...TYPO.b4,
    color: DS.textPrimary,
  },
  photoHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  downloadPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: DS.surface,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  downloadPillDisabled: {
    opacity: 0.55,
  },
  downloadText: {
    ...TYPO.c2,
    color: DS.textPrimary,
  },
  invoiceImage: {
    height: 190,
    borderRadius: RADIUS.sm,
    marginTop: 8,
  },
  invoiceEmptyBox: {
    height: 190,
    borderRadius: RADIUS.sm,
    marginTop: 8,
    borderWidth: 1,
    borderColor: DS.border,
    backgroundColor: DS.surface,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  invoiceEmptyText: {
    ...TYPO.c2,
    color: DS.textSecondary,
  },
  bottomAction: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: DS.border,
  },
  approveButton: {
    height: 52,
    backgroundColor: DS.buttonGreen,
    borderRadius: RADIUS.lg,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  approveButtonDisabled: {
    backgroundColor: "#E2E8F0",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  approveButtonDone: {
    backgroundColor: DS.grey200,
  },
  approveText: {
    ...TYPO.s2,
    color: DS.white,
  },
  approveTextDisabled: {
    color: "#64748B",
    fontWeight: WEIGHT.medium,
  },
  tripAlertBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: RADIUS.md,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  tripAlertTextContainer: {
    flex: 1,
  },
  tripAlertTitle: {
    ...TYPO.s2,
    color: "#92400E",
    fontWeight: WEIGHT.semibold,
  },
  tripAlertDesc: {
    ...TYPO.c1,
    color: "#B45309",
    marginTop: 2,
    lineHeight: 16,
  },
});
