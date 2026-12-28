'use client';

import { useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

const KEY = 'flowie:timeline-list';
const MIN = 220;
const MAX = 640;
const STEP = 16;

const clamp = (width: number) => Math.round(Math.min(MAX, Math.max(MIN, width)));

function initialWidth(): number {
   if (typeof window === 'undefined') return MIN;
   let saved = 0;
   try {
      saved = Number(localStorage.getItem(KEY));
   } catch {
      // No storage: the default width. VI: Không có bộ nhớ: dùng độ rộng mặc định.
   }
   return clamp(saved || Math.min(440, window.innerWidth * 0.27));
}

function remember(width: number) {
   try {
      localStorage.setItem(KEY, String(width));
   } catch {
      // The width still applies to this page. VI: Độ rộng vẫn dùng cho trang đang mở.
   }
}

/**
 * Width of the Timeline's list column: a share of the window at first, then what the person dragged
 * or set with the arrow keys, kept in this browser.
 * VI: Độ rộng cột danh sách của Timeline: ban đầu theo tỉ lệ cửa sổ, sau đó theo mức người dùng
 * VI: kéo hoặc chỉnh bằng phím mũi tên, giữ trong trình duyệt này.
 */
export function useListWidth() {
   const [width, setWidth] = useState(initialWidth);
   const onPointerDown = (event: ReactPointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const from = event.clientX - width;
      let next = width;
      const move = (moved: PointerEvent) => {
         next = clamp(moved.clientX - from);
         setWidth(next);
      };
      const stop = () => {
         window.removeEventListener('pointermove', move);
         window.removeEventListener('pointerup', stop);
         window.removeEventListener('pointercancel', stop);
         remember(next);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
   };
   const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const next = clamp(width + (event.key === 'ArrowLeft' ? -STEP : STEP));
      setWidth(next);
      remember(next);
   };
   return {
      width,
      separator: {
         'role': 'separator',
         'tabIndex': 0,
         'aria-orientation': 'vertical' as const,
         'aria-label': 'Resize the issue column',
         'aria-valuenow': width,
         'aria-valuemin': MIN,
         'aria-valuemax': MAX,
         onPointerDown,
         onKeyDown,
      },
   };
}
