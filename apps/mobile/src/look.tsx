// Settings › Appearance (DTD-2166): whose theme the app follows, each theme with a look at it, its effects, and the letters.
// VI: Cài đặt › Giao diện (DTD-2166): app theo theme của ai, mỗi theme kèm hình xem trước, hiệu ứng của nó, và kiểu chữ.
import { ScrollView, useColorScheme, View } from 'react-native';
import { pickTheme } from './palette';
import { Pressable } from './press';
import { hostOf, setSettings, useStore } from './store';
import { Text } from './text';
import { MONO, paletteFor, useColors, useTheme } from './theme';
import { PRESETS, type Theme } from './theme-format.generated';
import { SwitchRow } from './screens';
import { Chip, Group, Screen, Section, Segments } from './ui';
import { t } from './words';

// Words in the colours of a theme; code is the same in every language. VI: Chữ theo màu của theme; mã thì giống nhau ở mọi ngôn ngữ.
const SAMPLE = [
   ['link', '❯ git diff'],
   ['added', '+ return total'],
   ['removed', '- return 0'],
] as const;

function Card({ look, label, about, theme }: { look: string; label: string; about?: string; theme: Theme }) {
   const { colors } = useColors();
   const on = useStore((state) => state.settings.theme === look);
   const { colors: its, states } = paletteFor(theme);
   return (
      <Pressable
         accessibilityRole="radio"
         accessibilityState={{ checked: on }}
         accessibilityLabel={about ? `${label}, ${about}` : label}
         onPress={() => void setSettings({ theme: look })}
         style={{ flexGrow: 1, flexBasis: '45%', maxWidth: '50%', borderRadius: 12, borderWidth: 2, borderColor: on ? colors.link : colors.border, overflow: 'hidden', backgroundColor: colors.card }}
      >
         <View style={{ padding: 10, backgroundColor: its.page }}>
            {SAMPLE.map(([ink, words]) => (
               // A picture of code, not text to read. VI: Hình minh hoạ đoạn mã, không phải chữ để đọc.
               <Text key={ink} numberOfLines={1} style={{ fontFamily: MONO, fontSize: 11 /* off the scale: a picture */, lineHeight: 17, color: its[ink] }}>
                  {words}
               </Text>
            ))}
            <View style={{ flexDirection: 'row', gap: 5, paddingTop: 6 }}>
               {[states.needs, states.working, states.done, its.link, its.text].map((color, index) => (
                  <View key={index} style={{ width: 9, height: 9, borderRadius: 999, backgroundColor: color }} />
               ))}
            </View>
         </View>
         <View style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 10, paddingVertical: 6, borderTopWidth: 1, borderColor: colors.border }}>
            <Text style={{ color: colors.text, fontSize: 14, lineHeight: 18, fontWeight: '500' }}>{label}</Text>
            {!!about && <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 16 }}>{about}</Text>}
         </View>
      </Pressable>
   );
}

export function LookScreen() {
   const { colors } = useColors();
   const settings = useStore((state) => state.settings);
   const desk = useStore((state) => state.themes[hostOf(state) ?? '']);
   const phoneIsDark = useColorScheme() === 'dark';
   const inUse = useTheme();
   const note = { paddingHorizontal: 4, color: colors.muted, fontSize: 13, lineHeight: 18 };
   const pick = <K extends 'face' | 'chatText'>(key: K, options: [(typeof settings)[K], string][]) => (
      <Segments>
         {options.map(([value, label]) => (
            <Chip key={value} selected={settings[key] === value} onPress={() => void setSettings({ [key]: value })}>
               {label}
            </Chip>
         ))}
      </Segments>
   );
   const phone = pickTheme('phone', undefined, phoneIsDark);
   return (
      <Screen>
         <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 8, gap: 24 }}>
            <View style={{ gap: 8 }}>
               <Section>{t('Theme')}</Section>
               <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  <Card look="desk" label={t('Like the computer')} about={desk?.label ?? t('As the phone')} theme={desk ?? phone} />
                  <Card look="phone" label={t('Like the phone')} about={phoneIsDark ? t('Dark') : t('Light')} theme={phone} />
                  {PRESETS.map((theme) => (
                     <Card key={theme.id} look={theme.id} label={theme.label} about={theme.effects ? t('With snow') : undefined} theme={theme} />
                  ))}
               </View>
               {settings.theme === 'desk' && !desk && (
                  <Text prose style={note}>{t('The computer has no theme of its own in use, or its Flowie Desktop is too old to tell. Until then the app follows the phone.')}</Text>
               )}
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Effects')}</Section>
               <Group>
                  <SwitchRow
                     first
                     title={t('Effects of the theme')}
                     hint={inUse.effects ? t('Snow, glass and ornaments of the theme in use') : t('This theme has none. Try Winter or Christmas.')}
                     value={settings.effects}
                     onChange={(effects) => void setSettings({ effects })}
                  />
               </Group>
               <Group>
                  <SwitchRow
                     first
                     title={t('Light vibration')}
                     hint={t('When you answer or send, and when an agent needs you')}
                     value={settings.haptics}
                     onChange={(haptics) => void setSettings({ haptics })}
                  />
               </Group>
               <Text prose style={note}>{t('Everything stands still when the phone asks for less motion.')}</Text>
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Letters')}</Section>
               {pick('face', [['mono', 'Mono'], ['sans', 'Geist']])}
               <Text prose style={note}>{t('What agents write is always in Geist.')}</Text>
            </View>
            <View style={{ gap: 8 }}>
               <Section>{t('Text size in chats')}</Section>
               {pick('chatText', [['small', t('Small')], ['medium', t('Medium')], ['large', t('Large')]])}
            </View>
         </ScrollView>
      </Screen>
   );
}
