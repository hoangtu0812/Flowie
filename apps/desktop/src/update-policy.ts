// How Flowie updates itself in the background, as chosen in Settings › General › Updates: Off (no background
// check), Check (look and say so, download when asked) or Install (look and download, as Flowie always did), and a
// delay in days before a new release is offered at all. The delay and the behaviour only steer the background check
// every 4 hours; Check for Updates, which a person asks for, always looks at once and downloads what it finds.
// Kept free of Electron so the rules can be tested on their own (test/update-policy-unit.test.mjs).
// VI: Cách Flowie tự cập nhật trong nền, theo lựa chọn ở Settings › General › Updates: Off (không kiểm tra nền), Check (tìm
// VI: và báo, tải khi được yêu cầu) hoặc Install (tìm và tải, như Flowie vẫn làm), cùng số ngày chờ trước khi một bản mới
// VI: được đưa ra. Độ trễ và cách cập nhật chỉ điều khiển lần kiểm tra nền mỗi 4 giờ; Check for Updates, do người dùng
// VI: yêu cầu, luôn tìm ngay và tải bản tìm thấy. Không phụ thuộc Electron để kiểm thử riêng các quy tắc
// VI: (test/update-policy-unit.test.mjs).

export type UpdateBehavior = 'off' | 'check' | 'install';
export const UPDATE_BEHAVIORS: readonly UpdateBehavior[] = ['off', 'check', 'install'];
export const UPDATE_DELAYS = [0, 1, 3, 7] as const;
export type UpdateDelay = (typeof UPDATE_DELAYS)[number];
export type UpdatePolicy = { behavior: UpdateBehavior; delayDays: UpdateDelay };

// Install with no delay is what Flowie did before this setting existed. VI: Install không chờ là cách Flowie làm trước khi có cài đặt này.
export const UPDATE_DEFAULTS: UpdatePolicy = { behavior: 'install', delayDays: 0 };

const DAY = 24 * 60 * 60 * 1000;

// What the background check does with a version it found: wait (too new for the delay, or a release date it cannot
// read while a delay is set), offer it (Check) or download it (Install).
// VI: Lần kiểm tra nền làm gì với bản tìm thấy: chờ (còn quá mới so với độ trễ, hoặc có độ trễ mà không đọc được ngày phát
// VI: hành), báo có bản mới (Check) hay tải về (Install).
export function backgroundStep(policy: UpdatePolicy, releaseDate: string | undefined, now: number) {
   if (policy.delayDays) {
      const released = Date.parse(releaseDate ?? '');
      if (!Number.isFinite(released) || now - released < policy.delayDays * DAY) return 'wait' as const;
   }
   return policy.behavior === 'check' ? ('offer' as const) : ('download' as const);
}
