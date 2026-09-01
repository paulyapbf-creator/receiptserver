import React, { useState, useCallback } from 'react';
import {
  View,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  Alert,
} from 'react-native';
import {
  Appbar,
  Card,
  Text,
  ActivityIndicator,
  useTheme,
  Surface,
  FAB,
  Chip,
} from 'react-native-paper';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { getAllLocalPeriods, getReceiptsByLocalPeriod, deleteLocalPeriod } from '../services/database';
import { formatCurrency, formatDate } from '../utils/receiptParser';
import type { LocalPeriod, RootStackParamList } from '../types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

interface PeriodWithStats extends LocalPeriod {
  receiptCount: number;
  currencyTotals: Record<string, number>;
}

const TYPE_ICON: Record<string, string> = {
  month: 'calendar-month',
  week: 'calendar-week',
  adhoc: 'calendar-range',
};

const TYPE_LABEL: Record<string, string> = {
  month: 'Month',
  week: 'Week',
  adhoc: 'Ad-hoc',
};

export default function LocalScreen() {
  const theme = useTheme();
  const navigation = useNavigation<Nav>();
  const [periods, setPeriods] = useState<PeriodWithStats[]>([]);
  const [loading, setLoading] = useState(true);

  const loadPeriods = useCallback(async () => {
    try {
      const all = await getAllLocalPeriods();
      const withStats = await Promise.all(
        all.map(async period => {
          const receipts = await getReceiptsByLocalPeriod(period.id);
          const currencyTotals: Record<string, number> = {};
          for (const r of receipts) {
            currencyTotals[r.currency] = (currencyTotals[r.currency] ?? 0) + r.amount;
          }
          return { ...period, receiptCount: receipts.length, currencyTotals };
        })
      );
      setPeriods(withStats);
    } catch {
      Alert.alert('Error', 'Failed to load local periods.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      loadPeriods();
    }, [loadPeriods])
  );

  const handleDelete = (period: PeriodWithStats) => {
    Alert.alert(
      'Delete Period',
      `Delete "${period.description}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteLocalPeriod(period.id);
            setPeriods(prev => prev.filter(p => p.id !== period.id));
          },
        },
      ]
    );
  };

  const renderItem = ({ item }: { item: PeriodWithStats }) => (
    <TouchableOpacity
      onPress={() => navigation.navigate('LocalForm', { localId: item.id })}
      onLongPress={() => handleDelete(item)}
      activeOpacity={0.8}
    >
      <Card style={styles.card} elevation={2}>
        <Card.Content style={styles.cardContent}>
          <View style={styles.cardHeader}>
            <Text variant="titleMedium" style={styles.periodTitle} numberOfLines={1}>
              {item.description}
            </Text>
            <View style={styles.amountCol}>
              {Object.entries(item.currencyTotals).map(([currency, amount]) => (
                <Text key={currency} variant="titleMedium" style={styles.amountText}>
                  {formatCurrency(amount, currency)}
                </Text>
              ))}
            </View>
          </View>
          <View style={styles.cardMeta}>
            <Chip
              icon={TYPE_ICON[item.periodType] ?? 'calendar'}
              compact
              style={styles.typeChip}
              textStyle={styles.chipText}
            >
              {TYPE_LABEL[item.periodType] ?? item.periodType}
            </Chip>
            <Chip icon="calendar-range" compact style={styles.dateChip} textStyle={styles.chipText}>
              {formatDate(item.dateFrom)} – {formatDate(item.dateTo)}
            </Chip>
            <Chip icon="receipt" compact style={styles.countChip} textStyle={styles.chipText}>
              {item.receiptCount} receipt{item.receiptCount !== 1 ? 's' : ''}
            </Chip>
          </View>
        </Card.Content>
      </Card>
    </TouchableOpacity>
  );

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Appbar.Header style={styles.appbar}>
        <Appbar.Content title="Local" titleStyle={styles.appbarTitle} />
      </Appbar.Header>

      <FlatList
        data={periods}
        keyExtractor={item => String(item.id)}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          periods.length > 0 ? (
            <Surface style={styles.summaryBar} elevation={0}>
              <Text variant="bodySmall" style={styles.summaryText}>
                {periods.length} period{periods.length !== 1 ? 's' : ''}
              </Text>
            </Surface>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text variant="bodyLarge" style={styles.emptyText}>No local periods yet.</Text>
            <Text variant="bodyMedium" style={styles.emptyHint}>
              Tap + to create a month, week, or ad-hoc period.
            </Text>
          </View>
        }
      />

      <FAB
        icon="plus"
        style={[styles.fab, { backgroundColor: theme.colors.primary }]}
        color="white"
        onPress={() => navigation.navigate('LocalForm', {})}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F5F5F5' },
  appbar: { backgroundColor: '#1B5E20' },
  appbarTitle: { color: 'white', fontWeight: 'bold' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  list: { paddingBottom: 100 },
  summaryBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#E8F5E9',
    marginHorizontal: 12,
    marginTop: 8,
    borderRadius: 8,
    marginBottom: 4,
  },
  summaryText: { color: '#2E7D32' },
  card: { marginHorizontal: 12, marginVertical: 5, backgroundColor: 'white' },
  cardContent: { paddingVertical: 8 },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  periodTitle: { fontWeight: 'bold', color: '#1A1A1A', flex: 1, marginRight: 8 },
  amountCol: { alignItems: 'flex-end' },
  amountText: { color: '#1B5E20', fontWeight: 'bold' },
  cardMeta: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  typeChip: { backgroundColor: '#E3F2FD' },
  dateChip: { backgroundColor: '#E8F5E9' },
  countChip: { backgroundColor: '#F3E5F5' },
  chipText: { fontSize: 11 },
  emptyContainer: { padding: 40, alignItems: 'center' },
  emptyText: { color: '#666', textAlign: 'center' },
  emptyHint: { color: '#999', textAlign: 'center', marginTop: 8 },
  fab: { position: 'absolute', right: 16, bottom: 24 },
});
