// Reads agent session history away from the app's main thread (session-history.ts): the first reading
// of hundreds of sessions takes seconds, which would freeze the window. It keeps its readings between
// requests, so later ones read only what changed.
// VI: Đọc lịch sử phiên agent ngoài luồng chính của app (session-history.ts): lần đọc đầu hàng trăm phiên mất vài giây,
// VI: đủ làm cửa sổ đứng. Worker giữ kết quả giữa các yêu cầu, nên lần sau chỉ đọc phần đã đổi.
import { parentPort } from 'node:worker_threads';
import { listSessions, sessionByKey, transcriptOf } from './session-history';

parentPort?.on('message', (message: { id: number; kind: 'list' | 'transcript'; key?: string }) => {
   try {
      if (message.kind === 'list') {
         parentPort?.postMessage({ id: message.id, value: listSessions() });
      } else {
         const session = sessionByKey(String(message.key));
         parentPort?.postMessage({ id: message.id, value: session ? transcriptOf(session) : [] });
      }
   } catch (cause) {
      parentPort?.postMessage({ id: message.id, error: String((cause as Error)?.message ?? cause) });
   }
});
