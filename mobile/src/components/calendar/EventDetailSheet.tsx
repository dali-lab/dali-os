import React, { useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { format } from 'date-fns';
import { Calendar, Clock, MapPin, Mic, NotebookPen, NotebookText, PenLine, Timer, Video, type LucideIcon } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { errorMessage } from '../../api/client';
import { useNotes, type MeetingTarget } from '../../contexts/NotesContext';
import { useTime } from '../../contexts/TimeContext';
import { useMembers } from '../../contexts/useMembers';
import type { CalendarEvent, Rsvp } from '../../types/calendar';
import { CATEGORY_META } from '../../utils/eventCategory';
import { formatHours, hoursBetween, toDateKey } from '../../utils/hours';
import { meetingTarget } from '../../utils/meeting';
import { formatTimeRange, toMs } from '../../utils/time';
import { Avatar } from '../ui/Avatar';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/Button';
import { Choice } from '../ui/Choice';
import { Eyebrow } from '../ui/Eyebrow';
import { Switch } from '../ui/Switch';
import { Text } from '../ui/Text';

const RSVP_OPTIONS: { value: Rsvp; label: string }[] = [
  { value: 'accepted', label: 'Going' },
  { value: 'tentative', label: 'Maybe' },
  { value: 'declined', label: "Can't make it" },
];

interface EventDetailSheetProps {
  event?: CalendarEvent;
  onClose: () => void;
  onRsvp: (event: CalendarEvent, rsvp: Rsvp) => void;
  onRecord: (meeting: MeetingTarget) => Promise<string | null>;
  onTakeNotes: (meeting: MeetingTarget) => Promise<string | null>;
  onViewNote: (recordingId: string) => void;
}

function Detail({ icon: I, children }: { icon: LucideIcon; children: React.ReactNode }) {
  const { colors, tw } = useTheme();
  return (
    <View style={tw`flex-row items-center gap-2.5`}>
      <I size={18} color={colors.second} />
      <Text style={tw`flex-1`}>{children}</Text>
    </View>
  );
}

export function EventDetailSheet({ event, onClose, onRsvp, onRecord, onTakeNotes, onViewNote }: EventDetailSheetProps) {
  const { colors, tw } = useTheme();
  const { getMember, meId } = useMembers();
  const { active, noteForMeeting } = useNotes();
  const { roles, getRole, meetingEntry, ensurePeriodFor, logMeeting, deleteEntry } = useTime();
  const [busy, setBusy] = useState<'record' | 'notes' | 'log' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const last = useRef<CalendarEvent | undefined>(event);
  if (event) last.current = event;
  const shown = event ?? last.current;
  const hasAttendees = Boolean(shown && shown.attendeeIds.length > 0);

  const meeting = shown && !shown.isAllDay ? meetingTarget(shown) : null;
  const note = meeting ? noteForMeeting(meeting.id, meeting.occurrenceStart) : undefined;
  const recordingThis = Boolean(meeting && active?.meeting?.id === meeting.id && active.meeting.occurrenceStart === meeting.occurrenceStart);
  const logged = meeting ? meetingEntry(meeting.id, meeting.occurrenceStart) : undefined;
  const started = Boolean(shown && toMs(shown.start) <= Date.now());

  useEffect(() => {
    setError(null);
    if (event && meetingTarget(event)) ensurePeriodFor(toDateKey(new Date(event.start)));
  }, [event, ensurePeriodFor]);

  const record = async () => {
    if (!meeting) return;
    setBusy('record');
    const message = await onRecord(meeting);
    setBusy(null);
    if (message) setError(message);
    else onClose();
  };

  const takeNotes = async () => {
    if (!meeting) return;
    setBusy('notes');
    const message = await onTakeNotes(meeting);
    setBusy(null);
    if (message) setError(message);
    else onClose();
  };

  const toggleTimesheet = async () => {
    if (!meeting) return;
    setBusy('log');
    setError(null);
    try {
      if (logged) await deleteEntry(logged.id);
      else await logMeeting(meeting);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <BottomSheet open={Boolean(event)} onClose={onClose} title="Meeting">
      {shown ? (
        <>
          <View style={tw`flex-row items-center gap-2`}>
            <View style={[tw`h-2.5 w-2.5 rounded-full`, { backgroundColor: colors[CATEGORY_META[shown.category].color] }]} />
            <Eyebrow>{CATEGORY_META[shown.category].label}</Eyebrow>
          </View>
          <Text style={tw`mt-1 text-heading font-bold`}>{shown.title}</Text>

          <View style={tw`mt-4 gap-2.5`}>
            <Detail icon={Calendar}>{format(new Date(shown.start), 'EEEE, MMMM d')}</Detail>
            {!shown.isAllDay ? <Detail icon={Clock}>{formatTimeRange(shown.start, shown.end)}</Detail> : null}
            {shown.location ? <Detail icon={MapPin}>{shown.location}</Detail> : null}
          </View>

          {shown.meetingUrl ? (
            <Button fullWidth leftIcon={Video} style={tw`mt-4`} onPress={() => void Linking.openURL(shown.meetingUrl as string)}>
              Join meeting
            </Button>
          ) : null}

          {shown.description ? (
            <View style={tw`mt-4 rounded-lg bg-grey p-3`}>
              <Text>{shown.description}</Text>
            </View>
          ) : null}

          {meeting ? (
            <View style={tw`mt-4 gap-2`}>
              {note ? (
                <Button fullWidth variant="grey" leftIcon={NotebookText} onPress={() => onViewNote(note.id)}>
                  View meeting notes
                </Button>
              ) : (
                <Button
                  fullWidth
                  variant={shown.meetingUrl ? 'grey' : 'main'}
                  leftIcon={Mic}
                  loading={busy === 'record'}
                  disabled={Boolean(active) && !recordingThis}
                  onPress={() => void record()}>
                  {recordingThis ? 'Return to the recorder' : active ? 'Another recording is in progress' : 'Record meeting notes'}
                </Button>
              )}
              <Button fullWidth variant="grey" leftIcon={PenLine} loading={busy === 'notes'} disabled={busy !== null} onPress={() => void takeNotes()}>
                {note ? 'Edit meeting notes' : 'Take notes'}
              </Button>

              <View style={tw`flex-row items-center min-h-12 gap-3 rounded-xl border border-line px-3 py-2.5`}>
                <Timer size={18} color={colors.text} />
                <View style={tw`flex-1`}>
                  <Text style={tw`font-semibold`}>Add to timesheet</Text>
                  <Text style={tw`text-detail text-second`}>
                    {logged
                      ? [formatHours(logged.hours), getRole(logged.roleRefId)?.label].filter(Boolean).join(' · ')
                      : roles.length === 0
                        ? 'You have no role to log hours to this term'
                        : started
                          ? `${formatHours(hoursBetween(new Date(shown.start), new Date(shown.end)))} · ${roles[0].label}`
                          : 'Available once the meeting starts'}
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Add to timesheet"
                  value={Boolean(logged)}
                  disabled={busy === 'log' || (!logged && (!started || roles.length === 0))}
                  onValueChange={() => void toggleTimesheet()}
                />
              </View>
              {error ? (
                <Text accessibilityLiveRegion="polite" style={tw`text-detail text-danger`}>
                  {error}
                </Text>
              ) : null}
            </View>
          ) : null}

          {shown.rsvpNotificationId ? (
            <View style={tw`mt-5`}>
              <Eyebrow>Going?</Eyebrow>
              <View accessibilityRole="radiogroup" style={tw`mt-2 flex-row gap-2`}>
                {RSVP_OPTIONS.map((opt) => (
                  <Choice key={opt.value} selected={shown.rsvp === opt.value} onPress={() => onRsvp(shown, opt.value)} style={tw`flex-1 px-1`}>
                    <Text style={tw`shrink text-center text-detail font-semibold`}>{opt.label}</Text>
                  </Choice>
                ))}
              </View>
            </View>
          ) : null}

          {hasAttendees ? (
            <View style={tw`mt-5`}>
              <Eyebrow>{shown.attendeeIds.length} attendees</Eyebrow>
              <View style={tw`mt-2 gap-2`}>
                {shown.attendeeIds.map((id) => (
                  <View key={id} style={tw`flex-row items-center gap-2.5`}>
                    <Avatar name={getMember(id)?.name ?? '?'} size="xs" />
                    <Text style={tw`shrink`}>
                      {getMember(id)?.name}
                      {id === meId ? <Text style={tw`text-second`}> (you)</Text> : null}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          <View style={tw`mt-5 flex-row items-start gap-2.5 rounded-xl border border-line p-3`}>
            <View style={tw`mt-0.5`}>
              <NotebookPen size={16} color={colors.second} />
            </View>
            <Text style={tw`flex-1 text-detail text-second`}>
              From <Text style={tw`font-semibold text-text`}>{shown.calendar}</Text>. Notes, RSVPs and timesheet hours sync with DALI OS.
            </Text>
          </View>
        </>
      ) : null}
    </BottomSheet>
  );
}
