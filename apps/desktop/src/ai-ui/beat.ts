// The one beat of everything that moves for as long as it is there: the ring of an agent at work, the dots and the clock of its turn, the
// landscape behind a chat (DTD-2353). A frame of this window costs a processor some milliseconds however little of it changed, and an endless
// animation asks for sixty a second, with `steps()` too. So these are held, and moved on together: many of them cost one frame.
// The light round what waits for the person is left alone: it is large, slow, and in sight only until they answer.
// VI: Nhịp chung của mọi thứ chuyển động mãi khi còn hiện: vòng xoay của agent đang làm, chấm và đồng hồ của lượt, phong cảnh sau chat
// VI: (DTD-2353). Mỗi khung hình của cửa sổ này tốn bộ xử lý vài mili giây dù chỉ đổi rất ít, và hiệu ứng lặp mãi đòi sáu mươi khung hình mỗi
// VI: giây, dùng `steps()` cũng vậy. Vì thế chúng bị giữ lại và cùng tiến một lúc: nhiều hiệu ứng chỉ tốn một khung hình.
// VI: Ánh sáng quanh thứ đang chờ người dùng thì để yên: nó lớn, chậm, và chỉ hiện tới khi họ trả lời.
import { useApp } from './store';

const BEAT = 125;
const steps = new Map<() => void, number>();
let beats = 0;
let timer: ReturnType<typeof setInterval> | undefined;

function beat() {
   // The pane is never throttled, so it must stand still by itself while the window is put away.
   // VI: Pane không bao giờ bị giảm tốc nên phải tự đứng yên khi cửa sổ được cất đi.
   const seen = useApp.getState().shown !== false;
   beats += 1;
   const endless = document.getAnimations().filter((one) => one instanceof CSSAnimation && one.effect?.getTiming().iterations === Infinity);
   // Each goes on by one step and not to the time on the clock: a beat that comes a little late would now and then skip one of the eight
   // dots of `Running`, or leave it where it was.
   // All are looked at before any is moved: a look after a move makes the page work out its styles once more for each of them.
   // VI: Mỗi thứ tiến đúng một nấc chứ không theo giờ đồng hồ: nhịp tới trễ một chút thì thỉnh thoảng sẽ bỏ qua một trong tám chấm của
   // VI: `Running`, hoặc để nó đứng nguyên.
   // VI: Xem hết rồi mới cho tiến: xem sau khi đã có thứ tiến thì trang phải tính lại kiểu dáng thêm một lần cho từng thứ.
   const due: [Animation, number][] = [];
   const fresh: Animation[] = [];
   for (const one of endless) {
      const on = (one.effect as KeyframeEffect).target;
      if (!on || on.matches('[data-ask] > .light > i')) continue;
      if (one.playState === 'running') fresh.push(one);
      const every = Number(on.closest<HTMLElement>('[data-beat]')?.dataset.beat ?? 1);
      if (seen && beats % every === 0 && !on.closest('[data-still]') && on.checkVisibility({ visibilityProperty: true })) due.push([one, Number(one.currentTime ?? 0) + BEAT]);
   }
   for (const one of fresh) one.pause();
   for (const [one, time] of due) one.currentTime = time;
   if (seen) for (const [step, every] of steps) if (beats % every === 0) step();
   if (seen && (endless.length || steps.size)) return;
   clearInterval(timer);
   timer = undefined;
}
const start = () => void (timer ??= setInterval(beat, BEAT));

// Whatever begins to move starts the beat, and so does a window that is seen again. What lies in `data-beat="3"` takes
// a step on every third beat only, no longer than the others': a longer one would make a dashed line seem to run backwards.
// VI: Thứ gì bắt đầu chuyển động thì nhịp chạy, và cửa sổ được thấy lại cũng vậy. Thứ nằm trong `data-beat="3"` chỉ
// VI: đi một nấc ở mỗi ba nhịp, và nấc đó không dài hơn nấc của thứ khác: dài hơn thì nét đứt nhìn như chạy ngược.
export function listenToMovement() {
   addEventListener('animationstart', start);
   useApp.subscribe(({ shown }, was) => shown !== was.shown && start());
}

// Calls `step` on every beat, or on every eighth for once a second, while the window can be seen, until the answer is called.
// VI: Gọi `step` ở mỗi nhịp, hoặc mỗi tám nhịp nếu cần một lần một giây, khi cửa sổ còn thấy được, tới khi gọi hàm trả về.
export function onBeat(step: () => void, every = 1) {
   steps.set(step, every);
   start();
   return () => void steps.delete(step);
}
