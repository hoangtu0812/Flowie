import { app, BaseWindow, WebContentsView } from 'electron';

// Installed copies always open the real server: an environment variable on someone's machine must
// not be able to point the app at a look-alike sign-in page.
// VI: Bản đã cài luôn mở server thật: một biến môi trường trên máy người dùng không được phép trỏ
// VI: app tới một trang đăng nhập giả.
const FLOWIE_URL =
   (!app.isPackaged && process.env.FLOWIE_DESKTOP_URL) || 'https://poc-dtd.bsr.com.vn/flowie';

function openWindow() {
   const window = new BaseWindow({ width: 1280, height: 800, title: 'Flowie' });
   const flowie = new WebContentsView();
   window.contentView.addChildView(flowie);

   const fillWindow = () => {
      const [width, height] = window.getContentSize();
      flowie.setBounds({ x: 0, y: 0, width, height });
   };
   fillWindow();
   window.on('resize', fillWindow);

   // BaseWindow does not own the pages inside it; without this the page outlives its window.
   // VI: BaseWindow không sở hữu trang bên trong; thiếu dòng này trang vẫn chạy sau khi đóng cửa sổ.
   window.on('closed', () => flowie.webContents.close());

   flowie.webContents.loadURL(FLOWIE_URL).catch((error) => console.error(error));
}

void app.whenReady().then(openWindow);
