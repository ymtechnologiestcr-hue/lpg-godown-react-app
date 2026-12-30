import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Text, TouchableOpacity, View } from 'react-native';
import AppHeader from '../../components/common/AppHeader';
import ScreenContainer from '../../components/common/ScreenContainer';
import { groupEntries, InspectionTable, RegisterTitle, sheet, sqcColumns } from '../../components/godown/InspectionRegister';
import { DS } from '../../constants/designSystem';
import { useDateRange } from '../../context/DateRangeContext';
import { getSqcRegister } from '../../services/godownService';
import { exportRegisterCsv } from '../../utils/registerExport';

type Sample = {
  loadId: number | null; checkDate: string; truckNumber: string; invoiceNumber: string;
  driverName: string; invoiceDate: string; totalQuantity: number; drawnBy: string; productName: string;
  [key: string]: unknown;
};

export default function GodownSqcRegisterScreen() {
  const { range } = useDateRange();
  const [entries, setEntries] = useState<Sample[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEntries(await getSqcRegister(range));
      setError(false);
    } catch {
      setError(true);
    } finally { setLoading(false); }
  }, [range]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const groups = groupEntries(entries, r => JSON.stringify([
    r.checkDate, r.loadId, r.invoiceNumber, r.truckNumber, r.driverName, r.invoiceDate, r.totalQuantity, r.drawnBy,
  ]));

  const handleDownload = async () => {
    if (!entries.length || exporting) return;
    setExporting(true);
    try {
      const headers = [
        'Date of Checking', 'Invoice Date', 'Invoice No.', 'Truck No.', 'Driver Name',
        'No of Cyls.', 'Drawn by', 'Category', 'Sl. No.', 'Cyl No.', 'Test Date',
        'Presence of Seal', 'Bung Leak', 'Body Leak', 'Gross Wt (kg)', 'Tare Wt (kg)',
        '(+) / (–)', 'Remarks',
      ];
      const rows = groups.flatMap(([, groupRows]) =>
        groupRows.map((r, idx) => [
          r.checkDate, r.invoiceDate, r.invoiceNumber, r.truckNumber, r.driverName,
          r.totalQuantity, r.drawnBy, r.productName, idx + 1,
          r.serialNumber as string, r.testDate as string, r.presenceOfSeal as string,
          r.bungLeak as string, r.bodyLeak as string, r.grossWeight as string,
          r.tareWeight as string, r.netWeight as string, r.remarks as string,
        ])
      );
      const res = await exportRegisterCsv(
        `sqc_register_${range.startDate}_to_${range.endDate}.csv`,
        headers,
        rows
      );
      if (res.ok && res.method === 'saf') {
        Alert.alert('Downloaded', 'SQC Register CSV saved successfully.');
      } else if (!res.ok && !res.cancelled) {
        Alert.alert('Download Failed', res.error || 'Could not export SQC Register.');
      }
    } finally {
      setExporting(false);
    }
  };

  return (
    <ScreenContainer refreshing={loading} onRefresh={load}>
      <AppHeader />
      <View style={sheet.page}>
        <View style={[sheet.line, { justifyContent: 'space-between' }]}>
          <RegisterTitle title="SQC REGISTER" />
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Download SQC Register"
            disabled={!entries.length || exporting}
            onPress={handleDownload}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              minHeight: 38,
              borderRadius: 8,
              backgroundColor: !entries.length || exporting ? DS.border : DS.primary,
            }}
          >
            <Ionicons name="download-outline" size={16} color={DS.white} />
            <Text style={[sheet.label, { color: DS.white }]}>
              {exporting ? 'Exporting…' : 'Download'}
            </Text>
          </TouchableOpacity>
        </View>
        <Text style={sheet.hint}>Statistical Quality Check · Weights in kg · (+) / (–) shows gross minus tare.</Text>
        {loading ? <ActivityIndicator /> : error ? (
          <Text style={sheet.error}>Could not load the register. Pull down to retry.</Text>
        ) : !entries.length ? (
          <View style={sheet.card}>
            <Text style={sheet.label}>No inspections in the selected period</Text>
            <Text style={sheet.hint}>Use “Add SQC inspection” when approving a purchase load to record samples.</Text>
          </View>
        ) : groups.map(([key, rows]) => {
          const head = rows[0];
          const columns = [...sqcColumns];
          const mixed = rows.some(r => r.productName !== head.productName);
          if (mixed) columns.splice(2, 0, { field: 'productName', heading: 'Category', width: 112 });
          return (
            <View key={key} style={sheet.card}>
              <Text style={sheet.label}>Invoice No. {head.invoiceNumber}</Text>
              <View style={sheet.line}>
                {[
                  ['Date of Checking', head.checkDate], ['Invoice Date', head.invoiceDate],
                  ['Truck No.', head.truckNumber], ['Driver Name', head.driverName],
                  ['No of Cyls.', head.totalQuantity ?? '—'], ['Samples', rows.length],
                  ['Category', mixed ? 'Mixed' : head.productName], ['Drawn by', head.drawnBy],
                ].map(([label, value]) => (
                  <View key={label} style={{ flexBasis: 126, flexGrow: 1 }}>
                    <Text style={sheet.hint}>{label}</Text>
                    <Text style={sheet.label}>{value}</Text>
                  </View>
                ))}
              </View>
              <InspectionTable columns={columns} rows={rows} />
            </View>
          );
        })}
      </View>
    </ScreenContainer>
  );
}
