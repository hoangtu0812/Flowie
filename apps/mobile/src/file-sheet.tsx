// One file of a worktree as text, in a sheet: from its files, a search, and a path tapped in a terminal.
// VI: Một file của worktree dạng chữ, trong một bảng: từ các file của nó, từ tìm kiếm, và từ đường dẫn được chạm trong terminal.
import { View } from 'react-native';
import { Markdown } from './markdown';
import { problemText } from './places';
import { call, isOld } from './store';
import { Text } from './text';
import { MONO, useColors } from './theme';
import { Sheet, Skeleton } from './ui';
import { t } from './words';

export type OpenFile = { path: string; text?: string; problem?: string };

export function openFile(hostId: string, worktreeId: string, path: string, show: (file: OpenFile) => void) {
   show({ path });
   void call<string>(hostId, 'mobile.readFile', worktreeId, path).then(
      (text) => show({ path, text }),
      (cause) => show({ path, problem: isOld(cause) ? t('Update Flowie Desktop on this computer to open files.') : problemText(cause, true) })
   );
}

export function FileSheet({ file, close }: { file?: OpenFile; close: () => void }) {
   const { colors } = useColors();
   return (
      <Sheet title={file?.path.split('/').at(-1) ?? ''} open={!!file} close={close}>
         <View style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
            {file?.problem ? (
               <Text style={{ color: colors.error }}>{file.problem}</Text>
            ) : file?.text === undefined ? (
               <Skeleton rows={3} />
            ) : /\.(md|markdown)$/i.test(file.path) ? (
               <Markdown selectable text={file.text} />
            ) : (
               <Text selectable style={{ color: colors.text, fontFamily: MONO, fontSize: 13, lineHeight: 19 }}>
                  {file.text.slice(0, 200_000)}
               </Text>
            )}
         </View>
      </Sheet>
   );
}
