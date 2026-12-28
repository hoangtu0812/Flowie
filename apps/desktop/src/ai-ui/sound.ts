// A short sound when an agent in another tile needs the person or ended its turn while Flowie is in front (DTD-2271). The daemon says
// when (notices.ts): the same thing is either told by the computer's notification or here, never both. Off unless chosen in Settings.
// The sounds are made here, two notes each, so there is no file and no licence to keep.
// VI: Một âm ngắn khi agent ở ô khác cần người dùng hoặc xong lượt trong lúc Flowie đang ở phía trước (DTD-2271). Daemon báo lúc nào
// VI: (notices.ts): một việc hoặc do thông báo của máy tính báo, hoặc báo ở đây, không bao giờ cả hai. Tắt cho tới khi được bật trong Settings.
// VI: Âm được tạo ngay tại đây, mỗi âm hai nốt, nên không có file và không có giấy phép phải giữ.
import type { Heard, Place } from '../ai/notices';
import { runsAt, useFlows } from './flows';
import { agentSettings, frontTab } from './store';

const TOGETHER = 1500;
const NOTES: Record<Heard, [number, number]> = { needs: [660, 880], done: [784, 523] };
let last: { at: number; kind: Heard } | undefined;

export function play(kind: Heard) {
   // Closed once it has rung: an open one keeps the sound device, and with it the computer, awake. VI: Đóng khi kêu xong: để mở thì thiết bị âm thanh, và cả máy, không ngủ được.
   const context = new AudioContext();
   NOTES[kind].forEach((frequency, index) => {
      const at = context.currentTime + index * 0.14;
      const [note, volume] = [context.createOscillator(), context.createGain()];
      note.frequency.value = frequency;
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(0.16, at + 0.015);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
      note.connect(volume).connect(context.destination);
      note.start(at);
      note.stop(at + 0.4);
      if (index) note.onended = () => void context.close();
   });
}

// Agents that finish close together ring once; one that needs the person is still heard after them.
// VI: Các agent xong sát nhau chỉ kêu một lần; agent cần người dùng thì vẫn được nghe ngay sau chúng.
export function heard(kind: Heard, place: Place) {
   const settings = agentSettings();
   if (!(kind === 'needs' ? settings.soundNeeds : settings.soundDone)) return;
   const front = frontTab();
   if (front && (place.tabId ? front.id === place.tabId : !!place.chatId && front.chatId === place.chatId)) return;
   // The Flow tile in front shows the question itself. VI: Ô Quy trình ở trước mặt đã hiện chính câu hỏi đó.
   if (place.flow && front?.contentType === 'flow' && runsAt(useFlows.getState().runs, front.worktreeId).some(({ id }) => id === place.flow)) return;
   const now = Date.now();
   if (last && now - last.at < TOGETHER && (kind === 'done' || last.kind === 'needs')) return;
   last = { at: now, kind };
   play(kind);
}
