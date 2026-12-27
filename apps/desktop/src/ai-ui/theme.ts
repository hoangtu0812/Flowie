// Paints AI Workspace with the theme in use (DTD-1783). With no theme it follows the system color scheme;
// with one, the theme's base decides light or dark and its values go on <html> as the known
// CSS variables of paneVars, so a change shows at once without a restart and leaving a theme removes every value
// it set. The daemon sends only "changed"; the theme is read again each time, so it is always the one on disk.
// VI: Vẽ AI Workspace theo theme đang dùng (DTD-1783). Không có theme thì theo chế độ màu của hệ thống;
// VI: có theme thì base của nó quyết định sáng hay tối và các giá trị của nó được đặt lên <html> dưới dạng các biến CSS
// VI: đã biết của paneVars, nên thay đổi hiện ngay không cần khởi động lại, và bỏ theme thì xoá mọi giá trị nó đã đặt.
// VI: Daemon chỉ báo "đã đổi"; theme được đọc lại mỗi lần, nên luôn đúng bản trên đĩa.
import { paneVars, type ActiveTheme } from '../ai/theme-format';
import { api } from './api';
import { showProblem, useApp } from './store';

let pageDark = matchMedia('(prefers-color-scheme: dark)').matches;
let theme: ActiveTheme | null = null;
let set: string[] = [];
// The theme looked at before it is chosen (DTD-2156), null for the system's own look. It is never written down, so an app that ends here
// starts with the theme in use. VI: Theme đang xem thử (DTD-2156), null là theo hệ thống. Không ghi xuống đĩa, nên app tắt lúc này thì
// VI: mở lại vẫn là theme đang dùng.
let preview: ActiveTheme | null | undefined;

function paint() {
   const root = document.documentElement;
   const shown = preview === undefined ? theme : preview;
   for (const name of set) root.style.removeProperty(name);
   const vars = shown ? paneVars(shown) : {};
   for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
   set = Object.keys(vars);
   const dark = shown ? shown.base === 'dark' : pageDark;
   root.classList.toggle('dark', dark);
   useApp.setState({ dark, theme: shown ?? undefined });
}

// The system color scheme used without a custom theme. VI: Chế độ màu hệ thống khi không dùng theme tùy chỉnh.
export function setPageDark(dark: boolean) {
   pageDark = dark;
   paint();
}

// Reads the theme in use again. A daemon from before themes has no such method: the pane then follows the system.
// VI: Đọc lại theme đang dùng. Daemon từ trước khi có theme không có method này: khi đó pane theo hệ thống.
// Only the latest read paints, so an Apply quickly followed by Default cannot end on the older answer.
// VI: Chỉ lần đọc mới nhất được vẽ, nên Áp dụng rồi Mặc định thật nhanh không thể dừng ở câu trả lời cũ.
let reads = 0;
export async function loadTheme() {
   const read = ++reads;
   const found = await api.themes.active().catch(() => null);
   if (read !== reads) return;
   theme = found;
   paint();
}

// The theme in use, whatever is being looked at. VI: Theme đang dùng, dù đang xem thử theme nào.
export const themeInUse = () => theme;
export const systemDark = () => pageDark;

export function previewTheme(next: ActiveTheme | null | undefined) {
   if (next === preview) return;
   preview = next;
   paint();
}

// Kept at once, then written: the window must not go back to the old theme in between. A write that fails shows the one on disk again.
// VI: Giữ ngay rồi mới ghi: cửa sổ không được quay về theme cũ ở giữa. Ghi không được thì hiện lại theme trên đĩa.
export async function keepTheme(chosen: ActiveTheme | null) {
   reads += 1;
   theme = chosen;
   preview = undefined;
   paint();
   await (chosen ? api.themes.apply(chosen.id) : api.themes.reset()).catch(showProblem);
   await loadTheme();
}

export function listenToTheme() {
   api.themes.onChanged(() => void loadTheme());
}
