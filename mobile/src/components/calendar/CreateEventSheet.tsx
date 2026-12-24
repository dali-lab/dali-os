import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { addDays, addMinutes, format, isSameDay, set, startOfDay } from 'date-fns';
import { Search, X } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { api, errorMessage } from '../../api/client';
import type { MemberSummary } from '../../api/contract';
import { useMembers } from '../../contexts/useMembers';
import { formatHours } from '../../utils/hours';
import { Avatar } from '../ui/Avatar';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Choice, DayPicker } from '../ui/Choice';
import { Eyebrow } from '../ui/Eyebrow';
import { Switch } from '../ui/Switch';
import { TextField } from '../ui/TextField';
import { STEP_MINUTES, TimeStepper } from '../ui/TimeStepper';
import { Text } from '../ui/Text';

const DURATIONS = [15, 30, 45, 60, 90, 120];
const DAYS_AHEAD = 21;

interface CreateEventSheetProps {
  open: boolean;
  /** The day the calendar is showing; the event starts on it. */
  day: Date;
  onClose: () => void;
  onCreated: (message: string) => void;
}

/** The next quarter hour today, or 9:00 AM on a future day. */
function nextSlot(day: Date): Date {
  const now = new Date();
  const base = startOfDay(day) > now ? set(day, { hours: 9, minutes: 0 }) : now;
  const rounded = set(base, { minutes: 0, seconds: 0, milliseconds: 0 });
  return addMinutes(rounded, Math.ceil(base.getMinutes() / STEP_MINUTES) * STEP_MINUTES);
}

