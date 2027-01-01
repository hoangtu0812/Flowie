// Stands between the phone and nginx, and breaks the line when asked. VI: Đứng giữa điện thoại và nginx, và làm đứt đường truyền khi được yêu cầu.
import { connect, createServer } from 'node:net';
export function gate(port, to) {
   const it = { away: false, lose: undefined, cut: undefined, asked: [], open: new Set(), lost: 0, drop: () => it.open.forEach((one) => one.destroy()) };
   createServer((phone) => {
      if (it.away) return phone.destroy();
      const server = connect(to, '127.0.0.1'); let sent = 0, last = '', doomed = false;
      it.open.add(phone); const end = () => (it.open.delete(phone), phone.destroy(), server.destroy()); for (const one of [phone, server]) one.on('error', end).on('close', end);
      phone.on('data', (data) => {
         const line = /^(GET|POST|PUT|PATCH|DELETE) (\S+) HTTP/.exec(data.subarray(0, 600).toString('latin1'));
         if (line) { last = `${line[1]} ${line[2].replace(/\?.*/, '')}`; sent = 0; it.asked.push(last); doomed = !!it.lose?.test(last); }
         sent += data.length;
         // Broken off in the middle of what is sent. VI: Đứt giữa lúc đang gửi.
         if (it.cut && it.cut.test(last) && sent > 300_000) return (it.lost++, end());
         server.write(data);
      });
      // The server has done it, and its answer never comes. VI: Máy chủ đã làm xong, và câu trả lời không bao giờ tới.
      server.on('data', (data) => { if (doomed) return (it.lost++, end()); phone.write(data); });
   }).listen(port, '127.0.0.1');
   return it;
}
