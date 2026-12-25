import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { DS, RADIUS, TYPO, WEIGHT } from '../../constants/designSystem';
import {
  createDamageType,
  DamageTypeItem,
  DefectiveDetailsPayload,
  getDamageTypes,
} from '../../services/godownService';

type Props = {
  visible: boolean;
  title?: string;
  subtitle?: string;
  submitLabel?: string;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (details: DefectiveDetailsPayload) => void | Promise<void>;
};

export default function DefectiveDetailsModal({
  visible,
  title = 'Accept Defective Cylinder',
  subtitle = 'Select damage/leakage type and capture cylinder identification details.',
  submitLabel = 'Accept Defective',
  submitting = false,
  onClose,
  onConfirm,
}: Props) {
  const [damageTypes, setDamageTypes] = useState<DamageTypeItem[]>([]);
  const [loadingTypes, setLoadingTypes] = useState(false);
  const [selectedType, setSelectedType] = useState('');
  const [newTypeName, setNewTypeName] = useState('');
  const [addingType, setAddingType] = useState(false);
  const [serialNumber, setSerialNumber] = useState('');
  const [netWeight, setNetWeight] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!visible) return;
    let active = true;
    const load = async () => {
      try {
        setLoadingTypes(true);
        const list = await getDamageTypes();
        if (!active) return;
        setDamageTypes(list);
        if (list.length > 0 && !selectedType) {
          setSelectedType(list[0].name);
        }
      } catch {
        // leave empty list if offline
      } finally {
        if (active) setLoadingTypes(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [visible]);

  const handleAddType = async () => {
    const trimmed = newTypeName.trim();
    if (!trimmed) return;
    try {
      setAddingType(true);
      const created = await createDamageType(trimmed);
      const nextName = created?.name || trimmed;
      setDamageTypes((prev) => {
        if (prev.some((t) => t.name.toLowerCase() === nextName.toLowerCase())) return prev;
        return [...prev, { id: created?.id || Date.now(), name: nextName }];
      });
      setSelectedType(nextName);
      setNewTypeName('');
    } catch (error: any) {
      Alert.alert('Error', error?.response?.data?.message || 'Could not add damage type.');
    } finally {
      setAddingType(false);
    }
  };

  const handleSubmit = () => {
    if (!selectedType.trim()) {
      Alert.alert('Required', 'Please select or add a Type of Damage / Leakage.');
      return;
    }
    const parsedWeight = netWeight.trim() ? Number(netWeight.trim()) : null;
    if (netWeight.trim() && (Number.isNaN(parsedWeight) || (parsedWeight ?? 0) < 0)) {
      Alert.alert('Invalid Weight', 'Please enter a valid Net Weight (kg).');
      return;
    }
    void onConfirm({
      damage_type: selectedType.trim(),
      serial_number: serialNumber.trim() || null,
      net_weight: parsedWeight,
      notes: notes.trim() || null,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.subtitle}>{subtitle}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={DS.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>TYPE OF DAMAGE / LEAKAGE *</Text>
            {loadingTypes ? (
              <ActivityIndicator color={DS.primary} style={{ marginVertical: 10 }} />
            ) : (
              <View style={styles.chipWrap}>
                {damageTypes.map((item) => {
                  const active = selectedType === item.name;
                  return (
                    <TouchableOpacity
                      key={`${item.id}-${item.name}`}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setSelectedType(item.name)}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {item.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <View style={styles.addRow}>
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                placeholder="Add new leakage / damage type..."
                placeholderTextColor={DS.textTertiary}
                value={newTypeName}
                onChangeText={setNewTypeName}
              />
              <TouchableOpacity
                style={[styles.addBtn, (!newTypeName.trim() || addingType) && styles.btnDisabled]}
                disabled={!newTypeName.trim() || addingType}
                onPress={handleAddType}
              >
                <Text style={styles.addBtnText}>{addingType ? '...' : '+ Add'}</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>SERIAL NUMBER</Text>
            <TextInput
              style={styles.input}
              placeholder="Enter cylinder serial number"
              placeholderTextColor={DS.textTertiary}
              value={serialNumber}
              onChangeText={setSerialNumber}
            />

            <Text style={styles.label}>NET WEIGHT (KG)</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. 13.8"
              placeholderTextColor={DS.textTertiary}
              keyboardType="decimal-pad"
              value={netWeight}
              onChangeText={setNetWeight}
            />

            <Text style={styles.label}>NOTES (OPTIONAL)</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Inspection remarks..."
              placeholderTextColor={DS.textTertiary}
              value={notes}
              onChangeText={setNotes}
              multiline
            />
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={submitting}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.submitBtn, submitting && styles.btnDisabled]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              <Text style={styles.submitText}>{submitting ? 'Saving...' : submitLabel}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '88%',
    backgroundColor: DS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
  },
  header: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: DS.border,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  title: {
    ...TYPO.h5,
    color: DS.textPrimary,
  },
  subtitle: {
    ...TYPO.c1,
    color: DS.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: DS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 16,
  },
  label: {
    ...TYPO.c2,
    fontWeight: WEIGHT.bold,
    color: DS.textSecondary,
    marginBottom: 8,
    marginTop: 6,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: DS.border,
    backgroundColor: DS.surface,
  },
  chipActive: {
    borderColor: DS.red,
    backgroundColor: DS.redSoft,
  },
  chipText: {
    ...TYPO.c1,
    color: DS.textPrimary,
  },
  chipTextActive: {
    color: DS.red,
    fontWeight: WEIGHT.semibold,
  },
  addRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    marginBottom: 12,
  },
  addBtn: {
    backgroundColor: DS.primary,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: RADIUS.md,
  },
  addBtnText: {
    ...TYPO.c2,
    color: DS.white,
    fontWeight: WEIGHT.bold,
  },
  input: {
    borderWidth: 1,
    borderColor: DS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: DS.white,
    color: DS.textPrimary,
    marginBottom: 10,
  },
  textArea: {
    minHeight: 68,
    textAlignVertical: 'top',
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: DS.border,
    flexDirection: 'row',
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: DS.border,
    alignItems: 'center',
  },
  cancelText: {
    ...TYPO.s2,
    color: DS.textSecondary,
  },
  submitBtn: {
    flex: 1.5,
    paddingVertical: 13,
    borderRadius: RADIUS.md,
    backgroundColor: DS.red,
    alignItems: 'center',
  },
  submitText: {
    ...TYPO.s2,
    color: DS.white,
  },
  btnDisabled: {
    opacity: 0.5,
  },
});