export function CreateEventSheet({ open, day, onClose, onCreated }: CreateEventSheetProps) {
  const { colors, tw } = useTheme();
  const { meId } = useMembers();
  const [title, setTitle] = useState('');
  const [start, setStart] = useState(() => nextSlot(day));
  const [duration, setDuration] = useState(60);
  const [location, setLocation] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MemberSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [invited, setInvited] = useState<MemberSummary[]>([]);
  const [addToGoogle, setAddToGoogle] = useState(true);
  const [addMeet, setAddMeet] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle('');
    setStart(nextSlot(day));
    setDuration(60);
    setLocation('');
    setQuery('');
    setResults([]);
    setInvited([]);
    setAddToGoogle(true);
    setAddMeet(false);
    setError(null);
  }, [open, day]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      api
        .people(q)
        .then((r) => !cancelled && setResults(r.people))
        .catch(() => !cancelled && setResults([]))
        .finally(() => !cancelled && setSearching(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const days = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(startOfDay(new Date()), i));
  const onDay = (d: Date) => setStart((s) => set(s, { year: d.getFullYear(), month: d.getMonth(), date: d.getDate() }));
  const invitedIds = new Set(invited.map((p) => p.id));
  const matches = results.filter((p) => p.id !== meId && !invitedIds.has(p.id));

  const save = async () => {
    if (!title.trim()) return setError('Give the event a title.');
    setSaving(true);
    setError(null);
    try {
      const res = await api.createEvent({
        title: title.trim(),
        startTime: start.toISOString(),
        durationMinutes: duration,
        participantUserIds: invited.map((p) => p.id),
        location: location.trim() || null,
        addToGoogle,
        addMeet: addToGoogle && addMeet,
      });
      onCreated(
        addToGoogle && !res.addedToGoogle
          ? 'Event added to DALI OS. It isn’t on Google Calendar: link a calendar in DALI OS settings.'
          : invited.length > 0
            ? `Event added and ${invited.length} ${invited.length === 1 ? 'person' : 'people'} invited`
            : 'Event added to your calendar',
      );
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="New event"
      description="Adds a DALI OS meeting you organize"
      footer={
        <Button fullWidth loading={saving} onPress={() => void save()}>
          Add event
        </Button>
      }>
      <Eyebrow>Title</Eyebrow>
      <TextField value={title} onChangeText={setTitle} maxLength={200} placeholder="What’s it for?" accessibilityLabel="Title" style={tw`mt-1.5`} />

      <Eyebrow style={tw`mt-4`}>Day</Eyebrow>
      <DayPicker days={days} isSelected={(d) => isSameDay(d, start)} onSelect={onDay} />

      <View style={tw`mt-4 flex-row gap-3`}>
        <TimeStepper label="Starts" value={start} onChange={setStart} />
        <View style={tw`flex-1`}>
          <Eyebrow>Ends</Eyebrow>
          <View style={tw`mt-1.5 min-h-12 items-center justify-center rounded-lg bg-grey`}>
            <Text style={tw`font-semibold`}>{format(addMinutes(start, duration), 'h:mm a')}</Text>
          </View>
        </View>
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel="Length" style={tw`mt-2 flex-row flex-wrap gap-1.5`}>
        {DURATIONS.map((m) => (
          <Choice key={m} selected={m === duration} label={formatHours(m / 60)} onPress={() => setDuration(m)} />
        ))}
      </View>

      <Eyebrow style={tw`mt-4`}>Location</Eyebrow>
      <TextField value={location} onChangeText={setLocation} maxLength={300} placeholder="Optional" accessibilityLabel="Location" style={tw`mt-1.5`} />

      <Eyebrow style={tw`mt-4`}>Invite</Eyebrow>
      {invited.length > 0 ? (
        <View style={tw`mt-2 flex-row flex-wrap gap-1.5`}>
          {invited.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${p.name}`}
              onPress={() => setInvited((list) => list.filter((x) => x.id !== p.id))}
              style={tw`flex-row items-center gap-1.5 min-h-11 rounded-lg bg-tint px-2.5 py-1`}>
              <Avatar name={p.name} size="xs" />
              <Text style={tw`shrink text-detail font-semibold`}>{p.name}</Text>
              <X size={16} color={colors.text} />
            </Pressable>
          ))}
        </View>
      ) : null}
      <TextField
        value={query}
        onChangeText={setQuery}
        placeholder="Search people by name"
        accessibilityLabel="Search people to invite"
        autoCorrect={false}
        leading={<Search size={18} color={colors.faint} />}
        trailing={searching ? <ActivityIndicator size="small" color={colors.blue} /> : null}
        style={tw`mt-1.5`}
      />
      {matches.length > 0 ? (
        <View style={tw`mt-1.5 overflow-hidden rounded-xl border border-line`}>
          {matches.map((p, i) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={`Invite ${p.name}`}
              onPress={() => {
                setInvited((list) => [...list, p]);
                setQuery('');
              }}
              style={({ pressed }) => [tw`flex-row items-center min-h-12 gap-2.5 px-3 py-2`, i > 0 && tw`border-t border-line`, pressed && tw`bg-grey`]}>
              <Avatar name={p.name} size="xs" />
              <View style={tw`flex-1`}>
                <Text>{p.name}</Text>
                {p.title ? <Text style={tw`text-detail text-second`}>{p.title}</Text> : null}
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={tw`mt-5 gap-3`}>
        <View style={tw`flex-row items-center gap-3`}>
          <View style={tw`flex-1`}>
            <Text style={tw`font-semibold`}>Add to Google Calendar</Text>
            <Text style={tw`text-detail text-second`}>On your linked calendar, with email invites</Text>
          </View>
          <Switch
            accessibilityLabel="Add to Google Calendar"
            value={addToGoogle}
            onValueChange={setAddToGoogle}
          />
        </View>
        <View style={[tw`flex-row items-center gap-3`, !addToGoogle && tw`opacity-50`]}>
          <Text style={tw`flex-1 font-semibold`}>Google Meet link</Text>
          <Switch
            accessibilityLabel="Add a Google Meet link"
            value={addToGoogle && addMeet}
            disabled={!addToGoogle}
            onValueChange={setAddMeet}
          />
        </View>
      </View>

      {error ? (
        <Text accessibilityLiveRegion="polite" style={tw`mt-3 text-body text-danger`}>
          {error}
        </Text>
      ) : null}
    </BottomSheet>
  );
}
