import React from 'react';
import { View } from 'react-native';
import { CalendarClock, Eye, Play, Timer } from 'lucide-react-native';
import { useTheme, type StatusColor } from '../../theme';
import { useTime } from '../../contexts/TimeContext';
import { useMembers } from '../../contexts/useMembers';
import type { Project } from '../../types/project';
import { AvatarStack } from '../ui/AvatarStack';
import { Button } from '../ui/Button';
import { Eyebrow } from '../ui/Eyebrow';
import { Tag } from '../ui/Tag';
import { Text } from '../ui/Text';

const PROJECT_STATUS: Record<Project['status'], StatusColor> = { Active: 'active', Paused: 'waiting', Archived: 'stopped' };

interface ProjectHeaderProps {
  project: Project;
  inReviewCount: number;
  daysLeft: number | null;
  onStartTimer: () => void;
}

export function ProjectHeader({ project, inReviewCount, daysLeft, onStartTimer }: ProjectHeaderProps) {
  const { colors, tw } = useTheme();
  const { getMember } = useMembers();
  const { timer } = useTime();
  const { doneCount, totalCount } = project;
  const pct = totalCount ? Math.round((doneCount / totalCount) * 100) : 0;
  const extra = project.memberIds.length - 5;

  return (
    <View style={tw`px-4 pt-4`}>
      <View style={tw`rounded-xl border border-line bg-card p-4`}>
        <Eyebrow>Your project</Eyebrow>
        <Text accessibilityRole="header" style={tw`mt-1 text-title font-bold`}>
          {project.name}
        </Text>
        <View style={tw`mt-2 flex-row flex-wrap items-center gap-1.5`}>
          <Tag status={PROJECT_STATUS[project.status]}>{project.status}</Tag>
          {project.terms.map((t) => (
            <Tag key={t}>{t}</Tag>
          ))}
        </View>
        {project.myRole ? (
          <Text style={tw`mt-3 text-second`}>
            You’re on <Text style={tw`font-semibold text-text`}>{project.myRole}</Text>
            {project.myLeadRole ? ` · ${project.myLeadRole}` : ''}
          </Text>
        ) : null}

        <View style={tw`mt-4 border-t border-line pt-3`}>
          <View style={tw`flex-row items-center justify-between gap-3`}>
            <View style={tw`flex-row items-center gap-1.5`}>
              <CalendarClock size={16} color={colors.second} />
              <Text style={tw`font-semibold`}>{project.sprint ? `Sprint ${project.sprint.number}` : 'Progress'}</Text>
            </View>
            <Text style={tw`text-detail text-second`}>
              {daysLeft === null ? '' : daysLeft > 0 ? `ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}` : 'ends today'}
            </Text>
          </View>
          <View
            accessibilityRole="progressbar"
            accessibilityLabel="Project tasks completed"
            accessibilityValue={{ min: 0, max: 100, now: pct }}
            style={tw`mt-2.5 h-2 overflow-hidden rounded-full bg-well`}>
            <View style={[tw`h-full rounded-full bg-blue`, { width: `${pct}%` }]} />
          </View>
          <View style={tw`mt-2 flex-row items-center justify-between gap-3`}>
            <Text style={tw`text-detail text-second`}>
              <Text style={tw`font-bold text-text`}>{doneCount}</Text>/{totalCount} tasks done
            </Text>
            <View style={tw`flex-row items-center gap-1`}>
              <Eye size={14} color={colors.second} />
              <Text style={tw`text-detail text-second`}>{inReviewCount} in review</Text>
            </View>
          </View>
        </View>

        <View style={tw`mt-4 flex-row items-center justify-between gap-3`}>
          <View accessibilityLabel={`${project.memberIds.length} teammates`}>
            <AvatarStack names={project.memberIds.map((id) => getMember(id)?.name ?? '?')} overlap={8} extra={extra > 0 ? extra : undefined} />
          </View>
          <Button variant="grey" leftIcon={timer ? Timer : Play} onPress={onStartTimer}>
            {timer ? 'Timer running' : 'Start timer'}
          </Button>
        </View>
      </View>
    </View>
  );
}
