import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { format } from 'date-fns';
import { Camera, ChevronRight, Receipt } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { useExpenses } from '../../contexts/ExpensesContext';
import { NavHeader } from '../NavHeader';
import { Button } from '../ui/Button';
import { Refresh } from '../ui/Refresh';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { Text } from '../ui/Text';
import { formatMoney, StatusPills } from './StatusPills';

function shortDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : format(d, 'MMM d');
}

export function ExpenseListScreen({ onBack, onAdd, onOpen }: { onBack: () => void; onAdd: () => void; onOpen: (id: string) => void }) {
  const { colors, tw } = useTheme();
  const { expenses, error, loadExpenses } = useExpenses();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  const refresh = async () => {
    setRefreshing(true);
    await loadExpenses();
    setRefreshing(false);
  };

  return (
    <View style={tw`flex-1 bg-page`}>
      <NavHeader title="Your expenses" onBack={onBack} />
      <ScrollView
        contentContainerStyle={[tw`px-4 pt-4`, { paddingBottom: 96 + insets.bottom }]}
        refreshControl={<Refresh refreshing={refreshing} onRefresh={refresh} />}>
        {!expenses && error ? <ErrorState message={error} onRetry={() => void loadExpenses()} /> : null}
        {!expenses && !error ? <LoadingState /> : null}
        {expenses && expenses.length === 0 ? (
          <EmptyState icon={Receipt} title="No expenses yet" message="Photograph a receipt and DALI OS fills in the details." />
        ) : null}
        {expenses && expenses.length > 0 ? (
          <View style={tw`overflow-hidden rounded-xl border border-line bg-card`}>
            {expenses.map((e, i) => (
              <Pressable
                key={e.id}
                accessibilityRole="button"
                onPress={() => onOpen(e.id)}
                style={({ pressed }) => [tw`flex-row items-center gap-3 px-4 py-3`, i > 0 && tw`border-t border-line`, pressed && tw`bg-grey`]}>
                <View style={tw`flex-1 gap-1`}>
                  <Text numberOfLines={1} style={tw`font-semibold`}>
                    {e.merchant ?? 'Receipt'}
                  </Text>
                  <Text numberOfLines={1} style={tw`text-detail text-second`}>
                    {[shortDate(e.purchasedAt), e.category?.label].filter(Boolean).join(' · ') || 'No details yet'}
                  </Text>
                  <StatusPills expense={e} />
                </View>
                <Text style={[tw`font-semibold`, { fontVariant: ['tabular-nums'] }]}>{formatMoney(e.total)}</Text>
                <ChevronRight size={18} color={colors.faint} />
              </Pressable>
            ))}
          </View>
        ) : null}
      </ScrollView>
      <View style={[tw`absolute inset-x-0 bottom-0 border-t border-line bg-card px-4 pt-3`, { paddingBottom: 12 + insets.bottom }]}>
        <Button fullWidth leftIcon={Camera} onPress={onAdd}>
          Add receipt
        </Button>
      </View>
    </View>
  );
}
