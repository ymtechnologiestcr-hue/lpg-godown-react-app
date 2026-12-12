import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import {
  Alert,
  DeviceEventEmitter,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { DS, EYEBROW, PALETTE, RADIUS, TYPO, WEIGHT } from '../../constants/designSystem';
import { createPurchaseExpense, uploadSupportingDocument } from '../../services/purchaseService';
import { resolveMediaUrl } from '../../utils/mediaUrl';

export const EXPENSE_CATEGORIES = [
  'Diesel',
  'Vehicle Maintenance',
  'Driver Bata',
  'Food',
  'Toll',
  'Other',
] as const;

export type StagedExpenseInput = {
  category: string;
  amount: number;
  description?: string | null;
  billUri: string | null;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  userId?: number | null;
  tripId?: number | null;
  onStageExpense?: (expense: StagedExpenseInput) => void;
  onExpenseCreated?: () => void;
};

export default function AddPurchaseExpenseModal({
  visible,
  onClose,
  userId,
  tripId,
  onStageExpense,
  onExpenseCreated,
}: Props) {
  const [selectedCategory, setSelectedCategory] = useState<string>('Diesel');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [billUri, setBillUri] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const resetForm = () => {
    setSelectedCategory('Diesel');
    setAmount('');
    setDescription('');
    setBillUri(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handlePickBill = async (source: 'camera' | 'gallery') => {
    try {
      const permission =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        return;
      }

      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });

      if (!result.canceled) {
        setBillUri(result.assets[0]?.uri ?? null);
      }
    } catch (error) {
      console.log('Pick expense bill error:', error);
    }
  };

  const handleSubmit = async () => {
    const numericAmount = Number(amount);
    if (!amount || Number.isNaN(numericAmount) || numericAmount <= 0) {
      Alert.alert('Enter amount', 'Please enter an expense amount greater than 0.');
      return;
    }

    if (onStageExpense) {
      onStageExpense({
        category: selectedCategory,
        amount: numericAmount,
        description: description.trim() || null,
        billUri,
      });
      handleClose();
      return;
    }

    if (!userId) {
      Alert.alert('Unable to add expense', 'User session not found. Please try again.');
      return;
    }

    try {
      setSubmitting(true);
      let uploadedBillUrl: string | null = null;
      if (billUri) {
        try {
          const uploaded = await uploadSupportingDocument(billUri);
          uploadedBillUrl = resolveMediaUrl(uploaded) ?? uploaded;
        } catch {
          Alert.alert('Upload failed', 'Could not upload the bill image. Please try again.');
          return;
        }
      }

      await createPurchaseExpense({
        category: selectedCategory,
        description: description.trim() || null,
        amount: numericAmount,
        createdBy: userId,
        billUrl: uploadedBillUrl,
        tripId: tripId ?? null,
      });

      DeviceEventEmitter.emit('PURCHASE_FLOW_UPDATED');
      onExpenseCreated?.();
      handleClose();
    } catch (error: any) {
      Alert.alert('Error', error?.response?.data?.message || 'Could not record expense.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal animationType="slide" transparent visible={visible} onRequestClose={handleClose}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalSheet}>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Record Expense</Text>

            <Text style={styles.sectionLabel}>CATEGORY</Text>
            <View style={styles.categoryGrid}>
              {EXPENSE_CATEGORIES.map((category) => {
                const active = category === selectedCategory;
                return (
                  <TouchableOpacity
                    key={category}
                    activeOpacity={0.85}
                    style={[styles.categoryChip, active ? styles.categoryChipActive : null]}
                    onPress={() => setSelectedCategory(category)}
                  >
                    <Text style={[styles.categoryChipText, active ? styles.categoryChipTextActive : null]}>
                      {category}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.sectionLabel}>AMOUNT</Text>
            <View style={styles.amountField}>
              <Text style={styles.rupeeMark}>₹</Text>
              <TextInput
                value={amount}
                onChangeText={setAmount}
                placeholder="0"
                placeholderTextColor="#9CA3AF"
                keyboardType="number-pad"
                style={styles.amountInput}
              />
            </View>

            <Text style={styles.sectionLabel}>NOTES (OPTIONAL)</Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="E.g. Highway diesel / Toll plaza"
              placeholderTextColor="#9CA3AF"
              style={styles.notesInput}
            />

            <Text style={styles.sectionLabel}>UPLOAD BILL (OPTIONAL)</Text>
            <View style={styles.uploadCard}>
              {billUri ? (
                <Image source={{ uri: billUri }} style={styles.billPreview} />
              ) : (
                <View style={styles.uploadPlaceholder}>
                  <Ionicons name="camera-outline" size={28} color={DS.textTertiary} />
                  <Text style={styles.uploadHint}>Tap to capture / upload</Text>
                </View>
              )}
            </View>

            <View style={styles.uploadActionRow}>
              <TouchableOpacity style={styles.uploadActionButton} onPress={() => handlePickBill('camera')}>
                <Ionicons name="camera-outline" size={18} color={DS.primary} />
                <Text style={styles.uploadActionText}>Camera</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.uploadActionButton} onPress={() => handlePickBill('gallery')}>
                <Ionicons name="images-outline" size={18} color={DS.primary} />
                <Text style={styles.uploadActionText}>Gallery</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              style={[
                styles.submitButton,
                !amount || Number(amount) <= 0 || submitting ? styles.submitButtonDisabled : null,
              ]}
              disabled={submitting}
              onPress={handleSubmit}
            >
              <Text style={styles.submitButtonText}>
                {submitting ? 'Submitting...' : onStageExpense ? 'Add to Trip' : 'Submit Expense'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.modalCloseButton} onPress={handleClose}>
              <Text style={styles.modalCloseText}>Close</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: DS.card,
    borderTopLeftRadius: RADIUS.xxl,
    borderTopRightRadius: RADIUS.xxl,
    padding: 20,
    maxHeight: '88%',
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: DS.grey200,
    alignSelf: 'center',
    marginBottom: 14,
  },
  modalTitle: {
    ...TYPO.h5,
    color: DS.textPrimary,
    marginBottom: 12,
  },
  sectionLabel: {
    ...EYEBROW,
    color: DS.textTertiary,
    letterSpacing: 0.8,
    marginTop: 14,
    marginBottom: 8,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
    backgroundColor: DS.surface,
    borderWidth: 1,
    borderColor: DS.border,
  },
  categoryChipActive: {
    backgroundColor: DS.primarySoft,
    borderColor: DS.primary,
  },
  categoryChipText: {
    ...TYPO.c1,
    color: DS.textSecondary,
    fontWeight: WEIGHT.medium,
  },
  categoryChipTextActive: {
    color: DS.primary,
    fontWeight: WEIGHT.semibold,
  },
  amountField: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: DS.surface,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    height: 50,
  },
  rupeeMark: {
    ...TYPO.h5,
    color: DS.textPrimary,
    marginRight: 8,
  },
  amountInput: {
    flex: 1,
    fontSize: 24,
    fontWeight: '600',
    includeFontPadding: false,
    paddingVertical: 0,
    textAlignVertical: 'center',
    color: DS.textPrimary,
  },
  notesInput: {
    backgroundColor: DS.surface,
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 0,
    minHeight: 46,
    fontSize: 14,
    includeFontPadding: false,
    textAlignVertical: 'center',
    color: DS.textPrimary,
  },
  uploadCard: {
    height: 120,
    borderRadius: RADIUS.md,
    backgroundColor: DS.surface,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: DS.grey300,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  billPreview: {
    width: '100%',
    height: '100%',
  },
  uploadPlaceholder: {
    alignItems: 'center',
    gap: 6,
  },
  uploadHint: {
    ...TYPO.c1,
    color: DS.textTertiary,
  },
  uploadActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  uploadActionButton: {
    flex: 1,
    height: 42,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: DS.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: DS.surface,
  },
  uploadActionText: {
    ...TYPO.c2,
    color: DS.primary,
  },
  submitButton: {
    marginTop: 18,
    height: 48,
    borderRadius: RADIUS.md,
    backgroundColor: DS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonDisabled: {
    backgroundColor: PALETTE.primary200,
  },
  submitButtonText: {
    ...TYPO.s2,
    color: DS.white,
  },
  modalCloseButton: {
    marginTop: 10,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: {
    ...TYPO.b3,
    color: DS.textSecondary,
  },
});
