// A port nothing listens on now, chosen by the system, for the phone server a test starts.
// VI: Một cổng hiện không ai nghe, do hệ thống chọn, cho server điện thoại mà test mở.
import { createServer } from 'node:net';

export function freePort() {
   return new Promise((resolve, reject) => {
      const server = createServer();
      server.on('error', reject);
      server.listen(0, '0.0.0.0', () => {
         const { port } = server.address();
         server.close(() => resolve(port));
      });
   });
}
