// What the Home column says about an open item of a bot, without the app (DTD-1738): what a Waiting item waits
// for, as one short line for the list.
// VI: Cột Home nói gì về một việc đang mở của bot, không cần app (DTD-1738): việc Waiting đang chờ gì, thành một
// VI: dòng ngắn cho danh sách.

// The first line of the item's note, markdown marks dropped and cut to `max` characters; empty when the bot
// wrote no note. The full note stays in the item's detail.
// VI: Dòng đầu của note, bỏ dấu markdown và cắt còn `max` ký tự; rỗng khi bot không ghi note. Note đầy đủ nằm
// VI: trong chi tiết của việc.
export function waitingOn(note?: string, max = 60) {
   const line =
      (note ?? '')
         .split('\n')
         .map((text) => text.replace(/^[\s>#*-]+/, '').replace(/[*_`]/g, '').trim())
         .find(Boolean) ?? '';
   return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
