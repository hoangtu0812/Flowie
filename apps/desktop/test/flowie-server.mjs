import { createServer } from 'node:http';

// The app from source shows Vietnamese; every test that imports this file reads its English text.
// VI: App chạy từ mã nguồn hiện tiếng Việt; mọi test import file này đọc chữ tiếng Anh của app.
process.env.FLOWIE_DESKTOP_LANG = 'en';

// Stands at the address of Flowie's links. The app itself asks it nothing (session.test.mjs); `other` answers what a
// test's own stand-ins ask.
// VI: Đứng ở địa chỉ các link Flowie. Bản thân app không hỏi nó gì (session.test.mjs); `other` trả lời những gì bản giả
// VI: của test hỏi.
export const flowieServer = (other = (_request, response) => response.writeHead(404).end()) => createServer(other);
