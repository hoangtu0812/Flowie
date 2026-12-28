// Images for the program that runs in a terminal (images.ts): where they come from, and the ones on their way. The computer
// puts the path of each where the person types; none of that comes back here.
// VI: Ảnh cho chương trình chạy trong terminal (images.ts): lấy từ đâu, và các ảnh đang trên đường đi. Máy tính đặt đường dẫn của
// VI: từng ảnh vào chỗ người dùng đang gõ; không có gì về việc đó quay lại đây.
import { useEffect, useRef } from 'react';
import { DraftImages } from './chat-images';
import { addImages, MOST_IMAGES, retryLost } from './images';
import { EMPTY_DRAFT, getState, toast, useStore } from './store';
import { useColors } from './theme';
import { Icon, Sheet, SheetRow } from './ui';
import { t } from './words';

// Whether the images can be picked now; if not, the person is told why. VI: Lúc này có chọn ảnh được không; nếu không thì báo lý do.
export function canSendImages(hostId: string, ptyId: string) {
   const { homes, drafts } = getState();
   const problem = !homes[hostId]
      ? t('Connect to this computer to send images.')
      : !homes[hostId].terminalImages
        ? t('Update Flowie Desktop to send images.')
        : (drafts[`${hostId}:${ptyId}`]?.images.length ?? 0) >= MOST_IMAGES && t('At most {0} images at a time.', MOST_IMAGES);
   if (problem) toast(problem);
   return !problem;
}

// `arrived` runs when an image left the row, as its path is in the terminal then. VI: `arrived` chạy khi một ảnh rời hàng ảnh, vì lúc đó đường dẫn của nó đã ở trong terminal.
export function TerminalImages({ hostId, ptyId, choosing, close, arrived }: { hostId: string; ptyId: string; choosing: boolean; close: () => void; arrived: () => void }) {
   const { colors } = useColors();
   const images = useStore((state) => (state.drafts[`${hostId}:${ptyId}`] ?? EMPTY_DRAFT).images);
   const online = useStore((state) => state.status[hostId] === 'online');
   useEffect(() => {
      if (online) retryLost(hostId, ptyId);
   }, [hostId, ptyId, online]);
   const count = useRef(images.length);
   useEffect(() => {
      if (images.length < count.current) arrived();
      count.current = images.length;
   }, [images.length]);
   return (
      <>
         <DraftImages hostId={hostId} chatId={ptyId} images={images} />
         <Sheet title={t('Send images')} open={choosing} close={close}>
            {(['library', 'camera'] as const).map((from) => (
               <SheetRow
                  key={from}
                  icon={<Icon name={from === 'library' ? 'Image' : 'Camera'} color={colors.text} />}
                  label={from === 'library' ? t('Photo library') : t('Camera')}
                  onPress={() => {
                     close();
                     void addImages(hostId, ptyId, from, true);
                  }}
               />
            ))}
         </Sheet>
      </>
   );
}
