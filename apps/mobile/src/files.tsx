// The files of a bot's home or a worktree, only to read: a tree, folder by folder (`mobile.folder`), which gives way to what a
// search by name finds (`mobile.files`). An older Flowie Desktop has no tree and lists the first names instead.
// VI: Các file trong nhà của bot hoặc của một worktree, chỉ để đọc: cây file mở từng thư mục (`mobile.folder`), nhường chỗ cho kết
// VI: quả khi tìm theo tên (`mobile.files`). Flowie Desktop cũ chưa có cây file thì liệt kê các tên đầu tiên.
import { useEffect, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { FileSheet, openFile, type OpenFile } from './file-sheet';
import { base, filePlace, newestOnly, treeLines, type TreeLine } from './places';
import type { PhoneFolder } from './protocol';
import { call, isOld, useStore } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { Connection, Empty, Icon, Screen, SearchField, Skeleton, usePull } from './ui';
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

// The files a search finds in one place, asked 150 ms after the last key; undefined while on their way, and when `worktreeId` is
// left out. VI: Các file mà lần tìm thấy ở một nơi, hỏi sau phím cuối 150 ms; là undefined khi đang tải, và khi không có `worktreeId`.
export function useFound(hostId: string, worktreeId: string | undefined, query: string) {
   const [files, setFiles] = useState<string[] | 'old'>();
   const [ask] = useState(newestOnly);
   useEffect(() => {
      ask.drop();
      if (!worktreeId) return setFiles(undefined);
      const timer = setTimeout(() => ask(call<string[]>(hostId, 'mobile.files', worktreeId, query), setFiles, (cause) => setFiles(isOld(cause) ? 'old' : [])), 150);
      return () => clearTimeout(timer);
   }, [hostId, worktreeId, query]);
   return files;
}

export function FileRow({ path, onPress }: { path: string; onPress: () => void }) {
   const { colors } = useColors();
   const folder = path.slice(0, -base(path).length - 1);
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         onPress={onPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 14, paddingVertical: 5, borderRadius: 12, overflow: 'hidden' }}
      >
         <Icon name="FileText" size={20} color={colors.muted} />
         <View style={{ flex: 1 }}>
            <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontSize: 15, lineHeight: 20, color: colors.text }}>
               {base(path)}
            </Text>
            {!!folder && (
               <Text numberOfLines={1} ellipsizeMode="head" style={{ fontSize: 13, lineHeight: 17, color: colors.muted }}>
                  {folder}
               </Text>
            )}
         </View>
      </Pressable>
   );
}

const INDENT = 18;
function TreeRow({ line, onPress }: { line: TreeLine; onPress: () => void }) {
   const { colors } = useColors();
   const { name, depth, folder, open, note } = line;
   const paddingLeft = 14 + Math.min(depth, 10) * INDENT;
   if (note === 'loading') return <Skeleton rows={depth ? 1 : 6} />;
   if (note) {
      return (
         <Text style={{ paddingLeft: paddingLeft + 32, paddingRight: 16, paddingVertical: 10, fontSize: 14, lineHeight: 19, color: note === 'problem' ? colors.error : colors.muted }}>
            {note === 'problem' ? name : note === 'empty' ? t('No files') : t('There is more in this folder. Search by name to find it.')}
         </Text>
      );
   }
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityState={folder ? { expanded: open } : undefined}
         onPress={onPress}
         style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingLeft, paddingRight: 14, borderRadius: 12, overflow: 'hidden' }}
      >
         <Icon name={folder ? (open ? 'ChevronDown' : 'ChevronRight') : 'FileText'} size={20} color={colors.muted} />
         <Text numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, fontSize: 15, lineHeight: 20, fontWeight: folder ? '500' : '400', color: colors.text }}>
            {name}
         </Text>
      </Pressable>
   );
}

// Each folder is read when it is opened, and again when it is opened anew, when the list is pulled down, and after the connection
// was lost. VI: Mỗi thư mục được đọc khi mở ra, và đọc lại khi mở lần nữa, khi kéo danh sách xuống, và sau khi mất kết nối.
function Tree({ hostId, worktreeId, read }: { hostId: string; worktreeId: string; read: (path: string) => void }) {
   const online = useStore((state) => state.status[hostId] === 'online');
   const [open, setOpen] = useState<string[]>([]);
   const [held, setHeld] = useState<Record<string, PhoneFolder | string | undefined>>({});
   const load = (path: string) =>
      call<PhoneFolder>(hostId, 'mobile.folder', worktreeId, path).then(
         (folder) => setHeld((now) => ({ ...now, [path]: folder })),
         (cause: Error) => setHeld((now) => ({ ...now, [path]: now[path] ?? cause.message }))
      );
   const loadAll = () => Promise.all(['', ...open].map(load));
   const pull = usePull(loadAll);
   useEffect(() => {
      if (online) void loadAll();
   }, [online]);
   const press = ({ path, folder, open: shown }: TreeLine) => {
      if (!folder) return read(path);
      setOpen((now) => (shown ? now.filter((one) => one !== path) : [...now, path]));
      if (!shown) void load(path);
   };
   return (
      <FlatList
         data={treeLines(held, open)}
         keyExtractor={({ key }) => key}
         refreshControl={pull}
         contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 16 }}
         renderItem={({ item }) => <TreeRow line={item} onPress={() => press(item)} />}
      />
   );
}

export function Files({ hostId, worktreeId }: { hostId: string; worktreeId: string }) {
   const { colors } = useColors();
   const known = useStore((state) => !!state.homes[hostId]);
   const place = useStore((state) => filePlace({ name: 'files', hostId, worktreeId }, state.homes[hostId])?.name);
   const hasTree = useStore((state) => !!state.homes[hostId]?.folders);
   const [query, setQuery] = useState('');
   const [file, setFile] = useState<OpenFile>();
   const words = query.trim();
   const tree = hasTree && !words;
   const files = useFound(hostId, known && !tree ? worktreeId : undefined, words);
   const read = (path: string) => openFile(hostId, worktreeId, path, setFile);
   if (files === 'old') return <Empty title={t('Update Flowie Desktop')}>{t("This computer's Flowie Desktop is too old to list files on the phone.")}</Empty>;
   return (
      <View style={{ flex: 1 }}>
         <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
            <SearchField label={t('Search files')} value={query} change={setQuery} />
         </View>
         {/* Kept under the results, so the folders are as they were after a search. VI: Vẫn giữ bên dưới kết quả, để sau khi tìm các thư mục còn như cũ. */}
         {hasTree && (
            <View style={{ flex: 1, display: tree ? 'flex' : 'none' }}>
               <Tree hostId={hostId} worktreeId={worktreeId} read={read} />
            </View>
         )}
         {!tree && (
            <FlatList
               data={files ?? []}
               keyExtractor={(path) => path}
               keyboardShouldPersistTaps="handled"
               contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 16 }}
               renderItem={({ item }) => <FileRow path={item} onPress={() => read(item)} />}
               ListEmptyComponent={files ? <Text style={{ color: colors.muted, padding: 16 }}>{words ? t('No matching files in {0}', place) : t('No files')}</Text> : <Skeleton />}
            />
         )}
         <FileSheet file={file} close={() => setFile(undefined)} />
      </View>
   );
}
