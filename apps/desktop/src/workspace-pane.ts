import { ipcRenderer } from 'electron';

const STEP = 24;

addEventListener('DOMContentLoaded', () => {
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
