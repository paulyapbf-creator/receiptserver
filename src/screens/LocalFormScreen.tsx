import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import {
  Appbar,
  TextInput,
  Button,
  Text,
  Surface,
  useTheme,
  Divider,
  SegmentedButtons,
} from 'react-native-paper';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  getLocalPeriodById,
  insertLocalPeriod,
  updateLocalPeriod,
  deleteLocalPeriod,
  getReceiptsByLocalPeriod,
} from '../services/database';
import {
  todayIso,
  isoToDisplay,
  displayToIso,
  formatDate,
  formatCurrency,
  getMonthRange,
  getWeekRange,
} from '../utils/receiptParser';
import type { Receipt, RootStackParamList, LocalPeriodType } from '../types';

type Props = NativeStackScreenProps<RootStackParamList, 'LocalForm'>;
type Nav = NativeStackNavigationProp<RootStackParamList>;

export default function LocalFormScreen() {
  const theme = useTheme();
  const navigation = useNavigation<Nav>();
  const route = useRoute<Props['route']>();
  const { localId } = route.params ?? {};
  const isEditing = !!localId;

  const [saving, setSaving] = useState(false);
  const [periodType, setPeriodType] = useState<LocalPeriodType>('month');

  const now = new Date();
  const [monthYear, setMonthYear] = useState(String(now.getFullYear()));
  const [monthNum, setMonthNum] = useState(String(now.getMonth() + 1));
  const [weekDate, setWeekDate] = useState(isoToDisplay(todayIso()));
  const [dateFrom, setDateFrom] = useState(isoToDisplay(todayIso()));
  const [dateTo, setDateTo] = useState(isoToDisplay(todayIso()));
  const [adhocDesc, setAdhocDesc] = useState('');

  const [periodReceipts, setPeriodReceipts] = useState<Receipt[]>([]);

  // Load existing period when editing
  useEffect(() => {
    if (!localId) return;
    (async () => {
      const period = await getLocalPeriodById(localId);
      if (!period) return;
      setPeriodType(period.periodType);
      if (period.periodType === 'month') {
        const [y, m] = period.dateFrom.split('-');
        setMonthYear(y);
        setMonthNum(String(parseInt(m, 10)));
      } else if (period.periodType === 'week') {
        setWeekDate(isoToDisplay(period.dateFrom));
      } else {
        setDateFrom(isoToDisplay(period.dateFrom));
        setDateTo(isoToDisplay(period.dateTo));
        setAdhocDesc(period.description);
      }
    })();
  }, [localId]);

  // Reload receipts when returning from selector
  useFocusEffect(
    useCallback(() => {
      if (isEditing && localId) {
        getReceiptsByLocalPeriod(localId).then(setPeriodReceipts);
      }
    }, [isEditing, localId])
  );

  // Compute the date range from current inputs
  const range = useMemo(() => {
    if (periodType === 'month') {
      const y = parseInt(monthYear, 10);
      const m = parseInt(monthNum, 10);
      if (!y || String(y).length !== 4 || !m || m < 1 || m > 12) return null;
      return getMonthRange(y, m);
    }
    if (periodType === 'week') {
      const iso = displayToIso(weekDate);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
      return getWeekRange(iso);
    }
    // adhoc
    const from = displayToIso(dateFrom);
    const to = displayToIso(dateTo);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null;
    if (to < from) return null;
    const label = adhocDesc.trim() || `${formatDate(from)} – ${formatDate(to)}`;
    return { dateFrom: from, dateTo: to, label };
  }, [periodType, monthYear, monthNum, weekDate, dateFrom, dateTo, adhocDesc]);

  const validate = (): string | null => {
    if (periodType === 'month') {
      const y = parseInt(monthYear, 10);
      const m = parseInt(monthNum, 10);
      if (!y || String(y).length !== 4) return 'Enter a valid 4-digit year';
      if (!m || m < 1 || m > 12) return 'Enter a month between 1 and 12';
    } else if (periodType === 'week') {
      const iso = displayToIso(weekDate);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 'Enter date as DD-MM-YYYY';
    } else {
      const from = displayToIso(dateFrom);
      const to = displayToIso(dateTo);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return 'Start date: use DD-MM-YYYY';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) return 'End date: use DD-MM-YYYY';
      if (to < from) return 'End date must be on or after start date';
    }
    return null;
  };

  const handleSave = async () => {
    const err = validate();
    if (err) { Alert.alert('Invalid Input', err); return; }
    if (!range) return;
    setSaving(true);
    try {
      let savedId: number;
      if (isEditing && localId) {
        await updateLocalPeriod(localId, {
          description: range.label,
          periodType,
          dateFrom: range.dateFrom,
          dateTo: range.dateTo,
        });
        savedId = localId;
      } else {
        savedId = await insertLocalPeriod({
          description: range.label,
          periodType,
          dateFrom: range.dateFrom,
          dateTo: range.dateTo,
        });
      }
      navigation.navigate('LocalReceiptSelector', { localId: savedId });
    } catch {
      Alert.alert('Error', 'Failed to save period. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!localId) return;
    Alert.alert('Delete Period', 'Delete this local period? Receipts will be unassigned but not deleted.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteLocalPeriod(localId);
          navigation.goBack();
        },
      },
    ]);
  };

  const currencyTotals: Record<string, number> = {};
  for (const r of periodReceipts) {
    currencyTotals[r.currency] = (currencyTotals[r.currency] ?? 0) + r.amount;
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Appbar.Header style={styles.appbar}>
        <Appbar.BackAction onPress={() => navigation.goBack()} color="white" />
        <Appbar.Content
          title={isEditing ? 'Edit Period' : 'New Period'}
          titleStyle={styles.appbarTitle}
        />
        {isEditing && (
          <Appbar.Action icon="delete" onPress={handleDelete} color="white" />
        )}
      </Appbar.Header>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <Surface style={styles.formCard} elevation={1}>
          <Text variant="titleSmall" style={styles.sectionTitle}>Period Type</Text>
          <SegmentedButtons
            value={periodType}
            onValueChange={v => setPeriodType(v as LocalPeriodType)}
            buttons={[
              { value: 'month', label: 'Month', icon: 'calendar-month' },
              { value: 'week',  label: 'Week',  icon: 'calendar-week' },
              { value: 'adhoc', label: 'Ad-hoc', icon: 'calendar-range' },
            ]}
            style={styles.segmented}
          />

          {periodType === 'month' && (
            <View style={styles.row}>
              <TextInput
                label="Year"
                value={monthYear}
                onChangeText={setMonthYear}
                mode="outlined"
                keyboardType="number-pad"
                maxLength={4}
                style={[styles.input, styles.yearInput]}
                left={<TextInput.Icon icon="calendar" />}
              />
              <TextInput
                label="Month (1–12)"
                value={monthNum}
                onChangeText={setMonthNum}
                mode="outlined"
                keyboardType="number-pad"
                maxLength={2}
                style={[styles.input, styles.monthInput]}
              />
            </View>
          )}

          {periodType === 'week' && (
            <TextInput
              label="Any date in the week (DD-MM-YYYY)"
              value={weekDate}
              onChangeText={setWeekDate}
              mode="outlined"
              style={styles.input}
              keyboardType="number-pad"
              placeholder="25-08-2026"
              left={<TextInput.Icon icon="calendar-week" />}
            />
          )}

          {periodType === 'adhoc' && (
            <>
              <TextInput
                label="Date From (DD-MM-YYYY)"
                value={dateFrom}
                onChangeText={setDateFrom}
                mode="outlined"
                style={styles.input}
                keyboardType="number-pad"
                placeholder="01-08-2026"
                left={<TextInput.Icon icon="calendar-start" />}
              />
              <TextInput
                label="Date To (DD-MM-YYYY)"
                value={dateTo}
                onChangeText={setDateTo}
                mode="outlined"
                style={styles.input}
                keyboardType="number-pad"
                placeholder="31-08-2026"
                left={<TextInput.Icon icon="calendar-end" />}
              />
              <TextInput
                label="Description (optional)"
                value={adhocDesc}
                onChangeText={setAdhocDesc}
                mode="outlined"
                style={styles.input}
                placeholder="e.g. Q3 Review, Year-end"
                left={<TextInput.Icon icon="text" />}
              />
            </>
          )}

          {range && (
            <Surface style={styles.previewBox} elevation={0}>
              <Text variant="labelSmall" style={styles.previewLabel}>Period</Text>
              <Text variant="bodyMedium" style={styles.previewName}>{range.label}</Text>
              <Text variant="bodySmall" style={styles.previewDates}>
                {formatDate(range.dateFrom)} – {formatDate(range.dateTo)}
              </Text>
            </Surface>
          )}
        </Surface>

        <Button
          mode="contained"
          onPress={handleSave}
          loading={saving}
          disabled={saving || !range}
          style={[styles.saveButton, { backgroundColor: theme.colors.primary }]}
          contentStyle={styles.buttonContent}
          icon="arrow-right"
        >
          {isEditing ? 'Update & Manage Receipts' : 'Confirm & Add Receipts'}
        </Button>

        {/* Read-only receipt list (editing only) */}
        {isEditing && (
          <Surface style={styles.receiptsCard} elevation={1}>
            <View style={styles.receiptHeader}>
              <Text variant="titleSmall" style={styles.sectionTitle}>
                Receipts ({periodReceipts.length})
              </Text>
              {periodReceipts.length > 0 && (
                <View style={styles.amountCol}>
                  {Object.entries(currencyTotals).map(([currency, amount]) => (
                    <Text key={currency} variant="titleSmall" style={styles.totalAmount}>
                      {formatCurrency(amount, currency)}
                    </Text>
                  ))}
                </View>
              )}
            </View>

            {periodReceipts.length === 0 ? (
              <Text variant="bodySmall" style={styles.emptyText}>
                No receipts added yet. Tap "Update & Manage Receipts" to add some.
              </Text>
            ) : (
              periodReceipts.map((receipt, index) => (
                <View key={receipt.id}>
                  {index > 0 && <Divider style={styles.divider} />}
                  <View style={styles.receiptRow}>
                    <View style={styles.receiptLeft}>
                      <Text variant="bodySmall" style={styles.receiptDate}>
                        {formatDate(receipt.date)}
                      </Text>
                      <Text variant="bodyMedium" style={styles.receiptMerchant} numberOfLines={1}>
                        {receipt.merchantName}
                      </Text>
                      {receipt.description ? (
                        <Text variant="bodySmall" style={styles.receiptDesc} numberOfLines={1}>
                          {receipt.description}
                        </Text>
                      ) : null}
                    </View>
                    <Text variant="bodyMedium" style={styles.receiptAmount}>
                      {formatCurrency(receipt.amount, receipt.currency)}
                    </Text>
                  </View>
                </View>
              ))
            )}
          </Surface>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F5F5F5' },
  appbar: { backgroundColor: '#1B5E20' },
  appbarTitle: { color: 'white', fontWeight: 'bold' },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 12, paddingBottom: 32 },
  formCard: { borderRadius: 8, padding: 16, backgroundColor: 'white', gap: 4 },
  sectionTitle: { color: '#1B5E20', fontWeight: 'bold', marginBottom: 8 },
  segmented: { marginBottom: 12 },
  row: { flexDirection: 'row', gap: 12 },
  yearInput: { flex: 1.5 },
  monthInput: { flex: 1 },
  input: { backgroundColor: 'white', marginBottom: 4 },
  previewBox: {
    marginTop: 8,
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#E8F5E9',
  },
  previewLabel: { color: '#2E7D32', marginBottom: 2 },
  previewName: { color: '#1B5E20', fontWeight: 'bold' },
  previewDates: { color: '#388E3C', marginTop: 2 },
  saveButton: { borderRadius: 8 },
  buttonContent: { height: 48 },

  receiptsCard: { borderRadius: 8, padding: 16, backgroundColor: 'white' },
  receiptHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  amountCol: { alignItems: 'flex-end' },
  totalAmount: { color: '#1B5E20', fontWeight: 'bold' },
  emptyText: { color: '#999', fontStyle: 'italic' },
  divider: { marginVertical: 8 },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  receiptLeft: { flex: 1, marginRight: 12 },
  receiptDate: { color: '#888', fontSize: 11 },
  receiptMerchant: { fontWeight: '600', color: '#1A1A1A' },
  receiptDesc: { color: '#666', fontSize: 12 },
  receiptAmount: { color: '#1B5E20', fontWeight: 'bold', minWidth: 70, textAlign: 'right' },
});
