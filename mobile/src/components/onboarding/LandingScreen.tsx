import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExternalLink, FolderKanban, LogIn, Mic, RefreshCw, Ticket, Timer } from 'lucide-react-native';
import { brand, useTheme } from '../../theme';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAuth } from '../../contexts/AuthContext';
import { TilePattern } from '../brand/TilePattern';
import { Button } from '../ui/Button';
import { Text } from '../ui/Text';

const FEATURES = [
  { icon: Timer, label: 'Clock in and out' },
  { icon: Mic, label: 'Record meeting notes' },
  { icon: FolderKanban, label: 'Track your sprint' },
  { icon: Ticket, label: 'Scan into the lab' },
];

function Rise({ delay, children }: { delay: number; children: React.ReactNode }) {
  const reduced = useReducedMotion();
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) {
      t.setValue(1);
      return;
    }
    Animated.timing(t, { toValue: 1, duration: 450, delay, easing: Easing.bezier(0.22, 1, 0.36, 1), useNativeDriver: true }).start();
  }, [t, delay, reduced]);
  return (
    <Animated.View style={{ opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}

export function LandingScreen() {
  const { tw } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { status, pairing, error, startPairing, reopenPairingPage, cancelPairing } = useAuth();
  return (
    <View style={tw`flex-1 bg-brand-dark-navy`}>
      <View style={[tw`h-[38%]`, { paddingTop: insets.top }]}>
        <TilePattern rows={4} columns={6} fill layout="cluster" density={0.62} seed={8} animation={reduced ? 'none' : 'pop'} />
      </View>

      <ScrollView style={tw`flex-1`} contentContainerStyle={[tw`grow px-6 pt-6`, { paddingBottom: 16 + insets.bottom }]}>
        <Rise delay={200}>
          <Text style={tw`font-bold text-[32px] leading-[40px] text-white`}>
            Your lab, <Text style={tw`font-bold text-brand-pale-coral`}>in your pocket.</Text>
          </Text>
        </Rise>

        <Rise delay={450}>
          <View style={tw`mt-5 flex-row flex-wrap`}>
            {FEATURES.map(({ icon: I, label }) => (
              <View key={label} style={tw`mb-2.5 w-1/2 flex-row items-center gap-2 pr-3`}>
                <View style={tw`h-7 w-7 items-center justify-center rounded-lg bg-white/10`}>
                  <I size={16} color={brand.paleTeal} />
                </View>
                <Text style={tw`flex-1 text-detail text-white/85`}>{label}</Text>
              </View>
            ))}
          </View>
        </Rise>

        <View style={tw`mt-auto pt-3`}>
          {pairing ? (
            <PairingPanel code={pairing.userCode} onReopen={reopenPairingPage} onCancel={cancelPairing} />
          ) : (
            <Rise delay={600}>
              {error ? (
                <View accessibilityLiveRegion="polite" style={tw`mb-3 rounded-xl bg-white/10 px-3 py-2.5`}>
                  <Text style={tw`text-center text-brand-pale-coral`}>{error}</Text>
                </View>
              ) : null}
              <Button fullWidth variant="onNavy" leftIcon={LogIn} loading={status === 'pairing'} onPress={() => void startPairing()}>
                Sign in with your DALI email
              </Button>
              <View style={tw`mt-3 flex-row items-center justify-center gap-1.5`}>
                <RefreshCw size={14} color="rgba(255,255,255,0.75)" />
                <Text style={tw`shrink text-detail text-white/75`}>Uses your DALI OS account · syncs both ways</Text>
              </View>
            </Rise>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function PairingPanel({ code, onReopen, onCancel }: { code: string; onReopen: () => void; onCancel: () => void }) {
  const { tw } = useTheme();
  return (
    <Rise delay={0}>
      <View style={tw`rounded-xl bg-white/10 p-4`}>
        <Text style={tw`text-detail font-semibold text-brand-pale-teal`}>Your sign-in code</Text>
        <Text accessibilityLabel={`Sign-in code ${code.split('').join(' ')}`} style={[tw`mt-2 text-[30px] font-bold leading-[38px] text-white`, { letterSpacing: 4, fontVariant: ['tabular-nums'] }]}>
          {code}
        </Text>
        <Text style={tw`mt-2 text-white/75`}>Check that DALI OS shows this code, then tap Approve.</Text>
        <View style={tw`mt-3 flex-row items-center gap-2`}>
          <ActivityIndicator size="small" color={brand.paleTeal} />
          <Text accessibilityLiveRegion="polite" style={tw`text-white`}>
            Waiting for approval
          </Text>
        </View>
      </View>
      <View style={tw`mt-3 gap-1`}>
        <Button fullWidth variant="onNavy" leftIcon={ExternalLink} onPress={onReopen}>
          Open sign-in page
        </Button>
        <Pressable accessibilityRole="button" onPress={onCancel} style={tw`min-h-11 items-center justify-center`}>
          <Text style={tw`font-bold text-white`}>Cancel</Text>
        </Pressable>
      </View>
    </Rise>
  );
}
