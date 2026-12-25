// The files of a bot's home or a worktree, narrowed by a search on the computer
// (`mobile.files`), each opening its text (`mobile.readFile`); Markdown shows formatted.
// VI: Các file trong nhà của bot hoặc của một worktree, lọc bằng ô tìm trên máy (`mobile.files`), bấm để
// VI: xem nội dung (`mobile.readFile`); Markdown hiện có định dạng.
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { FileSheet, openFile, type OpenFile } from './file-sheet';
import { newestOnly } from './places';
import { call, isOld } from './store';
import { Text, TextInput } from './text';
import { useColors } from './theme';
import { Connection, Empty, Group, Icon, Screen, Skeleton } from './ui';
import { t } from './words';

// A worktree's files as a tab of their own. VI: File của một worktree thành một tab riêng.
export function FilesScreen({ hostId, worktreeId }: { hostId: string; worktreeId: string }) {
   return (
      <Screen>
         <Connection hostId={hostId} />
         <Files hostId={hostId} worktreeId={worktreeId} />
      </Screen>
   );
}

export function Files({ hostId, worktreeId }: { hostId: string; worktreeId: string }) {
   const { colors } = useColors();
   const [query, setQuery] = useState('');
   const [files, setFiles] = useState<string[] | 'old'>();
   const [open, setOpen] = useState<OpenFile>();
   const [ask] = useState(newestOnly);
   useEffect(() => {
      ask.drop();
      const timer = setTimeout(
         () => ask(call<string[]>(hostId, 'mobile.files', worktreeId, query.trim()), setFiles, (cause) => setFiles(isOld(cause) ? 'old' : [])),
         150
      );
      return () => clearTimeout(timer);
   }, [query]);
   const read = (path: string) => openFile(hostId, worktreeId, path, setOpen);
   if (files === 'old') return <Empty title={t('Update Flowie Desktop')}>{t("This computer's Flowie Desktop is too old to list files on the phone.")}</Empty>;
   return (
      <View style={{ flex: 1 }}>
         <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, margin: 16, height: 48, paddingLeft: 16, borderRadius: 24, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
            <Icon name="Search" size={18} color={colors.muted} />
            <TextInput
               accessibilityLabel={t('Search files')}
               value={query}
               onChangeText={setQuery}
               placeholder={t('Search files')}
               placeholderTextColor={colors.muted}
               autoCapitalize="none"
               autoCorrect={false}
               style={{ flex: 1, fontSize: 16, color: colors.text }}
            />
         </View>
         <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
            <Group>
               {(files ?? []).map((path, index) => (
                  <Pressable
                     key={path}
                     android_ripple={{ color: colors.border }}
                     accessibilityRole="button"
                     onPress={() => read(path)}
                     style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16, borderTopWidth: index ? 1 : 0, borderColor: colors.border }}
                  >
                     <Icon name="FileCheck" size={20} color={colors.muted} />
                     <Text numberOfLines={1} ellipsizeMode="head" style={{ flex: 1, fontSize: 15, color: colors.text }}>
                        {path}
                     </Text>
                     <Icon name="ChevronRight" color={colors.muted} />
                  </Pressable>
               ))}
               {!files && <Skeleton />}
               {files && !files.length && <Text style={{ color: colors.muted, padding: 16 }}>{query.trim() ? t('No matching files') : t('No files')}</Text>}
            </Group>
         </ScrollView>
         <FileSheet file={open} close={() => setOpen(undefined)} />
      </View>
   );
}
