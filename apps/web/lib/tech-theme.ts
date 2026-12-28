import type { Theme } from '@flowie/themes';

// A dense, instrument-like pair of web-only themes (DTD-2217): colours here, fonts, radius and table styling in
// app/globals.css. Kept out of the shared presets, so Flowie Desktop and the phone app are unchanged.
// VI: Cặp theme kiểu bảng điều khiển, chỉ cho bản web (DTD-2217): màu ở đây, font, bo góc và kiểu bảng ở
// VI: app/globals.css. Không nằm trong preset dùng chung, nên Flowie Desktop và app điện thoại giữ nguyên.
const theme = (id: string, label: string, base: Theme['base'], colors: Theme['colors']): Theme => ({
   id,
   label,
   base,
   colors,
});

export const TECH_THEMES: Theme[] = [
   theme('flowie-tech-light', 'Kỹ thuật · Sáng', 'light', {
      background: '#ffffff',
      foreground: '#0f1720',
      card: '#ffffff',
      popover: '#ffffff',
      primary: '#1552f0',
      primaryForeground: '#ffffff',
      muted: '#f1f3f6',
      mutedForeground: '#55616f',
      accent: '#e9edf3',
      border: '#d5dbe3',
      ring: '#1552f0',
      destructive: '#c0211a',
      shellFrame: '#eef1f5',
      sidebarAccent: '#dfe4ec',
      tabActive: '#e3eaf8',
      agentWorking: '#8a5a00',
      agentQuestion: '#a8400b',
      agentDone: '#14713a',
      unread: '#1552f0',
      added: '#14713a',
      removed: '#c0211a',
   }),
   theme('flowie-tech-dark', 'Kỹ thuật · Tối', 'dark', {
      background: '#0c1016',
      foreground: '#dfe6ee',
      card: '#11161e',
      popover: '#131923',
      primary: '#4ab3ff',
      primaryForeground: '#04121f',
      muted: '#151c26',
      mutedForeground: '#8d9aab',
      accent: '#1b2431',
      border: '#232d3b',
      ring: '#4ab3ff',
      destructive: '#ff6b6b',
      shellFrame: '#080b10',
      sidebarAccent: '#141b25',
      tabActive: '#1b2431',
      agentWorking: '#f2b84b',
      agentQuestion: '#ff9466',
      agentDone: '#4fd18b',
      unread: '#4ab3ff',
      added: '#4fd18b',
      removed: '#ff6b6b',
   }),
];
