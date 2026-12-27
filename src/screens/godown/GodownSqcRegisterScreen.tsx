import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import AppHeader from '../../components/common/AppHeader';
import ScreenContainer from '../../components/common/ScreenContainer';
import { groupEntries, InspectionTable, RegisterTitle, sheet, sqcColumns } from '../../components/godown/InspectionRegister';
import { useDateRange } from '../../context/DateRangeContext';
import { getSqcRegister } from '../../services/godownService';

type Sample = {
  loadId: number | null; checkDate: string; truckNumber: string; invoiceNumber: string;
  driverName: string; invoiceDate: string; totalQuantity: number; drawnBy: string; productName: string;
};

export default function GodownSqcRegisterScreen() {
  const { range } = useDateRange();
  const [entries, setEntries] = useState<Sample[]>([]);
  const [loading, setLoading] = useState(true);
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
  return (
    <ScreenContainer refreshing={loading} onRefresh={load}>
      <AppHeader />
      <View style={sheet.page}>
        <RegisterTitle title="SQC REGISTER" />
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
