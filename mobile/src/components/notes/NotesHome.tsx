import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { isSameDay, startOfWeek } from 'date-fns';
import { BookOpen, Clock, ListChecks, MapPin, Mic, PenLine, Plus, RefreshCw } from 'lucide-react-native';
import { useTheme, type StatusColor } from '../../theme';
import type { NoteSummary, RecordingStatus } from '../../api/contract';
import { useData, weekKey } from '../../contexts/DataContext';
import { elapsedSeconds, useNotes } from '../../contexts/NotesContext';
import { useNow } from '../../hooks/useNow';
import { formatElapsed, formatRecordedLength } from '../../utils/hours';
import { meetingTarget } from '../../utils/meeting';
import { createNotePage, type NoteDestination } from '../../utils/notePages';
import { formatCountdown, formatDayLabel, formatTimeRange, toMs } from '../../utils/time';
import { TopBar } from '../TopBar';
import { IconButton } from '../ui/IconButton';
import { Button } from '../ui/Button';
import { Eyebrow } from '../ui/Eyebrow';
import { Refresh } from '../ui/Refresh';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { Tag } from '../ui/Tag';
import { Text } from '../ui/Text';
import { PHASE_COLOR } from './ProcessingSteps';
import { NoteDestinationSheet } from './NoteDestinationSheet';

const STATUS: Record<RecordingStatus, { label: string; color: StatusColor }> = {
  Pending: { label: 'Starting', color: 'queued' },
  Recording: { label: 'Recording', color: 'stopped' },
  Stopped: { label: 'Paused', color: 'waiting' },
  Processing: { label: 'Processing', color: 'queued' },
  Done: { label: 'Done', color: 'done' },
  Failed: { label: 'Couldn’t process', color: 'stopped' },
};

function RecordingRow({ note: n, onOpen }: { note: NoteSummary; onOpen: () => void }) {
  const { colors, tw } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onOpen}
      style={({ pressed }) => [tw`rounded-xl border bg-card p-4`, pressed ? tw`border-edge` : tw`border-line`]}>
      <View style={tw`flex-row items-start justify-between gap-3`}>
        <Text style={tw`flex-1 font-semibold`}>{n.title}</Text>
        <Text style={tw`text-detail text-second`}>{formatDayLabel(n.createdAt)}</Text>
      </View>
      <View style={tw`mt-3 flex-row flex-wrap items-center gap-x-3 gap-y-1`}>
        <View style={tw`flex-row items-center gap-1`}>
          <Clock size={14} color={colors.second} />
          <Text style={tw`text-detail text-second`}>{formatRecordedLength(n.recordedSeconds)}</Text>
        </View>
        {n.status === 'Done' ? (
          <View style={tw`flex-row items-center gap-1`}>
            <ListChecks size={14} color={colors.second} />
            <Text style={tw`text-detail text-second`}>
              {n.actionItemCount} action item{n.actionItemCount === 1 ? '' : 's'}
            </Text>
          </View>
        ) : (
          <Tag status={STATUS[n.status].color}>{STATUS[n.status].label}</Tag>
        )}
        {n.tasksCreated > 0 ? <Text style={tw`text-detail font-semibold text-second`}>{n.tasksCreated} in DALI OS</Text> : null}
      </View>
    </Pressable>
  );
}

