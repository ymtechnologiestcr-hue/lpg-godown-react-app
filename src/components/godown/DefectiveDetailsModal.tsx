import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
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
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const { height: windowHeight } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const fieldOffsetsRef = useRef<Record<string, number>>({});
  const focusedFieldRef = useRef<string | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollToField = (key: string) => {
    focusedFieldRef.current = key;
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      const y = fieldOffsetsRef.current[key];
      if (typeof y === 'number') {
        scrollRef.current?.scrollTo({ y: Math.max(0, y - 12), animated: true });
      }
    }, 120);
  };

  useEffect(() => {
    if (!visible) {
      setKeyboardHeight(0);
      focusedFieldRef.current = null;
      return;
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (event) => {
      setKeyboardHeight(event.endCoordinates?.height ?? 0);
      if (focusedFieldRef.current) {
        scrollToField(focusedFieldRef.current);
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
    };
  }, [visible]);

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

  const isKeyboardOpen = keyboardHeight > 0;
  const topSafeGap = Platform.OS === 'ios' ? 48 : (StatusBar.currentHeight ?? 28) + 8;
  const sheetMaxHeight = isKeyboardOpen
    ? Math.max(220, windowHeight - keyboardHeight - topSafeGap)
    : Math.round(windowHeight * 0.88);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            {
              maxHeight: sheetMaxHeight,
              marginBottom: keyboardHeight,
            },
          ]}
        >
          <View style={[styles.header, isKeyboardOpen && styles.headerCompact]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{title}</Text>
              {!isKeyboardOpen && <Text style={styles.subtitle}>{subtitle}</Text>}
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color={DS.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            ref={scrollRef}
            style={styles.body}
            contentContainerStyle={[
              styles.bodyContent,
              isKeyboardOpen && styles.bodyContentKeyboard,
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator
          >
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

            <View
              style={styles.addRow}
              onLayout={(e) => {
                fieldOffsetsRef.current.addType = e.nativeEvent.layout.y;
              }}
            >
              <TextInput
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
                placeholder="Add new leakage / damage type..."
                placeholderTextColor={DS.textTertiary}
                value={newTypeName}
                onChangeText={setNewTypeName}
                onFocus={() => scrollToField('addType')}
              />
              <TouchableOpacity
                style={[styles.addBtn, (!newTypeName.trim() || addingType) && styles.btnDisabled]}
                disabled={!newTypeName.trim() || addingType}
                onPress={handleAddType}
              >
                <Text style={styles.addBtnText}>{addingType ? '...' : '+ Add'}</Text>
              </TouchableOpacity>
            </View>

            <View
              onLayout={(e) => {
                fieldOffsetsRef.current.serial = e.nativeEvent.layout.y;
              }}
            >
              <Text style={styles.label}>SERIAL NUMBER</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter cylinder serial number"
                placeholderTextColor={DS.textTertiary}
                value={serialNumber}
                onChangeText={setSerialNumber}
                onFocus={() => scrollToField('serial')}
              />
            </View>

            <View
              onLayout={(e) => {
                fieldOffsetsRef.current.weight = e.nativeEvent.layout.y;
              }}
            >
              <Text style={styles.label}>NET WEIGHT (KG)</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. 13.8"
                placeholderTextColor={DS.textTertiary}
                keyboardType="decimal-pad"
                value={netWeight}
                onChangeText={setNetWeight}
                onFocus={() => scrollToField('weight')}
              />
            </View>

            <View
              onLayout={(e) => {
                fieldOffsetsRef.current.notes = e.nativeEvent.layout.y;
              }}
            >
              <Text style={styles.label}>NOTES (OPTIONAL)</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Inspection remarks..."
                placeholderTextColor={DS.textTertiary}
                value={notes}
                onChangeText={setNotes}
                multiline
                onFocus={() => scrollToField('notes')}
              />
            </View>
          </ScrollView>

          <View style={[styles.footer, isKeyboardOpen && styles.footerCompact]}>
            <TouchableOpacity
              style={[styles.cancelBtn, isKeyboardOpen && styles.footerBtnCompact]}
              onPress={onClose}
              disabled={submitting}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.submitBtn,
                isKeyboardOpen && styles.footerBtnCompact,
                submitting && styles.btnDisabled,
              ]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              <Text style={styles.submitText}>{submitting ? 'Saving...' : submitLabel}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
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
  headerCompact: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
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
    flexShrink: 1,
  },
  bodyContent: {
    padding: 16,
    paddingBottom: 20,
  },
  bodyContentKeyboard: {
    paddingTop: 12,
    paddingBottom: 28,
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
  footerCompact: {
    paddingHorizontal: 16,
    paddingVertical: 10,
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
  footerBtnCompact: {
    paddingVertical: 10,
  },
  submitText: {
    ...TYPO.s2,
    color: DS.white,
  },
  btnDisabled: {
    opacity: 0.5,
  },
});
