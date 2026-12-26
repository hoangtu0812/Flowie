import { parseInstant } from '../../lib/time';

const isVietnamese = (locale: string) => locale.startsWith('vi');

/** Calendar day (`YYYY-MM-DD`) it is now in a time zone. VI: Ngày hiện tại (`YYYY-MM-DD`) ở một múi giờ. */
export const dayIn = (timezone: string, now = new Date()) =>
   new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(now);

/**
 * Wall clock (`YYYY-MM-DDTHH:MM`) an instant shows in a time zone.
 * VI: Giờ đồng hồ (`YYYY-MM-DDTHH:MM`) của một thời điểm ở một múi giờ.
 */
export const wallClock = (timezone: string, instant: Date) =>
   new Intl.DateTimeFormat('sv-SE', {
      timeZone: timezone,
      dateStyle: 'short',
      timeStyle: 'short',
   })
      .format(instant)
      .replace(' ', 'T');

/**
 * The instant a wall clock (`YYYY-MM-DDTHH:MM`) means in a time zone; an invalid Date when it is
 * not one. The offset is read twice because the first guess may fall across a clock change.
 * VI: Thời điểm mà giờ đồng hồ (`YYYY-MM-DDTHH:MM`) chỉ tới ở một múi giờ; sai dạng thì là Date
 * VI: không hợp lệ. Đọc độ lệch hai lần vì lần đầu có thể rơi sang bên kia lúc đổi giờ.
 */
export function wallClockInstant(wall: string, timezone: string) {
   const utc = Date.parse(`${wall}:00Z`);
   if (Number.isNaN(utc)) return new Date(NaN);
   const offset = (time: number) => Date.parse(`${wallClock(timezone, new Date(time))}:00Z`) - time;
   return new Date(utc - offset(utc - offset(utc)));
}

/**
 * The one way a calendar day is shown: `23/12/2026` in Vietnamese, `Dec 23, 2026` in English.
 * `short` drops the year for timeline bars and chart axes. Only the `YYYY-MM-DD` part of the value
 * is read, so a time zone never moves the day.
 * VI: Cách hiện ngày lịch duy nhất: tiếng Việt `23/12/2026`, tiếng Anh `Dec 23, 2026`. `short` bỏ
 * VI: năm cho thanh timeline và trục biểu đồ. Chỉ đọc phần `YYYY-MM-DD` nên múi giờ không làm lệch.
 */
export function formatDay(value: string | null | undefined, locale: string, short = false) {
   const [, year, month, day] = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '') ?? [];
   if (!year) return '—';
   if (isVietnamese(locale)) return short ? `${day}/${month}` : `${day}/${month}/${year}`;
   return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      ...(!short && { year: 'numeric' }),
      timeZone: 'UTC',
   }).format(new Date(`${year}-${month}-${day}T00:00:00Z`));
}

/**
 * A month (`YYYY-MM`) as a heading: `Tháng 1/2026` or `Jan 2026`, and `Tháng 1` or `Jan` without
 * the year.
 * VI: Tháng (`YYYY-MM`) làm tiêu đề: `Tháng 1/2026` hoặc `Jan 2026`, bỏ năm thì là `Tháng 1` hoặc
 * VI: `Jan`.
 */
export function formatMonth(month: string, locale: string, withYear: boolean) {
   const [year, number] = month.split('-');
   if (isVietnamese(locale)) return `Tháng ${Number(number)}${withYear ? `/${year}` : ''}`;
   return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      ...(withYear && { year: 'numeric' }),
      timeZone: 'UTC',
   }).format(new Date(`${month}-01T00:00:00Z`));
}

export function formatDate(value: string | null, locale: string, timezone: string) {
   if (!value) return '—';
   // A calendar date has no instant and must not shift into the previous day.
   if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDay(value, locale);
   const date = parseInstant(value);
   if (!Number.isFinite(date.getTime())) return '—';
   if (isVietnamese(locale)) {
      const time = new Intl.DateTimeFormat('en-GB', {
         hour: '2-digit',
         minute: '2-digit',
         timeZone: timezone,
      }).format(date);
      return `${formatDay(dayIn(timezone, date), locale)} ${time}`;
   }
   return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone,
   }).format(date);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Reads a complete typed day back to `YYYY-MM-DD`, or undefined. Accepts what `formatDay` shows,
 * ISO, and day/month/year (month/day/year in English) with any separator or none (`23122026`).
 * VI: Đọc ngày đã gõ đủ về `YYYY-MM-DD`, sai thì undefined. Nhận đúng dạng `formatDay` hiện, dạng
 * VI: ISO, và ngày/tháng/năm (tiếng Anh là tháng/ngày/năm) với dấu bất kỳ hoặc không dấu.
 */
export function parseDay(text: string, locale: string): string | undefined {
   const typed = text.trim();
   const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(typed);
   const numeric =
      /^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/.exec(typed) ??
      /^(\d{2})(\d{2})(\d{4})$/.exec(typed);
   const named = /^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/i.exec(typed);
   let year: number, month: number, day: number;
   if (iso) [year, month, day] = [+iso[1], +iso[2], +iso[3]];
   else if (numeric) {
      [day, month, year] = [+numeric[1], +numeric[2], +numeric[3]];
      if (!isVietnamese(locale)) [day, month] = [month, day];
   } else if (named)
      [year, month, day] = [
         +named[3],
         MONTHS.indexOf(named[1].slice(0, 3).toLowerCase()) + 1,
         +named[2],
      ];
   else return undefined;
   const date = new Date(Date.UTC(year, month - 1, day));
   // `Date` rolls 31/02 over to March, so the parts must survive the round trip.
   // VI: `Date` đẩy 31/02 sang tháng 3, nên các phần phải giữ nguyên sau khi đổi qua lại.
   if (year < 1900 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
      return undefined;
   return date.toISOString().slice(0, 10);
}

/** JavaScript calendars use Sunday=0; reporting uses Python's Monday=0 convention. */
export const reportWeekStart = (calendarWeekStart: 0 | 1 | 6) => (calendarWeekStart + 6) % 7;
