// What one terminal sent, as another one is to get it (DTD-2112). Only what the person typed or pasted goes on: xterm also sends
// answers to its own program's questions (where the cursor is, what terminal this is, the mouse, the focus), which would
// reach the other shells as typed text. Nothing is returned for those.
// VI: Thứ một terminal vừa gửi, theo dạng một terminal khác cần nhận (DTD-2112). Chỉ thứ người dùng gõ hoặc dán mới đi tiếp: xterm còn gửi
// VI: câu trả lời cho chương trình của riêng nó (con trỏ ở đâu, đây là terminal gì, chuột, focus), và chúng sẽ tới shell khác như chữ
// VI: được gõ. Với những thứ đó thì không trả về gì.
const ANSWER = /^\x1b(?:\][^]*|P[^]*|\[(?:[IO]|<[\d;]+[Mm]|M[^]{3}|[?>=][\d;]*(?:\$y|[cnuRS])|\d+;\d+\$y|0n|[\d;]+[Rt]))$/;
const PASTED = /^\x1b\[200~([^]*)\x1b\[201~$/;

export function relayed(data: string, to: { bracketedPasteMode: boolean; applicationCursorKeysMode: boolean }): string | undefined {
   if (ANSWER.test(data)) return undefined;
   const pasted = PASTED.exec(data)?.[1] ?? (/\r[^]/.test(data) && !data.includes('\x1b') ? data : undefined);
   if (pasted !== undefined) return to.bracketedPasteMode ? `\x1b[200~${pasted}\x1b[201~` : pasted;
   // The arrows, Home and End are written another way for a program that asked for it. VI: Phím mũi tên, Home và End được viết theo cách khác cho chương trình đã yêu cầu.
   return data.replace(/\x1b[[O]([ABCDHF])/g, `\x1b${to.applicationCursorKeysMode ? 'O' : '['}$1`);
}
