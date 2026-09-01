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
  Checkbox,
} from 'react-native-paper';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  getLocalPeriodById,
  insertLocalPeriod,
  updateLocalPeriod,
  deleteLocalPeriod,
  getReceiptsByDateRange,
  getReceiptsByLocalPeriod,
  setLocalReceipts,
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

  // All receipts in the date range (including those in trips — shown as blocked)
  const [rangeReceipts, setRangeReceipts] = useState<Receipt[]>([]);
  // Receipts explicitly assigned to this local period (may be outside current range when editing)
  const [assignedReceipts, setAssignedReceipts] = useState<Receipt[]>([]);
  // Which receipt IDs the user has checked
  const [selected, setSelected] = useState<Set<number>>(new Set());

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
      // Load already-assigned receipts
      const already = await getReceiptsByLocalPeriod(localId);
      setAssignedReceipts(already);
      setSelected(new Set(already.map(r => r.id)));
    })();
  }, [localId]);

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

  // Fetch receipts in date range when range changes
  useEffect(() => {
    if (!range) { setRangeReceipts([]); return; }
    getReceiptsByDateRange(range.dateFrom, range.dateTo)
      .then(receipts => {
        setRangeReceipts(receipts);
        // Auto-select free receipts in range (not in trip, not in another local)
        // Don't override existing selection when editing
        if (!isEditing) {
          const autoSelected = receipts
            .filter(r => r.tripId === null && r.localId === null)
            .map(r => r.id);
          setSelected(new Set(autoSelected));
        }
      })
      .catch(() => setRangeReceipts([]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range]);

  // Refresh on focus (e.g. after adding a receipt elsewhere)
  useFocusEffect(
    useCallback(() => {
      if (!range) return;
      getReceiptsByDateRange(range.dateFrom, range.dateTo).then(receipts => {
        setRangeReceipts(receipts);
        if (localId) {
          getReceiptsByLocalPeriod(localId).then(already => {
            setAssignedReceipts(already);
          });
        }
      });
    }, [range, localId])
  );

  // Merge range receipts + already-assigned receipts (de-dup by id)
  const displayReceipts = useMemo(() => {
    const map = new Map<number, Receipt>();
    for (const r of rangeReceipts) map.set(r.id, r);
    for (const r of assignedReceipts) map.set(r.id, r);
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [rangeReceipts, assignedReceipts]);

  const toggle = (receipt: Receipt) => {
    if (receipt.tripId !== null) return; // blocked — in a trip
    if (receipt.localId !== null && receipt.localId !== localId) return; // blocked — in another local
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(receipt.id)) next.delete(receipt.id);
      else next.add(receipt.id);
      return next;
    });
  };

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
      await setLocalReceipts(savedId, Array.from(selected));
      navigation.goBack();
    } catch {
      Alert.alert('Error', 'Failed to save period. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!localId) return;
    Alert.alert('Delete Period', 'Delete this local period?', [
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

  const selectedReceipts = displayReceipts.filter(r => selected.has(r.id));
  const currencyTotals: Record<string, number> = {};
  for (const r of selectedReceipts) {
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
          icon="check"
        >
          {isEditing ? 'Update Period' : 'Save Period'}
        </Button>

        {/* Receipt selector */}
        <Surface style={styles.receiptsCard} elevation={1}>
          <View style={styles.receiptHeader}>
            <Text variant="titleSmall" style={styles.sectionTitle}>
              Receipts ({selected.size} selected)
            </Text>
            {selected.size > 0 && (
              <View style={styles.amountCol}>
                {Object.entries(currencyTotals).map(([currency, amount]) => (
                  <Text key={currency} variant="titleSmall" style={styles.totalAmount}>
                    {formatCurrency(amount, currency)}
                  </Text>
                ))}
              </View>
            )}
          </View>
          <Text variant="bodySmall" style={styles.hintText}>
            Tap to include/exclude. Receipts in a trip cannot be added.
          </Text>

          {displayReceipts.length === 0 ? (
            <Text variant="bodySmall" style={styles.emptyText}>
              {range
                ? 'No receipts found in this date range.'
                : 'Set a valid date range above.'}
            </Text>
          ) : (
            displayReceipts.map((receipt, index) => {
              const isInTrip = receipt.tripId !== null;
              const isInOtherLocal = receipt.localId !== null && receipt.localId !== localId;
              const isDisabled = isInTrip || isInOtherLocal;
              const isChecked = selected.has(receipt.id);

              return (
                <View key={receipt.id}>
                  {index > 0 && <Divider style={styles.divider} />}
                  <View
                    style={[styles.receiptRow, isDisabled && styles.disabledRow]}
                    onTouchEnd={() => toggle(receipt)}
                  >
                    <Checkbox
                      status={isChecked ? 'checked' : 'unchecked'}
                      disabled={isDisabled}
                      onPress={() => toggle(receipt)}
                      color={theme.colors.primary}
                    />
                    <View style={styles.receiptLeft}>
                      <Text variant="bodySmall" style={styles.receiptDate}>
                        {formatDate(receipt.date)}
                      </Text>
                      <Text
                        variant="bodyMedium"
                        style={[styles.receiptMerchant, isDisabled && styles.disabledText]}
                        numberOfLines={1}
                      >
                        {receipt.merchantName}
                      </Text>
                      {receipt.description ? (
                        <Text
                          variant="bodySmall"
                          style={[styles.receiptDesc, isDisabled && styles.disabledText]}
                          numberOfLines={1}
                        >
                          {receipt.description}
                        </Text>
                      ) : null}
                      {isInTrip && (
                        <Text variant="bodySmall" style={styles.blockedLabel}>In a trip</Text>
                      )}
                      {isInOtherLocal && (
                        <Text variant="bodySmall" style={styles.blockedLabel}>In another local period</Text>
                      )}
                    </View>
                    <Text
                      variant="bodyMedium"
                      style={[styles.receiptAmount, isDisabled && styles.disabledText]}
                    >
                      {formatCurrency(receipt.amount, receipt.currency)}
                    </Text>
                  </View>
                </View>
              );
            })
          )}
        </Surface>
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
    marginBottom: 4,
  },
  amountCol: { alignItems: 'flex-end' },
  totalAmount: { color: '#1B5E20', fontWeight: 'bold' },
  hintText: { color: '#999', fontStyle: 'italic', marginBottom: 12 },
  emptyText: { color: '#999', fontStyle: 'italic' },
  divider: { marginVertical: 4 },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
  },
  disabledRow: { opacity: 0.5 },
  receiptLeft: { flex: 1, marginRight: 8 },
  receiptDate: { color: '#888', fontSize: 11 },
  receiptMerchant: { fontWeight: '600', color: '#1A1A1A' },
  receiptDesc: { color: '#666', fontSize: 12 },
  disabledText: { color: '#AAA' },
  blockedLabel: { color: '#E57373', fontSize: 11, marginTop: 2 },
  receiptAmount: { color: '#1B5E20', fontWeight: 'bold', minWidth: 70, textAlign: 'right' },
});
