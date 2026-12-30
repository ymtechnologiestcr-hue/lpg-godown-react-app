import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import AppHeader from '../../components/common/AppHeader';
import ScreenContainer from '../../components/common/ScreenContainer';
import { DS, TYPO } from '../../constants/designSystem';
import { useDateRange } from '../../context/DateRangeContext';
import api from '../../services/api';
import { uploadSupportingDocument } from '../../services/purchaseService';

type Expense = { id: string; category: string; description: string; amount: number; date: string; status: string };

const EXPENSE_CATEGORIES = [
  'Loading charge',
  'Electricity',
  'Driver bata(Other load)',
  'Godown cleaning charge',
  'Union charge',
  'Other expense',
] as const;

export default function GodownExpensesScreen() {
  const { range } = useDateRange();
  const [category, setCategory] = useState('');
  const [categoryModalVisible, setCategoryModalVisible] = useState(false);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [bill, setBill] = useState('');
  const [history, setHistory] = useState<Expense[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (next = 1) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/expenses/dashboard', { params: { ...range, mine: true, page: next } });
      setHistory(data.data);
      setPage(next);
      setPages(data.pagination.totalPages);
    } catch {
      setError('Could not load expense history. Pull down to retry.');
    } finally {
      setLoading(false);
    }
  }, [range]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function submit() {
    if (saving) return;
    setMessage('');
    setError('');
    if (!category.trim() || !/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
      setError('Select an expense category and enter a positive amount in rupees.');
      return;
    }
    try {
      setSaving(true);
      const billUrl = bill ? await uploadSupportingDocument(bill) : null;
      await api.post('/expenses', { category: category.trim(), amount: Number(amount), description: description.trim(), billUrl });
      setCategory('');
      setAmount('');
      setDescription('');
      setBill('');
      setMessage('Expense submitted for cashier approval.');
      await load();
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Could not submit the expense. Check the bill and try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScreenContainer refreshing={loading} onRefresh={() => load()}>
      <AppHeader />
      <View style={styles.content}>
        <View style={styles.row}>
          <TouchableOpacity accessibilityLabel="Back" onPress={() => router.back()}>
            <Ionicons name="arrow-back" size={23} color={DS.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.title}>Godown Manager Expense</Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.label}>Category</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Select expense category"
            disabled={saving}
            onPress={() => setCategoryModalVisible(true)}
            style={[styles.input, styles.dropdownTrigger]}
          >
            <Text style={{ color: category ? DS.textPrimary : DS.textTertiary, flex: 1 }}>
              {category || 'Select expense category'}
            </Text>
            <Ionicons name="chevron-down" size={18} color={DS.textSecondary} />
          </TouchableOpacity>
          <Text style={styles.label}>Amount (₹)</Text>
          <TextInput style={styles.input} editable={!saving} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
          <Text style={styles.label}>Description (optional)</Text>
          <TextInput style={styles.input} editable={!saving} value={description} onChangeText={setDescription} placeholder="What was this expense for?" />
          <TouchableOpacity style={styles.row} disabled={saving} onPress={async () => {
            if (bill) return setBill('');
            try {
              const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
              if (!result.canceled) setBill(result.assets[0].uri);
            } catch { setError('Unable to open photos. Check photo permissions.'); }
          }}>
            <Ionicons name={bill ? 'close-circle-outline' : 'attach'} color={DS.primary} size={20} />
            <Text style={styles.link}>{bill ? 'Remove attached bill' : 'Attach bill (optional)'}</Text>
          </TouchableOpacity>
          <TouchableOpacity disabled={saving} onPress={submit} style={styles.submit}>
            <Text style={{ color: DS.white, fontWeight: '700' }}>{saving ? 'Submitting…' : 'Submit to cashier'}</Text>
          </TouchableOpacity>
          {!!message && <Text style={{ color: DS.green }}>{message}</Text>}
          {!!error && <Text style={{ color: DS.red }}>{error}</Text>}
        </View>
        <Text style={styles.title}>My expenses</Text>
        {loading ? <ActivityIndicator /> : !error && !history.length && <Text>No expenses in the selected period.</Text>}
        {!loading && history.map(row => (
          <View style={styles.card} key={row.id}>
            <View style={styles.row}>
              <Text style={[styles.label, { flex: 1 }]}>{row.category}</Text>
              <Text style={styles.label}>₹{row.amount.toFixed(2)}</Text>
            </View>
            {!!row.description && <Text>{row.description}</Text>}
            <Text style={{ color: DS.textSecondary }}>{row.date} · {row.status}</Text>
          </View>
        ))}
        {pages > 1 && <View style={styles.row}>
          <TouchableOpacity disabled={page <= 1 || loading} onPress={() => load(page - 1)}><Text style={styles.link}>Previous</Text></TouchableOpacity>
          <Text>{page} / {pages}</Text>
          <TouchableOpacity disabled={page >= pages || loading} onPress={() => load(page + 1)}><Text style={styles.link}>Next</Text></TouchableOpacity>
        </View>}
      </View>
      <Modal
        visible={categoryModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCategoryModalVisible(false)}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={styles.modalBackdrop}
          onPress={() => setCategoryModalVisible(false)}
        >
          <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHeader}>
              <Text style={styles.label}>Select Category</Text>
              <TouchableOpacity onPress={() => setCategoryModalVisible(false)}>
                <Ionicons name="close" size={22} color={DS.textSecondary} />
              </TouchableOpacity>
            </View>
            {EXPENSE_CATEGORIES.map((item) => {
              const selected = category === item;
              return (
                <TouchableOpacity
                  key={item}
                  style={[styles.optionRow, selected && styles.optionRowSelected]}
                  onPress={() => {
                    setCategory(item);
                    setError('');
                    setCategoryModalVisible(false);
                  }}
                >
                  <Text style={[styles.optionText, selected && { color: DS.primary, fontWeight: '700' }]}>
                    {item}
                  </Text>
                  {selected && <Ionicons name="checkmark" size={18} color={DS.primary} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </TouchableOpacity>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 100, gap: 16 },
  title: { ...TYPO.h5, color: DS.textPrimary, flexShrink: 1 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 40 },
  card: { padding: 16, borderRadius: 14, borderWidth: 1, borderColor: DS.border, backgroundColor: DS.white, gap: 8 },
  label: { ...TYPO.s2, color: DS.textPrimary },
  link: { ...TYPO.s2, color: DS.primary },
  input: { color: DS.textPrimary, borderWidth: 1, borderColor: DS.border, borderRadius: 8, paddingHorizontal: 12, minHeight: 44 },
  dropdownTrigger: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  submit: { borderRadius: 10, backgroundColor: DS.primary, alignItems: 'center', padding: 14 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.45)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: DS.white, borderRadius: 14, padding: 14, gap: 6 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: DS.border },
  optionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, paddingHorizontal: 10, borderRadius: 8 },
  optionRowSelected: { backgroundColor: DS.primarySoft },
  optionText: { color: DS.textPrimary, fontSize: 15 },
});
