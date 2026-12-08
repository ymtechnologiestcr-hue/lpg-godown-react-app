import { Ionicons } from '@expo/vector-icons';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { DS, TYPO, RADIUS, PALETTE } from '../../constants/designSystem';

type Props = {
  name: string;
  consumerNumber?: string | null;
  customerType?: 'NEW' | 'EXISTING';
  address: string;
  type: string;
  qty: number;
  status: 'Delivered' | 'Pending' | 'Cancelled';
  showMarkDelivered?: boolean;
  onMarkDelivered?: () => void;
  loading?: boolean;
  isOfflinePending?: boolean;
};

export default function DeliveryCard({
  name,
  consumerNumber,
  customerType,
  address,
  type,
  qty,
  status,
  showMarkDelivered = false,
  onMarkDelivered,
  loading = false,
  isOfflinePending = false,
}: Props) {
  const isDelivered = status === 'Delivered';
  const isCancelled = status === 'Cancelled';

  return (
    <View style={styles.card}>
      <View style={styles.rowTop}>
        <View style={styles.infoWrap}>
          <View style={styles.nameRow}>
            <Text style={styles.name}>{name}</Text>
            {customerType === 'NEW' ? (
              <View style={styles.newCustomerPill}>
                <Text style={styles.newCustomerPillText}>New</Text>
              </View>
            ) : null}
          </View>

          {consumerNumber ? (
            <View style={styles.consumerNumberRow}>
              <Text style={styles.consumerNumberText}>Consumer No: {consumerNumber}</Text>
            </View>
          ) : null}

          <View style={styles.addressRow}>
            <Ionicons name="location-outline" size={14} color={DS.textSecondary} />
            <Text style={styles.address}>{address}</Text>
          </View>

          <Text style={styles.qty}>
            {type} · Qty: {qty}
          </Text>
        </View>

        {isOfflinePending ? (
          <View style={[styles.badge, styles.offlineBadge]}>
            <Ionicons name="cloud-upload-outline" size={12} color={PALETTE.yellow700} style={{ marginRight: 4 }} />
            <Text style={[styles.badgeText, styles.offlineText]}>
              Pending Sync
            </Text>
          </View>
        ) : (
          <View
            style={[
              styles.badge,
              isDelivered
                ? styles.deliveredBadge
                : isCancelled
                ? styles.cancelledBadge
                : styles.pendingBadge,
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                isDelivered
                  ? styles.deliveredText
                  : isCancelled
                  ? styles.cancelledText
                  : styles.pendingText,
              ]}
            >
              {status}
            </Text>
          </View>
        )}
      </View>

      {showMarkDelivered && (
        <TouchableOpacity
          style={[styles.button, loading && styles.disabledButton]}
          onPress={onMarkDelivered}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color={DS.white} />
          ) : (
            <>
              <Ionicons name="checkmark" size={18} color={DS.white} />
              <Text style={styles.buttonText}>Mark Delivered</Text>
            </>
          )}
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: DS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: DS.border,
    padding: 16,
    marginBottom: 14,
  },
  rowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  infoWrap: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
    flexWrap: 'wrap',
  },
  name: {
    ...TYPO.s1,
    color: DS.textPrimary,
  },
  newCustomerPill: {
    backgroundColor: '#FEF3C7',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  newCustomerPillText: {
    ...TYPO.c2,
    color: '#92400E',
    fontWeight: '700',
  },
  consumerNumberRow: {
    marginBottom: 6,
  },
  consumerNumberText: {
    ...TYPO.b3,
    color: PALETTE.blue600,
    fontWeight: '500',
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  address: {
    ...TYPO.b3,
    color: DS.textSecondary,
    marginLeft: 4,
    flexShrink: 1,
  },
  qty: {
    ...TYPO.b3,
    color: DS.textSecondary,
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    alignSelf: 'flex-start',
  },
  deliveredBadge: {
    backgroundColor: DS.greenSoft,
  },
  offlineBadge: {
    backgroundColor: PALETTE.yellow50,
    borderWidth: 1,
    borderColor: PALETTE.yellow100,
    flexDirection: 'row',
    alignItems: 'center',
  },
  pendingBadge: {
    backgroundColor: DS.orangeSoft,
  },
  cancelledBadge: {
    backgroundColor: DS.redSoft,
  },
  badgeText: {
    ...TYPO.c2,
  },
  deliveredText: {
    color: PALETTE.green600,
  },
  offlineText: {
    color: PALETTE.yellow700,
    fontWeight: '600',
  },
  pendingText: {
    color: DS.orangeText,
  },
  cancelledText: {
    color: DS.red,
  },
  button: {
    marginTop: 14,
    backgroundColor: DS.buttonGreen,
    borderRadius: RADIUS.md,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  disabledButton: {
    opacity: 0.7,
  },
  buttonText: {
    ...TYPO.s2,
    color: DS.white,
  },
});