import React from 'react';
import { View } from 'react-native';
import { useTheme, type StatusColor } from '../../theme';
import type { ExpenseStatus, ExpenseSummary } from '../../api/contract';
import { Tag } from '../ui/Tag';

const STATUS: Record<ExpenseStatus, { label: string; color: StatusColor }> = {
  DRAFT: { label: 'Draft', color: 'unset' },
  SUBMITTED: { label: 'Submitted', color: 'waiting' },
  RETURNED: { label: 'Returned', color: 'stopped' },
  APPROVED: { label: 'Approved', color: 'active' },
  PAID: { label: 'Paid', color: 'done' },
};

export function StatusPills({ expense }: { expense: Pick<ExpenseSummary, 'status' | 'matched' | 'noReceipt'> }) {
  const { tw } = useTheme();
  const s = STATUS[expense.status];
  return (
    <View style={tw`flex-row flex-wrap items-center gap-1.5`}>
      <Tag status={s.color}>{s.label}</Tag>
      {expense.matched ? <Tag status="done">Matched</Tag> : null}
      {expense.noReceipt ? <Tag status="stopped">No receipt</Tag> : null}
    </View>
  );
}

export function formatMoney(total: string | null): string {
  if (total === null || total === '') return '';
  const n = Number(total);
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : `$${total}`;
}
