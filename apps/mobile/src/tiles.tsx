// The tiles that are neither a chat, a terminal nor Git: a file to read, a web page to open on the phone, and what only the computer can show;
// and the workers of a chat, over its messages.
// VI: Các ô không phải chat, terminal hay Git: file để đọc, trang web để mở trên điện thoại, và những gì chỉ máy tính hiện được; cùng các
// VI: worker của một chat, nằm trên các tin nhắn của nó.
import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, View } from 'react-native';
import { codeOf, Inked } from './code';
import { diffLines } from './diff';
import { openLink } from './links';
import { Markdown } from './markdown';
import { groupOf, isLocalAddress, problemText, tabOf, type Row } from './places';
import type { PhoneCode } from './protocol';
import { call, isOld, show, toast, useStore } from './store';
import { TabRow } from './tab-row';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { Button, Connection, Empty, Icon, Screen, Skeleton } from './ui';
import { t } from './words';

const MOST_LINES = 5000;
// A list whose rows wrap cannot jump to a row it has not drawn, so one opened at a line starts there, a few lines above it, and shows those
// before on request. VI: Danh sách có dòng xuống hàng không nhảy được tới dòng chưa vẽ, nên khi mở ở một dòng thì nó bắt đầu ngay tại đó, trên vài
// VI: dòng, và hiện các dòng phía trước khi được yêu cầu.
const ABOVE = 4;
const EARLIER = 200;
// A file of a worktree, with the lines that changed since the last commit marked. VI: Một file của worktree, các dòng đã đổi từ commit gần nhất được đánh dấu.
export function FilePage({ hostId, worktreeId, path, line }: { hostId: string; worktreeId: string; path: string; line?: number }) {
   const [from, setFrom] = useState(Math.max(0, (line ?? 1) - 1 - ABOVE));
   const { colors } = useColors();
   const online = useStore((state) => state.status[hostId] === 'online');
   const [code, setCode] = useState<PhoneCode>();
   const [problem, setProblem] = useState('');
   const [changed, setChanged] = useState<ReadonlySet<number>>(new Set());
   useEffect(() => {
      if (!online) return;
      void call<string | PhoneCode>(hostId, 'mobile.readFile', worktreeId, path, true).then(
         (next) => {
            setCode(codeOf(next));
            setProblem('');
         },
         (cause) => setProblem(isOld(cause) ? t('Update Flowie Desktop on this computer to open files.') : problemText(cause, true))
      );
      call<string>(hostId, 'mobile.diff', worktreeId, path, false).then(
         (diff) => setChanged(new Set(diffLines(diff).flatMap(({ kind, at }) => (kind === 'add' && at ? [at] : [])))),
         () => {}
      );
   }, [online]);
   const lines = useMemo(() => code?.text.split('\n', MOST_LINES) ?? [], [code]);
   // Markdown is read as a page, unless one of its lines was asked for. VI: Markdown được đọc như một trang, trừ khi có một dòng được yêu cầu.
   const isPage = !line && /\.(md|markdown)$/i.test(path);
   return (
      <Screen page menu={code && [{ icon: 'Copy', label: t('Copy the whole file'), onPress: () => void Clipboard.setStringAsync(code.text).then(() => toast(t('Copied'))) }]}>
         <Connection hostId={hostId} />
         {problem ? (
            <Empty title={t('Cannot show this file')}>{problem}</Empty>
         ) : !code ? (
            <Skeleton />
         ) : isPage ? (
            <ScrollView contentContainerStyle={{ padding: 16 }}>
               <Markdown selectable text={code.text} />
            </ScrollView>
         ) : (
            <FlatList
               data={lines.slice(from)}
               keyExtractor={(_, index) => String(from + index)}
               maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
               ListHeaderComponent={
                  from ? (
                     <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}>
                        <Button wide variant="secondary" label={t('Show the lines above')} onPress={() => setFrom(Math.max(0, from - EARLIER))} />
                     </View>
                  ) : undefined
               }
               contentContainerStyle={{ paddingVertical: 8 }}
               renderItem={({ item, index: at }) => {
                  const index = from + at;
                  return (
                  <View style={{ flexDirection: 'row', paddingRight: 12, backgroundColor: index + 1 === line ? colors.subtle : changed.has(index + 1) ? colors.addedFill : undefined }}>
                     <Text style={{ width: 44, paddingRight: 10, textAlign: 'right', fontFamily: MONO, fontSize: 13, lineHeight: 21, color: colors.muted, opacity: 0.7 }}>{index + 1}</Text>
                     <Text selectable style={{ flex: 1, fontFamily: MONO, fontSize: 13, lineHeight: 21, color: colors.text }}><Inked text={item} runs={code.colours?.[index]} /></Text>
                  </View>
                  );
               }}
            />
         )}
      </Screen>
   );
}

