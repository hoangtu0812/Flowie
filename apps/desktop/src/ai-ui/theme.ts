// Paints AI Workspace with the theme in use (DTD-1783). With no theme it follows the Flowie page's light or dark
// look, as it always did; with one, the theme's base decides light or dark and its values go on <html> as the known
// CSS variables of themeVars, so a change shows at once without a restart and leaving a theme removes every value
// it set. The daemon sends only "changed"; the theme is read again each time, so it is always the one on disk.
// VI: Vẽ AI Workspace theo theme đang dùng (DTD-1783). Không có theme thì theo sáng/tối của trang Flowie như trước nay;
// VI: có theme thì base của nó quyết định sáng hay tối và các giá trị của nó được đặt lên <html> dưới dạng các biến CSS
// VI: đã biết của themeVars, nên thay đổi hiện ngay không cần khởi động lại, và bỏ theme thì xoá mọi giá trị nó đã đặt.
// VI: Daemon chỉ báo "đã đổi"; theme được đọc lại mỗi lần, nên luôn đúng bản trên đĩa.
import { themeVars, type ActiveTheme } from '../ai/theme-format';
import { api } from './api';
import { useApp } from './store';

let pageDark = matchMedia('(prefers-color-scheme: dark)').matches;
let theme: ActiveTheme | null = null;
let set: string[] = [];

function paint() {
   const root = document.documentElement;
   for (const name of set) root.style.removeProperty(name);
   const vars = theme ? themeVars(theme) : {};
   for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
   set = Object.keys(vars);
   const dark = theme ? theme.base === 'dark' : pageDark;
   root.classList.toggle('dark', dark);
   useApp.setState({ dark, theme: theme ?? undefined });
}

// The Flowie page's own light or dark, used while no theme is applied. VI: Sáng/tối của trang Flowie, dùng khi chưa áp dụng theme.
export function setPageDark(dark: boolean) {
   pageDark = dark;
   paint();
}

// Reads the theme in use again. A daemon from before themes has no such method: the pane then follows the page.
// VI: Đọc lại theme đang dùng. Daemon từ trước khi có theme không có method này: khi đó pane theo trang.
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

export function listenToTheme() {
   api.themes.onChanged(() => void loadTheme());
}
