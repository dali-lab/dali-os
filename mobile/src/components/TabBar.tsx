import React from 'react';
import { Animated, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CalendarDays, FolderKanban, Mic, Ticket, Timer, type LucideIcon } from 'lucide-react-native';
import { useTheme } from '../theme';
import { useNotes } from '../contexts/NotesContext';
import { useTime } from '../contexts/TimeContext';
import { usePulse } from '../hooks/usePulse';
import { useNow } from '../hooks/useNow';
import type { TabId } from '../types/navigation';
import { formatShortElapsed } from '../utils/hours';
import { Text } from './ui/Text';

const TABS: { id: TabId; label: string; icon: LucideIcon }[] = [
  { id: 'time', label: 'Time', icon: Timer },
  { id: 'project', label: 'Project', icon: FolderKanban },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'notes', label: 'Notes', icon: Mic },
  { id: 'pass', label: 'Pass', icon: Ticket },
];

function RecordingDot() {
  const { tw } = useTheme();
  const opacity = usePulse(0.3);
  return <Animated.View style={[tw`absolute right-2.5 top-0 h-2.5 w-2.5 rounded-full border-2 border-card bg-stopped`, { opacity }]} />;
}

export function TabBar({ active, onChange }: { active: TabId; onChange: (tab: TabId) => void }) {
  const { colors, tw } = useTheme();
  const insets = useSafeAreaInsets();
  const { timer } = useTime();
  const { active: recording } = useNotes();
  const now = useNow(1000, Boolean(timer));
  const timerLabel = timer ? formatShortElapsed((now.getTime() - new Date(timer.startedAt).getTime()) / 1000) : null;
  const isRecording = recording?.phase === 'recording';

  return (
    <View accessibilityRole="tabbar" style={[tw`flex-row border-t border-line bg-card`, { paddingBottom: insets.bottom }]}>
      {TABS.map(({ id, label, icon: I }) => {
        const isActive = id === active;
        const showTimer = id === 'time' && timerLabel;
        const a11y = showTimer ? `${label}, clocked in` : id === 'notes' && isRecording ? `${label}, recording` : label;
        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={a11y}
            onPress={() => onChange(id)}
            style={tw`min-h-16 flex-1 items-center justify-center gap-0.5 py-1.5`}>
            <View style={[tw`h-7 w-12 items-center justify-center rounded-full`, isActive && tw`bg-tint`]}>
              <I size={22} color={isActive ? colors.blue : colors.second} />
              {showTimer ? <View style={tw`absolute right-2.5 top-0 h-2.5 w-2.5 rounded-full border-2 border-card bg-active`} /> : null}
              {id === 'notes' && isRecording ? <RecordingDot /> : null}
            </View>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.4}
              style={[tw`text-tag`, isActive ? tw`font-bold text-text` : tw`text-second`, showTimer && [tw`font-bold`, { fontVariant: ['tabular-nums'] }]]}>
              {showTimer ? timerLabel : label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
