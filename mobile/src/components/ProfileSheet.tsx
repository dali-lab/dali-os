import React from 'react';
import { View } from 'react-native';
import { AtSign, Fingerprint, LogOut, Mail, MapPin, Receipt, RefreshCw, Server } from 'lucide-react-native';
import { useTheme } from '../theme';
import { ENVIRONMENTS } from '../api/env';
import { useAuth } from '../contexts/AuthContext';
import { useExpenses } from '../contexts/ExpensesContext';
import { useData } from '../contexts/DataContext';
import type { Presence } from '../types/user';
import { Avatar } from './ui/Avatar';
import { BottomSheet } from './ui/BottomSheet';
import { Button } from './ui/Button';
import { Choice } from './ui/Choice';
import { Eyebrow } from './ui/Eyebrow';
import { Tag } from './ui/Tag';
import { Text } from './ui/Text';
import { PRESENCE_META } from './PresenceDot';

const PRESENCE_OPTIONS: Exclude<Presence, 'offline'>[] = ['active', 'away'];

interface ProfileSheetProps {
  open: boolean;
  onClose: () => void;
  onSignOut: () => void;
  onOpenExpenses: () => void;
}

export function ProfileSheet({ open, onClose, onSignOut, onOpenExpenses }: ProfileSheetProps) {
  const { colors, tw } = useTheme();
  const { available: expensesAvailable } = useExpenses();
  const { me: meResource, setPresence } = useData();
  const { environmentId, setEnvironment } = useAuth();
  const profile = meResource.data;
  if (!profile) return null;
  const me = profile.user;

  const rows = [
    { icon: AtSign, label: 'Handle', value: me.handle ? `@${me.handle}` : null },
    { icon: Fingerprint, label: 'NetID', value: profile.netId },
    { icon: Mail, label: 'Email', value: profile.emails[0] ?? null },
    { icon: MapPin, label: 'Based in', value: profile.basedIn },
  ].filter((r): r is { icon: typeof AtSign; label: string; value: string } => Boolean(r.value));

  return (
    <BottomSheet open={open} onClose={onClose} title="Your profile">
      <View style={tw`flex-row items-center gap-4`}>
        <Avatar name={me.name} size="lg" />
        <View style={tw`flex-1`}>
          <Text style={tw`text-heading font-bold`}>{me.name}</Text>
          <Text style={tw`text-detail text-second`}>
            {[me.title, me.term && `Term ${me.term}`].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>

      <View style={tw`mt-5`} accessibilityRole="radiogroup" accessibilityLabel="Status">
        <Eyebrow>Status</Eyebrow>
        <View style={tw`mt-2 flex-row gap-2`}>
          {PRESENCE_OPTIONS.map((value) => {
            const { label, color } = PRESENCE_META[value];
            return (
              <Choice key={value} selected={me.presence === value} label={label} onPress={() => setPresence(value)} style={tw`flex-1 justify-start`}>
                <View style={[tw`h-2.5 w-2.5 rounded-full`, { backgroundColor: colors[color] }]} />
              </Choice>
            );
          })}
        </View>
      </View>

      <View style={tw`mt-5`}>
        <Eyebrow>Roles</Eyebrow>
        <View style={tw`mt-2 flex-row flex-wrap gap-1.5`}>
          {me.roles.map((r) => (
            <Tag key={r}>{r}</Tag>
          ))}
          {profile.leadRoles.map((r) => (
            <Tag key={r}>{r}</Tag>
          ))}
        </View>
      </View>

      {profile.groups.length > 0 ? (
        <View style={tw`mt-5`}>
          <Eyebrow>Groups</Eyebrow>
          <View style={tw`mt-2 flex-row flex-wrap gap-1.5`}>
            {profile.groups.map((g) => (
              <Tag key={g}>{g}</Tag>
            ))}
          </View>
        </View>
      ) : null}

      <View style={tw`mt-5 rounded-xl border border-line`}>
        {rows.map(({ icon: I, label, value }, i) => (
          <View key={label} style={[tw`flex-row items-center gap-3 min-h-11 px-3 py-2.5`, i > 0 && tw`border-t border-line`]}>
            <I size={16} color={colors.faint} />
            <Text style={tw`text-body text-second`}>{label}</Text>
            <Text numberOfLines={1} style={tw`ml-auto shrink`}>
              {value}
            </Text>
          </View>
        ))}
      </View>

      <View style={tw`mt-4 flex-row items-center gap-2`}>
        <RefreshCw size={14} color={colors.second} />
        <Text style={tw`flex-1 text-detail text-second`}>Synced with your DALI OS profile · Edit details on the web</Text>
      </View>

      {__DEV__ ? (
        <View style={tw`mt-5`} accessibilityRole="radiogroup" accessibilityLabel="Server">
          <View style={tw`flex-row items-center gap-1.5`}>
            <Server size={14} color={colors.second} />
            <Eyebrow>Server</Eyebrow>
          </View>
          <View style={tw`mt-2 flex-row gap-2`}>
            {ENVIRONMENTS.map((env) => (
              <Choice key={env.id} selected={env.id === environmentId} onPress={() => void setEnvironment(env.id)} style={tw`flex-1 px-1`}>
                <Text style={tw`text-detail font-semibold`}>{env.label}</Text>
              </Choice>
            ))}
          </View>
        </View>
      ) : null}

      {expensesAvailable ? (
        <View style={tw`mt-5`}>
          <Button fullWidth variant="grey" leftIcon={Receipt} onPress={onOpenExpenses}>
            Expenses
          </Button>
        </View>
      ) : null}

      <View style={tw`mt-3`}>
        <Button fullWidth variant="danger" leftIcon={LogOut} onPress={onSignOut}>
          Sign out
        </Button>
      </View>
    </BottomSheet>
  );
}
