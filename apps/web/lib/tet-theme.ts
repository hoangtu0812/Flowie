import { PRESETS, type Theme } from '@flowie/themes';
import { TECH_THEMES } from './tech-theme';

// Tet Dinh Mui 2027 is a web-only season (DTD-2200): these two themes stay out of the shared presets, so Flowie
// Desktop and the phone app are unchanged.
// VI: Tết Đinh Mùi 2027 chỉ dành cho bản web (DTD-2200): hai theme này không nằm trong preset dùng chung, nên
// Flowie Desktop và app điện thoại giữ nguyên.
const theme = (id: string, label: string, base: Theme['base'], colors: Theme['colors']): Theme => ({
   id,
   label,
   base,
   colors,
});

export const TET_THEMES: Theme[] = [
   theme('flowie-tet-xuan', 'Tết · Xuân', 'light', {
      background: '#fffaf2',
      foreground: '#3a1a14',
      card: '#ffffff',
      popover: '#fffffff0',
      primary: '#b4232f',
      primaryForeground: '#fff7e8',
      muted: '#fbeedd',
      mutedForeground: '#7a5648',
      accent: '#fde7cf',
      border: '#efd9bd',
      ring: '#c8901a',
      destructive: '#c62828',
      shellFrame: '#fbeedb',
      sidebarAccent: '#f7dfc2',
      tabActive: '#f3d4ae',
      agentWorking: '#8a5a00',
      agentQuestion: '#b04a12',
      agentDone: '#22703f',
      unread: '#b4232f',
      added: '#22703f',
      removed: '#c62828',
   }),
   theme('flowie-tet-giao-thua', 'Tết · Giao thừa', 'dark', {
      background: '#1d0b10',
      foreground: '#fff2dc',
      card: '#2a1118',
      popover: '#2a1118f5',
      primary: '#ffc85c',
      primaryForeground: '#2a0a0e',
      muted: '#35161f',
      mutedForeground: '#e0c2b4',
      accent: '#45202b',
      border: '#552a34',
      ring: '#ffc85c',
      destructive: '#ff8a8a',
      shellFrame: '#14070b',
      sidebarAccent: '#2f131b',
      tabActive: '#45202b',
      agentWorking: '#ffc85c',
      agentQuestion: '#ff9d7a',
      agentDone: '#8fdca5',
      unread: '#ffc85c',
      added: '#8fdca5',
      removed: '#ff8a8a',
   }),
];

export const WEB_THEMES: Theme[] = [...TET_THEMES, ...TECH_THEMES, ...PRESETS];

export const isTetTheme = (id: string) => TET_THEMES.some((item) => item.id === id);

// The season closes at the end of Ram thang Gieng, 20 February 2027. VI: Mùa Tết hết vào cuối Rằm tháng Giêng.
export const isTetSeason = () => new Date() < new Date(2027, 1, 21);

export const TET_DECORATIONS = ['branches', 'lanterns', 'petals', 'tray'] as const;
export type TetDecoration = (typeof TET_DECORATIONS)[number];
