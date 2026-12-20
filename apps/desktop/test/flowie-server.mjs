import { createServer } from 'node:http';

// A signed-in account for the electron tests that exercise local workspace features.
// VI: Tài khoản đã đăng nhập cho các test Electron kiểm tra tính năng workspace cục bộ.
export function signedInServer(other) {
   return createServer((request, response) => {
      switch (request.url) {
         case '/flowie/api/v1/users/me':
            return response.writeHead(200, { 'Content-Type': 'application/json' }).end(
               JSON.stringify({ data: { id: 'tester' } })
            );
         // English, as the account's language: the app resends it whenever the pane loads, so a test's own
         // app:theme cannot be overwritten by the default Vietnamese.
         // VI: Tiếng Anh, là ngôn ngữ của tài khoản: app gửi lại mỗi khi pane tải, nên app:theme do test gửi không bị
         // VI: tiếng Việt mặc định ghi đè.
         case '/flowie/api/v1/users/me/ui-preferences':
            return response.writeHead(200, { 'Content-Type': 'application/json' }).end(
               JSON.stringify({ data: { values: { locale: 'en' } } })
            );
         case '/flowie/api/v1/workspaces/me':
            return response.writeHead(200, { 'Content-Type': 'application/json' }).end(
               JSON.stringify({ data: [{ workspace: { id: 'acme', slug: 'acme' } }] })
            );
         default:
            if (other) return other(request, response);
            response.writeHead(404).end();
      }
   });
}
