import React from 'react';
import { Alert, Animated, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronDown, Mic, Pause, Square, Trash2 } from 'lucide-react-native';
import { useTheme } from '../../theme';
import { elapsedSeconds, useNotes } from '../../contexts/NotesContext';
import { usePulse } from '../../hooks/usePulse';
import { useNow } from '../../hooks/useNow';
import { formatElapsed } from '../../utils/hours';
import { formatTimeRange } from '../../utils/time';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Text } from '../ui/Text';
import { PHASE_COLOR, ProcessingSteps } from './ProcessingSteps';

const BAR_SEEDS = Array.from({ length: 32 }, (_, i) => 0.25 + Math.abs(Math.sin(i * 12.9898) * 0.75));

export function RecorderScreen() {
  const { colors, tw } = useTheme();
  const insets = useSafeAreaInsets();
  const { active, inputLevel, pauseRecording, resumeRecording, finishRecording, discardRecording, hideRecorder } = useNotes();
  const blink = usePulse(0.2);
  const isRecording = active?.phase === 'recording';
  const now = useNow(250, isRecording);
  if (!active) return null;

  const busy = active.phase === 'finishing' || active.phase === 'processing' || active.phase === 'writing';
  const failed = active.phase === 'failed';
  const elapsed = elapsedSeconds(active, now.getTime());
  const status = busy ? 'Processing' : failed ? 'Couldn’t process' : isRecording ? 'Recording' : 'Paused';

  const discard = () =>
    Alert.alert('Discard this recording?', 'The audio and transcript will be deleted.', [
      { text: 'Keep recording', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => void discardRecording() },
    ]);

  return (
    <View style={[tw`flex-1 bg-page`, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={tw`min-h-14 flex-row items-center gap-2 px-2 py-1`}>
        <IconButton label="Minimize recorder" onPress={hideRecorder}>
          <ChevronDown size={24} color={colors.text} />
        </IconButton>
        <View style={tw`flex-1 items-center`}>
          <Text numberOfLines={1} style={tw`text-heading font-bold`}>
            {active.title}
          </Text>
          <Text numberOfLines={1} style={tw`text-detail text-second`}>
            {active.meeting ? formatTimeRange(active.meeting.start, active.meeting.end) : 'Quick recording'} · Phone mic
          </Text>
        </View>
        <View style={tw`w-11`} />
      </View>

      <View style={tw`items-center px-6 pt-4`}>
        <View style={tw`flex-row items-center gap-1.5 rounded-full bg-grey px-3 py-1`}>
          <Animated.View style={[tw`h-2 w-2 rounded-full`, { backgroundColor: colors[PHASE_COLOR[active.phase]], opacity: isRecording ? blink : 1 }]} />
          <Text style={tw`text-tag font-semibold`}>{status}</Text>
        </View>
        <Text
          accessibilityLabel={`Recorded ${formatElapsed(elapsed)}`}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[tw`mt-3 text-[48px] font-bold leading-[56px]`, { fontVariant: ['tabular-nums'] }]}>
          {formatElapsed(elapsed)}
        </Text>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={tw`mt-5 h-16 flex-row items-center gap-[3px]`}>
          {BAR_SEEDS.map((seed, i) => (
            <View
              key={i}
              style={[tw`w-1 rounded-full`, isRecording ? tw`bg-blue` : tw`bg-edge`, { height: isRecording ? 6 + Math.min(1, inputLevel * 6) * seed * 52 : 6 }]}
            />
          ))}
        </View>
      </View>

      <View style={tw`mx-4 mt-5 flex-1 justify-center rounded-xl border border-line bg-card px-5`}>
        {busy ? (
          <ProcessingSteps phase={active.phase} />
        ) : failed ? (
          <Text style={tw`text-center text-danger`}>{active.error ?? 'Transcription failed.'}</Text>
        ) : (
          <Text style={tw`text-center text-second`}>
            Keep the phone near whoever is talking. The transcript and notes appear once you finish.
          </Text>
        )}
        {active.error && !failed ? <Text style={tw`mt-3 text-center text-detail text-danger`}>{active.error}</Text> : null}
      </View>

      <View style={tw`px-6 pb-6 pt-5`}>
        {failed ? (
          <Button fullWidth variant="grey" onPress={() => void discardRecording()}>
            Close
          </Button>
        ) : busy ? (
          <Text style={tw`text-center text-detail text-second`}>You can minimize this. The notes open when they’re ready.</Text>
        ) : (
          <>
            <View style={tw`flex-row items-center justify-center gap-8`}>
              <IconButton label="Discard recording" filled onPress={discard} style={tw`h-12 w-12 rounded-full`}>
                <Trash2 size={20} color={colors.danger} />
              </IconButton>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isRecording ? 'Pause recording' : 'Resume recording'}
                onPress={() => void (isRecording ? pauseRecording() : resumeRecording())}
                style={({ pressed }) => [tw`h-20 w-20 items-center justify-center rounded-full bg-main`, pressed && tw`opacity-75`]}>
                {isRecording ? <Pause size={30} color={colors.onMain} fill={colors.onMain} /> : <Mic size={30} color={colors.onMain} />}
              </Pressable>
              <IconButton label="Finish and write notes" filled onPress={() => void finishRecording()} style={tw`h-12 w-12 rounded-full`}>
                <Square size={18} color={colors.text} fill={colors.text} />
              </IconButton>
            </View>
            <Text style={tw`mt-3 text-center text-detail text-second`}>Tap ■ to finish · Audio is transcribed, then deleted</Text>
          </>
        )}
      </View>
    </View>
  );
}
