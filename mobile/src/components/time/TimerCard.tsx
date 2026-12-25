import React, { useEffect, useRef, useState } from 'react';
import { Alert, Animated, View } from 'react-native';
import { Play, Square, Trash2 } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { useTime } from '../../contexts/TimeContext';
import { useNow } from '../../hooks/useNow';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { errorMessage } from '../../api/client';
import { formatElapsed, MAX_NOTE_LENGTH } from '../../utils/hours';
import { roleColor } from '../../utils/roleColor';
import { formatClock } from '../../utils/time';
import { Button } from '../ui/Button';
import { Choice } from '../ui/Choice';
import { Eyebrow } from '../ui/Eyebrow';
import { IconButton } from '../ui/IconButton';
import { TextField } from '../ui/TextField';
import { Text } from '../ui/Text';

function Pulse() {
  const { tw } = useTheme();
  const reduced = useReducedMotion();
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: 1400, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [t, reduced]);
  if (reduced) return null;
  return (
    <Animated.View
      style={[
        tw`absolute h-2.5 w-2.5 rounded-full bg-active`,
        { opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }), transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 2.4] }) }] },
      ]}
    />
  );
}

export function TimerCard({ onMessage }: { onMessage: (message: string) => void }) {
  const { colors, tw } = useTheme();
  const { roles, timer, startTimer, updateTimer, stopTimer, discardTimer } = useTime();
  const [draftRole, setDraftRole] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [saving, setSaving] = useState(false);
  const now = useNow(1000, Boolean(timer));

  const running = Boolean(timer);
  const roleIds = roles.map((r) => r.roleRefId);
  const roleId = timer?.roleRefId ?? draftRole ?? roleIds[0] ?? null;
  const note = timer?.note ?? draftNote;
  const elapsed = timer ? (now.getTime() - new Date(timer.startedAt).getTime()) / 1000 : 0;

  const setRole = (id: string) => (timer ? updateTimer({ roleRefId: id }) : setDraftRole(id));
  const setNote = (value: string) => (timer ? updateTimer({ note: value }) : setDraftNote(value));

  const clockOut = async () => {
    if (timer) setDraftRole(timer.roleRefId);
    setSaving(true);
    try {
      onMessage(await stopTimer());
      setDraftNote('');
    } catch (err) {
      Alert.alert('Couldn’t log this time', `${errorMessage(err)} The timer is still running.`);
    } finally {
      setSaving(false);
    }
  };

  const discard = () =>
    Alert.alert('Discard this timer?', 'Nothing will be logged.', [
      { text: 'Keep timing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          discardTimer();
          setDraftNote('');
        },
      },
    ]);

  return (
    <View style={tw`px-4 pt-4`}>
      <View style={tw`rounded-xl border border-line bg-card p-4`}>
        <View style={tw`flex-row items-center justify-between gap-3`}>
          <View style={tw`flex-row items-center gap-2`}>
            <View style={tw`h-2.5 w-2.5 items-center justify-center`}>
              {running ? <Pulse /> : null}
              <View style={[tw`h-2.5 w-2.5 rounded-full`, running ? tw`bg-active` : tw`bg-unset`]} />
            </View>
            <Text accessibilityRole="header" style={tw`text-detail font-semibold`}>
              {running ? 'Clocked in' : 'Clocked out'}
            </Text>
          </View>
          {timer ? <Text style={tw`text-detail text-second`}>since {formatClock(timer.startedAt)}</Text> : null}
        </View>

        <Text
          accessibilityLabel={running ? `Elapsed ${formatElapsed(elapsed)}` : 'Timer not running'}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[tw`mt-2 text-[56px] font-bold leading-[64px]`, !running && tw`text-faint`, { fontVariant: ['tabular-nums'] }]}>
          {formatElapsed(elapsed)}
        </Text>

        {roles.length > 0 ? (
          <View style={tw`mt-4`}>
            <Eyebrow>Bill time to</Eyebrow>
            <View accessibilityRole="radiogroup" style={tw`mt-2 flex-row flex-wrap gap-2`}>
              {roles.map((r) => (
                <Choice key={r.roleRefId} selected={r.roleRefId === roleId} label={r.label} onPress={() => setRole(r.roleRefId)}>
                  <View style={[tw`h-2.5 w-2.5 rounded-full`, { backgroundColor: roleColor(colors, roleIds, r.roleRefId) }]} />
                </Choice>
              ))}
            </View>
          </View>
        ) : (
          <Text style={tw`mt-4 text-second`}>You have no paid role this term, so there’s nothing to bill time to.</Text>
        )}

        <TextField
          value={note}
          onChangeText={setNote}
          maxLength={MAX_NOTE_LENGTH}
          placeholder="What are you working on?"
          accessibilityLabel="What are you working on?"
          style={tw`mt-3`}
        />

        <View style={tw`mt-3`}>
          {running ? (
            <View style={tw`flex-row items-center gap-2`}>
              <IconButton label="Discard timer" filled onPress={discard} style={tw`h-12 w-12`}>
                <Trash2 size={20} color={colors.danger} />
              </IconButton>
              <View style={tw`flex-1`}>
                <Button fullWidth leftIcon={Square} loading={saving} onPress={() => void clockOut()}>
                  Clock out
                </Button>
              </View>
            </View>
          ) : (
            <Button fullWidth leftIcon={Play} disabled={!roleId} onPress={() => startTimer(roleId ?? undefined, draftNote.trim())}>
              Clock in
            </Button>
          )}
        </View>
      </View>
    </View>
  );
}
