import React from 'react';
import { View } from 'react-native';
import { useTheme, type StatusColor } from '../../theme';
import type { ExpenseStatus, ExpenseSummary } from '../../api/contract';
import { Tag } from '../ui/Tag';

const STATUS: Record<ExpenseStatus, { label: string; color: StatusColor }> = {
  DRAFT: { label: 'Draft', color: 'unset' },
  SUBMITTED: { label: 'In review', color: 'waiting' },
  RETURNED: { label: 'Needs changes', color: 'waiting' },
  APPROVED: { label: 'Approved', color: 'done' },
  PAID: { label: 'Paid', color: 'done' },
};

type PillFields = Pick<ExpenseSummary, 'status' | 'paidWith' | 'matched' | 'noReceipt'>;

function statusOf({ status, paidWith, matched }: PillFields) {
  if (status === 'APPROVED' && paidWith === 'STAFF_CARD') return { ...STATUS.APPROVED, label: matched ? 'Matched' : 'Reviewed' };
  return STATUS[status];
}

export function StatusPills({ expense }: { expense: PillFields }) {
  const { tw } = useTheme();
  const s = statusOf(expense);
  return (
    <View style={tw`flex-row flex-wrap items-center gap-1.5`}>
      <Tag status={s.color}>{s.label}</Tag>
      {expense.noReceipt ? <Tag status="waiting">No receipt</Tag> : null}
    </View>
  );
}

export function formatMoney(total: string | null): string {
  if (total === null || total === '') return '';
  const n = Number(total);
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : `$${total}`;
}