// A tile the phone cannot draw. A web page of the internet opens in the phone's own browser; an address of the computer itself does not, and
// nothing of the page is sent. VI: Ô mà điện thoại không vẽ được. Trang web trên internet mở bằng trình duyệt của chính điện thoại; địa chỉ của
// VI: riêng máy tính thì không, và không có gì của trang được gửi đi.
export function TilePage({ hostId, worktreeId, tabId }: { hostId: string; worktreeId: string; tabId: string }) {
   const { colors } = useColors();
   const tab = useStore((state) => tabOf({ name: 'tile', hostId, worktreeId, tabId }, state.homes[hostId])?.tab);
   const link = tab?.kind === 'browser' ? tab.path : undefined;
   const isLocal = !!link && isLocalAddress(link);
   return (
      <Screen page>
         <Connection hostId={hostId} />
         {!tab ? (
            <Empty title={t('This tab is no longer open')} />
         ) : !link ? (
            <Empty title={t('Shown on the computer only')}>{t('Bring it to the front there with ⋯.')}</Empty>
         ) : (
            <ScrollView contentContainerStyle={{ gap: 14, padding: 14 }}>
               <View style={{ padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
                  <Text style={{ fontSize: 17, lineHeight: 23, fontWeight: '600', color: colors.text }}>{tab.label || link}</Text>
                  <Text selectable style={{ fontSize: 14, lineHeight: 21, color: colors.muted }}>{link}</Text>
               </View>
               <Button wide variant="primary" label={t('Open on this phone')} disabled={isLocal} onPress={() => openLink(link)} />
               <Text style={{ paddingHorizontal: 13, paddingVertical: 11, borderRadius: 12, overflow: 'hidden', fontSize: 14, lineHeight: 20, color: colors.text, backgroundColor: colors.subtle }}>
                  {isLocal ? t('This address lives on the computer, so the phone cannot open it.') : t('Opens in the phone’s own browser, without the computer’s sign-ins.')}
               </Text>
            </ScrollView>
         )}
      </Screen>
   );
}

// The chats that work for this one, each a tap away, folded to a line. VI: Các chat đang làm việc cho chat này, mỗi chat cách một lần chạm, gập được thành một dòng.
export function Crew({ hostId, row }: { hostId: string; row: Row }) {
   const { colors } = useColors();
   const [open, setOpen] = useState(true);
   const done = row.crew.filter(({ state }) => groupOf(state) === 'done').length;
   return (
      <View style={{ marginHorizontal: 12, marginBottom: 4, borderRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', backgroundColor: colors.card }}>
         <Pressable android_ripple={{ color: colors.border }} accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 14 }}>
            <Icon name="Network" size={18} color={colors.text} />
            <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: colors.text }}>{row.crew.length === 1 ? t('1 worker, {0} done', done) : t('{0} workers, {1} done', row.crew.length, done)}</Text>
            <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={18} color={colors.muted} />
         </Pressable>
         {open && (
            <ScrollView style={{ maxHeight: 260, borderTopWidth: 1, borderColor: colors.border }} contentContainerStyle={{ padding: 3 }}>
               {row.crew.map((worker) => (
                  <TabRow key={worker.key} hostId={hostId} row={worker} small onPress={() => show(worker.route)} />
               ))}
            </ScrollView>
         )}
      </View>
   );
}