export function NotesHome({ onOpenProfile, onError }: { onOpenProfile: () => void; onError: (message: string) => void }) {
  const { colors, tw } = useTheme();
  const { notes, error, load, loadingMore, loadMore, active, recorderVisible, startRecording, showRecorder, openNote, openEditor } = useNotes();
  const { weeks } = useData();
  const now = useNow(1000, active?.phase === 'recording');
  const [refreshing, setRefreshing] = useState(false);
  const [starting, setStarting] = useState<'meeting' | 'elsewhere' | 'note' | null>(null);
  const [picking, setPicking] = useState<'note' | 'record' | null>(null);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const suggestion = (weeks[weekKey(startOfWeek(now))]?.data ?? [])
    .filter((e) => !e.isAllDay && e.attendeeIds.length > 0 && meetingTarget(e) && isSameDay(new Date(e.start), now) && toMs(e.end) > now.getTime())
    .sort((a, b) => toMs(a.start) - toMs(b.start))[0];

  const recordMeeting = async () => {
    const meeting = suggestion ? meetingTarget(suggestion) : null;
    if (!meeting) return;
    setStarting('meeting');
    const message = await startRecording({ kind: 'meeting', meeting });
    setStarting(null);
    if (message) onError(message);
  };

  // New note and Record without a meeting both start by asking where the note is filed.
  const onPicked = async (destination: NoteDestination) => {
    const mode = picking;
    setPicking(null);
    setStarting(mode === 'note' ? 'note' : 'elsewhere');
    try {
      const page = await createNotePage(destination);
      if (mode === 'note') openEditor({ pageId: page.pageId, title: page.title });
      else {
        const message = await startRecording({ kind: 'page', title: page.title, documentName: page.documentName });
        if (message) onError(message);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Couldn’t create the note.');
    } finally {
      setStarting(null);
    }
  };

  const recordingEnabled = notes?.recordingEnabled ?? false;
  const recordings = (notes?.notes ?? []).filter((n) => n.id !== active?.id);
  const recent = [
    ...recordings.map((n) => ({ kind: 'recording' as const, at: n.createdAt, note: n })),
    ...(notes?.pages ?? []).map((p) => ({ kind: 'typed' as const, at: p.updatedAt, page: p })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <View style={tw`flex-1 bg-page`}>
      <TopBar
        title="Notes"
        onOpenProfile={onOpenProfile}
        actions={
          <IconButton label="New note" disabled={starting !== null} onPress={() => setPicking('note')}>
            <Plus size={20} color={colors.text} />
          </IconButton>
        }
      />
      <ScrollView
        contentContainerStyle={tw`pb-8`}
        refreshControl={<Refresh refreshing={refreshing} onRefresh={refresh} />}>
        {!notes && error ? <ErrorState message={error} onRetry={() => void load()} /> : null}
        {!notes && !error ? <LoadingState /> : null}
        {notes ? (
          <>
            <View style={tw`px-4 pt-4`}>
              {active && !recorderVisible ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={showRecorder}
                  style={({ pressed }) => [tw`flex-row items-center gap-3 rounded-xl border bg-card p-4`, pressed ? tw`border-edge` : tw`border-line`]}>
                  <View style={tw`h-10 w-10 items-center justify-center rounded-full bg-tint`}>
                    <Mic size={20} color={colors.blue} />
                  </View>
                  <View style={tw`flex-1 gap-1`}>
                    <Tag status={PHASE_COLOR[active.phase]}>
                      {active.phase === 'recording' ? 'Recording' : active.phase === 'paused' ? 'Paused' : active.phase === 'failed' ? 'Couldn’t process' : 'Processing'}
                    </Tag>
                    <Text numberOfLines={1} style={tw`font-semibold`}>
                      {active.title}
                    </Text>
                  </View>
                  <Text style={[tw`text-heading font-bold`, { fontVariant: ['tabular-nums'] }]}>{formatElapsed(elapsedSeconds(active, now.getTime()))}</Text>
                </Pressable>
              ) : !recordingEnabled ? (
                <View style={tw`rounded-xl border border-line bg-card p-4`}>
                  <Text style={tw`text-heading font-bold`}>Recording isn’t on for you yet</Text>
                  <Text style={tw`mt-1 text-second`}>Your meeting notes still show up here.</Text>
                </View>
              ) : (
                <View style={tw`gap-3`}>
                  {suggestion ? (
                    <View style={tw`rounded-xl border border-line bg-card p-4`}>
                      <Text style={tw`text-detail font-semibold text-second`}>{formatCountdown(suggestion.start)}</Text>
                      <Text style={tw`mt-1 text-heading font-bold`}>{suggestion.title}</Text>
                      <View style={tw`mt-1 gap-0.5`}>
                        <View style={tw`flex-row items-center gap-1.5`}>
                          <Clock size={16} color={colors.second} />
                          <Text style={tw`flex-1 text-second`}>{formatTimeRange(suggestion.start, suggestion.end)}</Text>
                        </View>
                        {suggestion.location ? (
                          <View style={tw`flex-row items-center gap-1.5`}>
                            <MapPin size={16} color={colors.second} />
                            <Text style={tw`flex-1 text-second`}>{suggestion.location}</Text>
                          </View>
                        ) : null}
                      </View>
                      <Button fullWidth leftIcon={Mic} loading={starting === 'meeting'} disabled={starting !== null} style={tw`mt-4`} onPress={() => void recordMeeting()}>
                        Record this meeting
                      </Button>
                    </View>
                  ) : (
                    <Text style={tw`px-1 text-second`}>No more meetings today.</Text>
                  )}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityHint="Choose where the notes are filed, then start recording"
                    disabled={starting !== null}
                    onPress={() => setPicking('record')}
                    style={({ pressed }) => [tw`flex-row items-center gap-3 rounded-xl border border-line bg-card p-4`, pressed && tw`bg-grey`, starting !== null && tw`opacity-50`]}>
                    <View style={tw`h-10 w-10 items-center justify-center rounded-full bg-tint`}>
                      {starting === 'elsewhere' ? <ActivityIndicator size="small" color={colors.blue} /> : <Mic size={20} color={colors.blue} />}
                    </View>
                    <View style={tw`flex-1`}>
                      <Text style={tw`font-semibold`}>Record without a meeting</Text>
                      <Text style={tw`text-detail text-second`}>File the notes in My notes or a notebook</Text>
                    </View>
                  </Pressable>
                </View>
              )}
            </View>

            <View style={tw`px-4 pt-6`}>
              <Eyebrow>Recent notes</Eyebrow>
              {recent.length === 0 ? (
                <EmptyState card message="Your meeting notes will show up here." style={tw`mt-2`} />
              ) : (
                <View style={tw`mt-2 gap-2`}>
                  {recent.map((item) =>
                    item.kind === 'typed' ? (
                      <Pressable
                        key={`page-${item.page.id}`}
                        accessibilityRole="button"
                        accessibilityHint="Opens the note to edit"
                        onPress={() => openEditor({ pageId: item.page.id, title: item.page.title })}
                        style={({ pressed }) => [tw`rounded-xl border bg-card p-4`, pressed ? tw`border-edge` : tw`border-line`]}>
                        <View style={tw`flex-row items-start justify-between gap-3`}>
                          <Text style={tw`flex-1 font-semibold`}>{item.page.title}</Text>
                          <Text style={tw`text-detail text-second`}>{formatDayLabel(item.page.updatedAt)}</Text>
                        </View>
                        <View style={tw`mt-3 flex-row items-center gap-1`}>
                          {item.page.notebook ? <BookOpen size={14} color={colors.second} /> : <PenLine size={14} color={colors.second} />}
                          <Text numberOfLines={1} style={tw`flex-1 text-detail text-second`}>
                            {item.page.notebook ?? 'My notes'}
                          </Text>
                        </View>
                      </Pressable>
                    ) : (
                      <RecordingRow key={item.note.id} note={item.note} onOpen={() => openNote(item.note.id)} />
                    ),
                  )}
                </View>
              )}
              {notes.nextCursor ? (
                <Button fullWidth variant="grey" loading={loadingMore} disabled={loadingMore} style={tw`mt-3`} onPress={() => void loadMore().then((message) => message && onError(message))}>
                  Load more
                </Button>
              ) : null}
            </View>

            <View style={tw`mt-5 flex-row items-center justify-center gap-1.5 px-6`}>
              <RefreshCw size={14} color={colors.second} />
              <Text style={tw`shrink text-center text-detail text-second`}>Notes save to each meeting’s page in DALI OS</Text>
            </View>
          </>
        ) : null}
      </ScrollView>
      <NoteDestinationSheet
        open={picking !== null}
        title={picking === 'record' ? 'Record without a meeting' : 'New note'}
        onClose={() => setPicking(null)}
        onPick={(d) => void onPicked(d)}
      />
    </View>
  );
}
