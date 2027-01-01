// Files and pictures that go with a message between people (DTD-2336): choosing them, and the row of those waiting in the message box. What is allowed,
// the upload and taking a file back are Desktop's own rules (people.generated.ts).
// VI: Tệp và ảnh đi cùng một tin giữa người với người (DTD-2336): chọn chúng, và hàng các tệp đang chờ trong ô soạn. Mức cho phép, việc tải lên và rút tệp
// VI: lại là đúng luật của Desktop (people.generated.ts).
import { Directory, File, Paths } from 'expo-file-system';
import { useState } from 'react';
import { ActivityIndicator, Image, Platform, ScrollView, View } from 'react-native';
import { choosePhotos, redraw } from './images';
import { panelsGone } from './overlay';
import type { File as Chosen } from './people-calls';
import { attachFiles, detachFile, FILE_MOST, MOST_FILES, usePeople, type Draft } from './people.generated';
import { fileSize, PICTURE } from './people-text.generated';
import { toast } from './store';
import { Text } from './text';
import { useColors } from './theme';
import { Icon, IconButton, Sheet, SheetRow } from './ui';
import { t } from './words';

// Copies of this run only: a draft is not kept when the app ends, so what an earlier run left is of no use to anybody.
// VI: Chỉ có bản sao của lần chạy này: bản nháp không được giữ khi app tắt, nên những gì lần chạy trước để lại không còn ích gì cho ai.
let folder: Directory | undefined;
let copies = 0;
function emptyFolder() {
   if (!folder) {
      folder = new Directory(Paths.cache, 'chat-files');
      if (folder.exists) folder.delete();
      folder.create();
   }
   const one = new Directory(folder, `${++copies}`);
   one.create();
   return one;
}
const given = (file: File, name: string, type: string): Chosen => ({ name, type, size: file.size, uri: file.uri, arrayBuffer: () => file.arrayBuffer() });

// A photo is drawn anew, smaller and without the place it was taken at; a moving picture stays as it is.
// VI: Ảnh được vẽ lại, nhỏ hơn và không còn nơi chụp; ảnh động thì giữ nguyên.
async function photos(from: 'library' | 'camera', room: number) {
   const chosen: Chosen[] = [];
   for (const { uri, fileName, mimeType } of await choosePhotos(from, room)) {
      const name = (fileName ?? 'photo').replace(/\.\w+$/, '');
      try {
         chosen.push(mimeType === 'image/gif' ? given(new File(uri), `${name}.gif`, mimeType) : given(new File((await redraw(uri)).uri), `${name}.jpg`, 'image/jpeg'));
      } catch {
         toast(t('{0} could not be read', fileName ?? t('The photo')));
      }
   }
   return chosen;
}
// Android hands over an address without the file's name. A copy carries it, and stays readable while the message is written; one that is too large is not copied first.
// VI: Android đưa một địa chỉ không có tên tệp. Bản sao thì có tên, và vẫn đọc được trong lúc soạn tin; tệp quá lớn thì không sao chép trước.
async function files() {
   await panelsGone();
   const { result } = await File.pickFileAsync({ multipleFiles: true });
   const chosen: Chosen[] = [];
   for (const file of (result ?? []).slice(0, MOST_FILES + 1)) {
      const called = Platform.OS === 'android' ? t('The chosen file') : file.name;
      try {
         if (file.size > FILE_MOST) {
            chosen.push(given(file, called, file.type));
            continue;
         }
         const place = emptyFolder();
         await file.copy(place);
         const copy = place.list().find((one): one is File => one instanceof File);
         if (!copy) throw new Error();
         chosen.push(given(copy, copy.name, file.type || copy.type));
      } catch {
         toast(t('{0} could not be read', called));
      }
   }
   return chosen;
}

export function AttachSheet({ id, open, close }: { id: string; open: boolean; close: () => void }) {
   const { colors } = useColors();
   const choose = async (from: 'library' | 'camera' | 'files') => {
      close();
      const room = MOST_FILES - (usePeople.getState().drafts[id]?.files.length ?? 0);
      if (room <= 0) return toast(t('A message takes at most {0} files.', MOST_FILES));
      try {
         const chosen = await (from === 'files' ? files() : photos(from, room));
         if (chosen.length) attachFiles(id, chosen);
      } catch (cause) {
         toast(`${t('Could not open your files')}: ${(cause as Error).message}`);
      }
   };
   return (
      <Sheet title={t('Attach')} open={open} close={close}>
         <SheetRow icon={<Icon name="Image" color={colors.text} />} label={t('Photo library')} onPress={() => void choose('library')} />
         <SheetRow icon={<Icon name="Camera" color={colors.text} />} label={t('Camera')} onPress={() => void choose('camera')} />
         <SheetRow icon={<Icon name="FileText" color={colors.text} />} label={t('File on this phone')} about={t('Up to {0} files, {1} each', MOST_FILES, fileSize(FILE_MOST))} onPress={() => void choose('files')} />
      </Sheet>
   );
}

export function DraftFiles({ id, files }: { id: string; files: Draft['files'] }) {
   const { colors } = useColors();
   return (
      <ScrollView horizontal accessibilityLabel={t('Files of this message')} keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, padding: 4 }}>
         {files.map(({ key, file, done }) => (
            <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 250, paddingLeft: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}>
               <View style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}>
                  {!done ? <ActivityIndicator size="small" color={colors.muted} /> : PICTURE.test(file.type) && file.uri ? <Thumb uri={file.uri} /> : <Icon name="FileText" size={20} color={colors.muted} />}
               </View>
               <View accessible style={{ flexShrink: 1, paddingVertical: 4 }}>
                  <Text prose numberOfLines={1} ellipsizeMode="middle" style={{ fontSize: 14, lineHeight: 20, color: colors.text }}>{file.name}</Text>
                  <Text prose accessibilityLiveRegion="polite" style={{ fontSize: 13, lineHeight: 18, color: colors.muted }}>{done ? fileSize(file.size) : t('Uploading…')}</Text>
               </View>
               <IconButton quiet name="X" size={16} label={t('Remove {0}', file.name)} onPress={() => detachFile(id, key)} />
            </View>
         ))}
      </ScrollView>
   );
}
function Thumb({ uri }: { uri: string }) {
   const [broken, setBroken] = useState(false);
   const { colors } = useColors();
   return broken ? <Icon name="Image" size={20} color={colors.muted} /> : <Image accessible={false} source={{ uri }} resizeMethod="resize" onError={() => setBroken(true)} style={{ width: 32, height: 32, borderRadius: 8 }} />;
}
