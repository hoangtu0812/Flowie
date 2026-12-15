import { ipcRenderer } from 'electron';

addEventListener('DOMContentLoaded', () => {
   const element = (id: string) => document.getElementById(id)!;
   const text = element('text') as HTMLInputElement;
   const count = element('count');
   const find = (forward: boolean, again: boolean) => {
      if (!text.value) count.textContent = '';
      ipcRenderer.send('find', text.value, forward, again);
   };

   text.addEventListener('input', () => find(true, false));
   text.addEventListener('keydown', (event) => {
      // Enter also ends a word in some Vietnamese keyboards.
      // VI: Enter cũng dùng để chốt chữ ở một số bộ gõ tiếng Việt.
      if (event.key === 'Enter' && !event.isComposing) find(!event.shiftKey, true);
   });
   element('previous').addEventListener('click', () => find(false, true));
   element('next').addEventListener('click', () => find(true, true));
   element('close').addEventListener('click', () => ipcRenderer.send('close'));
   addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.isComposing) ipcRenderer.send('close');
   });

   ipcRenderer.on('open', () => {
      text.select();
      if (text.value) find(true, false);
   });
   ipcRenderer.on('found', (_event, active: number, matches: number) => {
      if (text.value) count.textContent = `${active}/${matches}`;
   });
});
