import { fold } from '../../lib/document-tree';

export type TimezoneOption = { zone: string; city: string; offset: string };

// Browsers still list some cities under their old IANA names. VI: Trình duyệt vẫn liệt kê vài thành phố theo tên IANA cũ.
const RENAMED: Record<string, string> = {
   'Asia/Saigon': 'Asia/Ho_Chi_Minh',
   'Asia/Calcutta': 'Asia/Kolkata',
   'Asia/Katmandu': 'Asia/Kathmandu',
   'Asia/Rangoon': 'Asia/Yangon',
   'Europe/Kiev': 'Europe/Kyiv',
};

export const canonicalTimezone = (zone: string) => RENAMED[zone] ?? zone;

/** Current offset, for example "GMT+7". VI: Độ lệch hiện tại, ví dụ "GMT+7". */
export const timezoneOffset = (zone: string, at = new Date()) =>
   new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'shortOffset' })
      .formatToParts(at)
      .find((part) => part.type === 'timeZoneName')!.value;

const minutes = (offset: string) => {
   const [, sign, hours, rest] = /^GMT([+-])(\d+)(?::(\d+))?$/.exec(offset) ?? [];
   return sign ? Number(`${sign}1`) * (Number(hours) * 60 + Number(rest ?? 0)) : 0;
};

export const timezoneOption = (zone: string): TimezoneOption => ({
   zone,
   city: zone.split('/').at(-1)!.replaceAll('_', ' '),
   offset: timezoneOffset(zone),
});

/**
 * Every time zone the browser knows, west to east, plus UTC and the saved one when it is missing.
 * VI: Mọi múi giờ trình duyệt biết, từ tây sang đông, thêm UTC và giá trị đã lưu nếu thiếu.
 */
export function timezoneOptions(saved: string | null): TimezoneOption[] {
   const zones = new Set(['UTC', ...Intl.supportedValuesOf('timeZone')].map(canonicalTimezone));
   if (saved) zones.add(canonicalTimezone(saved));
   return [...zones]
      .map(timezoneOption)
      .sort(
         (left, right) =>
            minutes(left.offset) - minutes(right.offset) || left.city.localeCompare(right.city)
      );
}

/** Every typed word must appear in the city, IANA name or offset. VI: Mọi từ gõ vào phải có trong thành phố, tên IANA hoặc độ lệch. */
export const matchesTimezone = (option: TimezoneOption, query: string) => {
   const extra = option.zone === 'Asia/Ho_Chi_Minh' ? 'Saigon Hanoi Ha Noi Vietnam Viet Nam' : '';
   const text = fold(`${option.city} ${option.zone} ${option.offset} ${extra}`);
   return fold(query)
      .split(/\s+/)
      .every((word) => text.includes(word));
};
