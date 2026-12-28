// The files of a worktree, only to read: a tree, folder by folder (`mobile.folder`), which gives way to what a
// search finds by name (`mobile.files`) and in the files themselves (`mobile.search`). An older Flowie Desktop has no tree and lists the first names instead.
// VI: Các file của một worktree, chỉ để đọc: cây file mở từng thư mục (`mobile.folder`), nhường chỗ cho kết
// VI: quả khi tìm theo tên (`mobile.files`) và trong chính các file (`mobile.search`). Flowie Desktop cũ chưa có cây file thì liệt kê các tên đầu tiên.
import { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import { base, newestOnly, problemText, routeName, treeLines, type TreeLine } from './places';
import { Pressable } from './press';
import type { PhoneFolder, PhoneFoundLines } from './protocol';
import { call, isOld, navigate, useStore } from './store';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { Connection, Empty, Icon, Screen, SearchField, Section, Skeleton, useOpened, usePull } from './ui';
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

// The lines that hold the words, asked a little later than the names, as the computer reads every file for them; none from an older
// Flowie Desktop. VI: Các dòng chứa những chữ đó, hỏi muộn hơn tên một chút vì máy tính phải đọc mọi file; Flowie Desktop cũ hơn thì không có.
const LEAST_LETTERS = 2;
function useFoundLines(hostId: string, worktreeId: string, query: string) {
   const [found, setFound] = useState<PhoneFoundLines>();
   const [ask] = useState(newestOnly);
   useEffect(() => {
      ask.drop();
      setFound(undefined);
      if (query.length < LEAST_LETTERS) return;
      const timer = setTimeout(() => ask(call<PhoneFoundLines>(hostId, 'mobile.search', worktreeId, query), setFound, () => setFound({ lines: [] })), 350);
      return () => clearTimeout(timer);
   }, [hostId, worktreeId, query]);
   return found;
}

function LineFound({ path, line, text, query, onPress }: PhoneFoundLines['lines'][number] & { query: string; onPress: () => void }) {
   const { colors } = useColors();
   const shown = text.trimStart();
   const at = shown.toLowerCase().indexOf(query.toLowerCase());
   return (
      <Pressable
         android_ripple={{ color: colors.border }}
         accessibilityRole="button"
         accessibilityLabel={`${path}, ${t('Line')} ${line}: ${shown}`}
         onPress={onPress}
         style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 12, overflow: 'hidden' }}
      >
         <Text numberOfLines={1} ellipsizeMode="head" style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{`${path}:${line}`}</Text>
         <Text numberOfLines={2} style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.text }}>
            {at < 0 ? shown : [shown.slice(0, at), <Text key="found" style={{ color: colors.link, fontWeight: '500' }}>{shown.slice(at, at + query.length)}</Text>, shown.slice(at + query.length)]}
         </Text>
      </Pressable>
   );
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
            <Text numberOfLines={1} ellipsizeMode="middle" style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>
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
function TreeRow({ line, here, onPress }: { line: TreeLine; here: boolean; onPress: () => void }) {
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
         style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingLeft, paddingRight: 14, borderRadius: 12, overflow: 'hidden', backgroundColor: here ? colors.subtle : undefined }}
      >
         <Icon name={folder ? (open ? 'ChevronDown' : 'ChevronRight') : 'FileText'} size={20} color={colors.muted} />
         <Text numberOfLines={1} ellipsizeMode="middle" style={{ flex: 1, fontSize: 14, lineHeight: 20, fontWeight: folder ? '500' : '400', color: colors.text }}>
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
         (cause) => setHeld((now) => ({ ...now, [path]: now[path] ?? problemText(cause) }))
      );
   const loadAll = () => Promise.all(['', ...open].map(load));
   const pull = usePull(loadAll);
   useEffect(() => {
      if (online) void loadAll();
   }, [online]);
   const [shown] = useOpened();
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
         renderItem={({ item }) => <TreeRow line={item} here={shown?.name === 'file' && !item.folder && shown.path === item.path} onPress={() => press(item)} />}
      />
   );
}

export function Files({ hostId, worktreeId }: { hostId: string; worktreeId: string }) {
   const { colors } = useColors();
   const known = useStore((state) => !!state.homes[hostId]);
   const place = useStore((state) => routeName({ name: 'files', hostId, worktreeId }, state.homes[hostId]).place);
   const hasTree = useStore((state) => !!state.homes[hostId]?.folders);
   const [query, setQuery] = useState('');
   const words = query.trim();
   const tree = hasTree && !words;
   const files = useFound(hostId, known && !tree ? worktreeId : undefined, words);
   const inside = useFoundLines(hostId, worktreeId, words);
   const read = (path: string, line?: number) => navigate({ name: 'file', hostId, worktreeId, path, line });
   if (files === 'old') return <Empty title={t('Update Flowie Desktop')}>{t("This computer's Flowie Desktop is too old to list files on the phone.")}</Empty>;
   return (
      <View style={{ flex: 1 }}>
         <View style={{ paddingHorizontal: 16, paddingVertical: 10 }}>
            <SearchField label={t('Search file names and contents')} value={query} change={setQuery} />
         </View>
         {/* Kept under the results, so the folders are as they were after a search. VI: Vẫn giữ bên dưới kết quả, để sau khi tìm các thư mục còn như cũ. */}
         {hasTree && (
            <View style={{ flex: 1, display: tree ? 'flex' : 'none' }}>
               <Tree hostId={hostId} worktreeId={worktreeId} read={read} />
            </View>
         )}
         {!tree && (
            <FlatList
               data={files ? [...files, ...(inside?.lines ?? [])] : []}
               keyExtractor={(one) => (typeof one === 'string' ? one : `${one.path}:${one.line}`)}
               keyboardShouldPersistTaps="handled"
               contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 16 }}
               renderItem={({ item, index }) =>
                  typeof item === 'string' ? (
                     <FileRow path={item} onPress={() => read(item)} />
                  ) : (
                     <>
                        {index === files?.length && (
                           <View style={{ paddingTop: 12, paddingLeft: 10 }}>
                              <Section>{inside?.more ? t('In the files, first {0} lines', inside.lines.length) : t('In the files')}</Section>
                           </View>
                        )}
                        <LineFound {...item} query={words} onPress={() => read(item.path, item.line)} />
                     </>
                  )
               }
               ListEmptyComponent={files && (inside || words.length < LEAST_LETTERS) ? <Text style={{ color: colors.muted, padding: 16 }}>{words ? t('No matching files in {0}', place) : t('No files')}</Text> : <Skeleton />}
            />
         )}
      </View>
   );
}
