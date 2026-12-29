import { Text } from 'react-native';
import { useRouter } from 'expo-router';

import { MapHero } from '@/screens/glass/map-hero';
import { MergingSection } from '@/screens/glass/merging-controls';
import { GlassUseCases } from '@/screens/glass/use-cases';
import { glassNotice, useGlassAnswer } from '@/ui/glass-support';
import { MaterialCard, PlaygroundLink, Screen } from '@/ui/screen';
import { useTheme } from '@/ui/theme';
import { useReduceTransparency } from '@/ui/use-reduce-transparency';

export default function GlassShowcase() {
  const router = useRouter();
  const t = useTheme();
  const notice = glassNotice(useGlassAnswer(), useReduceTransparency());
  return (
    <Screen title="Glass" subtitle="LiquidGlassView and LiquidGlassContainer">
      {notice ? (
        <MaterialCard>
          <Text style={[t.font.footnote, { color: t.colors.text }]}>
            {notice}
          </Text>
        </MaterialCard>
      ) : null}
      <MapHero />
      <PlaygroundLink
        text="Glass type, tint, opacity and interaction"
        onPress={() => router.push('/glass/playground')}
      />
      <MergingSection />
      <GlassUseCases />
    </Screen>
  );
}
