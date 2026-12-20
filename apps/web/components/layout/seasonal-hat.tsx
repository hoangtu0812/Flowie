'use client';

import { SantaHat } from '@flowie/themes/seasonal';
import { useWebSeasonal } from '@/store/shared-theme-store';

export function SeasonalHat({ className }: { className?: string }) {
   return useWebSeasonal()?.hat ? <SantaHat className={className} /> : null;
}
