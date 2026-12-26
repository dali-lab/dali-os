import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { CheckCircle2, Circle } from 'lucide-react-native';
import { useTheme, type StatusColor } from '../../theme';
import type { RecorderPhase } from '../../contexts/NotesContext';
import { Text } from '../ui/Text';

export const PHASE_COLOR: Record<RecorderPhase, StatusColor> = {
  recording: 'stopped',
  paused: 'waiting',
  finishing: 'queued',
  processing: 'queued',
  writing: 'queued',
  failed: 'stopped',
};

const STEPS = ['Uploading audio', 'Transcribing and labeling speakers', 'Writing your notes'];
const STEP_OF: Partial<Record<RecorderPhase, number>> = { finishing: 0, processing: 1, writing: 2 };

export function ProcessingSteps({ phase }: { phase: RecorderPhase }) {
  const { colors, tw } = useTheme();
  const step = STEP_OF[phase] ?? 0;
  return (
    <View accessibilityLiveRegion="polite" style={tw`gap-2.5 self-center`}>
      {STEPS.map((label, i) => (
        <View key={label} style={tw`flex-row items-center gap-3`}>
          {i < step ? (
            <CheckCircle2 size={18} color={colors.done} />
          ) : i === step ? (
            <ActivityIndicator size="small" color={colors.blue} style={tw`h-[18px] w-[18px]`} />
          ) : (
            <Circle size={18} color={colors.edge} />
          )}
          <Text style={[tw`shrink`, i > step && tw`text-second`]}>{label}</Text>
        </View>
      ))}
    </View>
  );
}
