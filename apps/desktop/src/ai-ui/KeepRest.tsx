// A part of the window that fails to draw shows this in its place, so the rest goes on (DTD-2043). The root records the
// error (main.tsx).
// VI: Phần nào của cửa sổ vẽ lỗi thì hiện khối này tại chỗ, để phần còn lại vẫn chạy (DTD-2043). Root ghi lại lỗi (main.tsx).
import { Component, useContext, type ReactNode } from 'react';
import { api } from './api';
import { useSay } from './store';
import { InTile, PaneBar } from './Tile';
import { Button } from './ui';

export class KeepRest extends Component<{ whole?: boolean; children: ReactNode }, { failed: boolean }> {
   state = { failed: false };
   static getDerivedStateFromError() {
      return { failed: true };
   }
   render() {
      return this.state.failed ? <Failed whole={this.props.whole} again={() => this.setState({ failed: false })} /> : this.props.children;
   }
}

function Failed({ whole, again }: { whole?: boolean; again: () => void }) {
   const say = useSay();
   const tile = useContext(InTile);
   return (
      <div className="flex h-full min-h-0 w-full flex-1 flex-col bg-background text-foreground">
         {tile && <PaneBar />}
         <div role="alert" data-failed-part className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-[13px]">
            <b className="text-[15px] font-semibold">
               {whole ? say({ vi: 'Flowie gặp lỗi khi vẽ cửa sổ', en: 'Flowie could not draw the window' }) : say({ vi: 'Tab này gặp lỗi', en: 'This tab ran into an error' })}
            </b>
            <p className="m-0 max-w-[420px] text-muted-foreground">
               {say({
                  vi: 'Terminal và agent vẫn chạy. Lỗi đã được ghi trên máy này; lưu file ở Settings › Chung.',
                  en: 'Terminals and agents still run. The error was recorded on this computer; save the file from Settings › General.',
               })}
            </p>
            <div className="flex gap-2">
               <Button primary onClick={again}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button>
               {whole && <Button onClick={api.app.relaunch}>{say({ vi: 'Khởi động lại Flowie', en: 'Restart Flowie' })}</Button>}
            </div>
         </div>
      </div>
   );
}
