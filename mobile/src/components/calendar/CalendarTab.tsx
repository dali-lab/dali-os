import React, { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { addWeeks, format, isSameDay, startOfWeek } from 'date-fns';
import { CalendarCheck, Plus } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { useData, weekKey } from '../../contexts/DataContext';
import type { MeetingTarget } from '../../contexts/NotesContext';
import { useNow } from '../../hooks/useNow';
import { formatClock, formatDayLabel, toMs } from '../../utils/time';
import { TopBar } from '../TopBar';
import { Button } from '../ui/Button';
import { Refresh } from '../ui/Refresh';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { IconButton } from '../ui/IconButton';
import { Text } from '../ui/Text';
import { Toast } from '../ui/Toast';
import { CreateEventSheet } from './CreateEventSheet';
import { EventDetailSheet } from './EventDetailSheet';
import { EventRow } from './EventRow';
import { UpNextCard } from './UpNextCard';
import { WeekStrip } from './WeekStrip';

function NowLine({ now }: { now: Date }) {
  const { tw } = useTheme();
  return (
    <View accessibilityLabel={`Now, ${formatClock(now)}`} style={tw`flex-row items-center gap-2 py-0.5`}>
      <Text style={tw`text-tag font-bold text-danger`}>{formatClock(now)}</Text>
      <View style={tw`h-2 w-2 rounded-full bg-danger`} />
      <View style={tw`h-px flex-1 bg-danger`} />
    </View>
  );
}

interface CalendarTabProps {
  onOpenProfile: () => void;
  onRecordMeeting: (meeting: MeetingTarget) => Promise<string | null>;
  onTakeNotes: (meeting: MeetingTarget) => Promise<string | null>;
  onViewNote: (recordingId: string) => void;
}

export function CalendarTab({ onOpenProfile, onRecordMeeting, onTakeNotes, onViewNote }: CalendarTabProps) {
  const { colors, tw } = useTheme();
  const today = useNow(60_000);
  const { weeks, loadWeek, setRsvp } = useData();
  const [selectedDate, setSelectedDate] = useState<Date>(today);
  const [weekStart, setWeekStart] = useState<Date>(startOfWeek(today));
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const week = weeks[weekKey(weekStart)];
  const events = week?.data ?? [];

  useEffect(() => {
    if (!weeks[weekKey(weekStart)]) void loadWeek(weekStart);
  }, [weekStart, weeks, loadWeek]);

  const refresh = async () => {
    setRefreshing(true);
    await loadWeek(weekStart);
    setRefreshing(false);
  };

  const isToday = isSameDay(selectedDate, today);
  const dayEvents = events
    .filter((e) => !e.isAllDay && isSameDay(new Date(e.start), selectedDate))
    .sort((a, b) => toMs(a.start) - toMs(b.start));
  const allDay = events.filter((e) => e.isAllDay && isSameDay(new Date(e.start), selectedDate));
  const nextEvent = isToday ? dayEvents.find((e) => toMs(e.end) > today.getTime() && e.rsvp !== 'declined') : undefined;
  const nowIndex = isToday ? dayEvents.findIndex((e) => toMs(e.start) > today.getTime()) : -1;

  const goToday = () => {
    setSelectedDate(today);
    setWeekStart(startOfWeek(today));
  };
  const shiftWeek = (delta: number) => {
    const next = addWeeks(weekStart, delta);
    setWeekStart(next);
    setSelectedDate(isSameDay(startOfWeek(today), next) ? today : next);
  };

  return (
    <View style={tw`flex-1 bg-page`}>
      <TopBar
        title={format(weekStart, 'MMMM')}
        onOpenProfile={onOpenProfile}
        actions={
          <>
            {!isToday ? (
              <Button variant="plain" onPress={goToday}>
                Today
              </Button>
            ) : null}
            <IconButton label="New event" onPress={() => setCreating(true)}>
              <Plus size={20} color={colors.text} />
            </IconButton>
          </>
        }
      />
      <WeekStrip
        weekStart={weekStart}
        selected={selectedDate}
        events={events}
        onSelect={setSelectedDate}
        onPrev={() => shiftWeek(-1)}
        onNext={() => shiftWeek(1)}
      />
      <ScrollView
        contentContainerStyle={tw`pb-8`}
        refreshControl={<Refresh refreshing={refreshing} onRefresh={refresh} />}>
        {!week?.data && week?.error ? <ErrorState message={week.error} onRetry={() => void loadWeek(weekStart)} /> : null}
        {!week?.data && !week?.error ? <LoadingState /> : null}
        {week?.data ? (
        <>
        {nextEvent ? <UpNextCard event={nextEvent} onOpen={() => setSelectedEventId(nextEvent.id)} /> : null}

        <View style={tw`px-4 pt-5`}>
          <View style={tw`flex-row items-baseline justify-between gap-3`}>
            <Text accessibilityRole="header" style={tw`shrink text-heading font-bold`}>
              {formatDayLabel(selectedDate)}
              {isToday ? <Text style={tw`text-detail text-second`}>{`  ${format(today, 'EEE, MMM d')}`}</Text> : null}
            </Text>
            <Text style={tw`text-detail text-second`}>
              {dayEvents.length} meeting{dayEvents.length === 1 ? '' : 's'}
            </Text>
          </View>

          {allDay.map((e) => (
            <View key={e.id} style={tw`mt-2 rounded-xl border border-line bg-card px-3 py-2`}>
              <Text style={tw`text-detail font-semibold`}>{e.title}</Text>
            </View>
          ))}

          {dayEvents.length === 0 ? (
            <EmptyState card icon={CalendarCheck} title="No meetings" message="Enjoy the open time." style={tw`mt-3 py-10`} />
          ) : (
            <View style={tw`mt-3 gap-2`}>
              {dayEvents.map((e, i) => (
                <React.Fragment key={e.id}>
                  {i === nowIndex ? <NowLine now={today} /> : null}
                  <EventRow event={e} onOpen={() => setSelectedEventId(e.id)} />
                </React.Fragment>
              ))}
              {isToday && nowIndex === -1 ? <NowLine now={today} /> : null}
            </View>
          )}
        </View>
        </>
        ) : null}
      </ScrollView>
      <EventDetailSheet
        event={events.find((e) => e.id === selectedEventId)}
        onClose={() => setSelectedEventId(null)}
        onRsvp={(e, rsvp) => void setRsvp(e, rsvp)}
        onRecord={onRecordMeeting}
        onTakeNotes={onTakeNotes}
        onViewNote={(id) => {
          setSelectedEventId(null);
          onViewNote(id);
        }}
      />
      <CreateEventSheet
        open={creating}
        day={selectedDate}
        onClose={() => setCreating(false)}
        onCreated={(message) => {
          setToast(message);
          void loadWeek(weekStart);
        }}
      />
      <Toast message={toast} onDismiss={() => setToast(null)} />
    </View>
  );
}
