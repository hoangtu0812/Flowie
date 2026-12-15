import { ipcRenderer } from 'electron';

const STEP = 24;
// The same list is in preload.ts. VI: Danh sách này cũng có trong preload.ts.
const COLORS = [
   '--container',
   '--foreground',
   '--muted-foreground',
   '--border',
   '--accent',
   '--ring',
];

function setLanguage(lang: 'vi' | 'en') {
   document.documentElement.lang = lang;
   for (const element of document.querySelectorAll<HTMLElement>('[data-vi]')) {
      element.title = element.ariaLabel = element.dataset[lang]!;
   }
}

// These values come from the Flowie page, so only a known language and real colours are taken.
// VI: Các giá trị này đến từ trang Flowie, nên chỉ nhận ngôn ngữ đã biết và đúng là màu.
ipcRenderer.on('theme', (_event, theme) => {
   const { style } = document.documentElement;
   setLanguage(theme?.lang === 'en' ? 'en' : 'vi');
   style.colorScheme = theme?.scheme === 'dark' ? 'dark' : 'light';
   for (const name of COLORS) {
      const color = String(theme?.colors?.[name]);
      if (CSS.supports('color', color)) style.setProperty(name, color);
      else style.removeProperty(name);
   }
});

addEventListener('DOMContentLoaded', () => {
   setLanguage('vi');
   const divider = document.getElementById('divider')!;
   const resize = (width: number) => {
      ipcRenderer.send('width', width);
      localStorage.setItem('width', String(width));
   };
   const saved = Number(localStorage.getItem('width'));
   if (saved) resize(saved);

   divider.addEventListener('pointerdown', (start) => {
      const width = innerWidth;
      const drag = (event: PointerEvent) => resize(width + start.screenX - event.screenX);
      divider.setPointerCapture(start.pointerId);
      divider.addEventListener('pointermove', drag);
      divider.addEventListener(
         'lostpointercapture',
         () => divider.removeEventListener('pointermove', drag),
         { once: true }
      );
   });
   divider.addEventListener('keydown', ({ key }) => {
      if (key === 'ArrowLeft') resize(innerWidth + STEP);
      if (key === 'ArrowRight') resize(innerWidth - STEP);
   });
   const describe = () => divider.setAttribute('aria-valuenow', String(innerWidth));
   addEventListener('resize', describe);
   describe();

   document.getElementById('close')!.addEventListener('click', () => ipcRenderer.send('close'));
});
