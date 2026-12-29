// Settings › Credits and licences (DTD-2288): what the app follows and is made of, and the licence of each, all inside the app.
// build-engines.mjs makes the list. The same page shows the list and, with `at`, one licence.
// VI: Cài đặt › Ghi công và giấy phép (DTD-2288): những gì app làm theo và được làm từ đó, cùng giấy phép của từng thứ, tất cả nằm trong
// VI: app. build-engines.mjs tạo danh sách. Cùng một trang cho xem danh sách và, khi có `at`, một giấy phép.
import { useMemo } from 'react';
import { FlatList, Platform, SectionList, StyleSheet, View } from 'react-native';
import { NOTICES, type Notice } from './notices.generated';
import { openLink } from './links';
import { paragraphs } from './notice-text';
import { Pressable } from './press';
import { navigate } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { Button, Icon, Screen, Section } from './ui';
import { t, w } from './words';

const PARTS: [Notice['part'], string][] = [
   ['design', w('Design the app follows')],
   ['letters', w('Letters')],
   ['icons', w('Icons and logos')],
   ['app', w('Libraries')],
   ['android', w('Android libraries')],
   ['google', w('Inside Google’s libraries')],
];
const SECTIONS = PARTS.filter(([part]) => Platform.OS === 'android' || (part !== 'android' && part !== 'google')).map(([part, title]) => ({
   title,
   data: NOTICES.flatMap((notice, at) => (notice.part === part ? [{ ...notice, at }] : [])),
}));

const styles = StyleSheet.create({
   row: { overflow: 'hidden', borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, borderTopWidth: 1 },
   first: { borderTopWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
   last: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomLeftRadius: 12, borderBottomRightRadius: 12 },
});

function List() {
   const { colors } = useColors();
   return (
      <SectionList
         sections={SECTIONS}
         keyExtractor={({ at }) => String(at)}
         stickySectionHeadersEnabled={false}
         contentContainerStyle={{ padding: 16, paddingTop: 0 }}
         renderSectionHeader={({ section }) => (
            <View style={{ paddingTop: 20, paddingBottom: 8 }}>
               <Section>{t(section.title)}</Section>
            </View>
         )}
         renderItem={({ item, index, section }) => {
            const [first, last] = [!index, index === section.data.length - 1];
            return (
               // One card for a part, drawn row by row, as a long list is. VI: Mỗi phần là một thẻ, vẽ theo từng dòng như một danh sách dài.
               <View style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }, first && styles.first, last && styles.last]}>
                  <Pressable
                     android_ripple={{ color: colors.border }}
                     accessibilityRole="button"
                     accessibilityLabel={[item.names.slice(0, 3).map(([name]) => name).join(', '), item.names.length > 3 && t('{0} in all', item.names.length), item.licence].filter(Boolean).join(', ')}
                     onPress={() => navigate({ name: 'notices', at: item.at, title: item.names[0][0] })}
                     style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingHorizontal: 16, paddingVertical: 8 }}
                  >
                     <View style={{ flex: 1 }}>
                        <Text numberOfLines={2} style={{ fontSize: 16, lineHeight: 22, color: colors.text }}>{item.names.map(([name]) => name).join(', ')}</Text>
                        {!!item.licence && <Text style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{item.licence}</Text>}
                     </View>
                     <Icon name="ChevronRight" size={18} color={colors.muted} />
                  </Pressable>
               </View>
            );
         }}
      />
   );
}

function Licence({ notice }: { notice: Notice }) {
   const { colors } = useColors();
   const text = useMemo(() => paragraphs(notice.text), [notice]);
   const { link } = notice;
   return (
      <FlatList
         data={text}
         keyExtractor={(_, index) => String(index)}
         contentContainerStyle={{ padding: 16, paddingTop: 8, gap: 12 }}
         ListHeaderComponent={
            <View style={{ gap: 12, paddingBottom: 4 }}>
               <Text selectable style={{ color: colors.muted, fontSize: 13, lineHeight: 19 }}>{notice.names.map((one) => one.filter(Boolean).join(' ')).join('\n')}</Text>
               {link && (
                  <>
                     <Text prose style={{ color: colors.text, fontSize: 14, lineHeight: 21 }}>{t('{0}. Its maker keeps the terms on the web.', notice.licence)}</Text>
                     <Button wide variant="secondary" label={t('Read the terms')} onPress={() => openLink(link)} />
                  </>
               )}
            </View>
         }
         renderItem={({ item }) =>
            item.rule ? <View style={{ height: 1, backgroundColor: colors.border }} /> : <Text prose selectable style={{ color: colors.text, fontSize: 14, lineHeight: 21 }}>{item.text}</Text>
         }
      />
   );
}

export function Notices({ at }: { at?: number }) {
   return <Screen>{at === undefined ? <List /> : <Licence notice={NOTICES[at]} />}</Screen>;
}
