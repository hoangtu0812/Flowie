// Settings: a page of two columns. On the left, Back to app, a search over every section in both
// languages, and the sections in groups (General; Agents; App) with shortcuts to the Mobile and Automations pages;
// on the right, the breadcrumb "Settings › <section>", the close button and the section itself. The sections keep
// their behaviour; General holds the version and Check for updates (workspace.ts, the gear menu's channels).
// VI: Settings: trang hai cột. Bên trái là Back to app, ô tìm trên mọi mục bằng cả hai ngôn ngữ, và các mục
// VI: theo nhóm (General; Agents; App) cùng lối tắt tới trang Mobile và Automations; bên phải là breadcrumb
// VI: "Settings › <mục>", nút đóng và nội dung mục. Các mục giữ nguyên hành vi; General có phiên bản và nút kiểm tra bản
// VI: mới (workspace.ts, các kênh của menu bánh răng).
import {
   ArrowLeft,
   Bell,
   Brain,
   CalendarClock,
   ChevronRight,
   Gauge,
   Globe,
   House,
   Palette,
   RefreshCw,
   Search,
   Smartphone,
   Sparkles,
   SquareKanban,
   Workflow,
   X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { KINDS } from '../ai/readable';
import { PromptLine } from './Prompts';
import { paneVars, type ThemeEffects, type ThemeEntry } from '../ai/theme-format';
import type { AgentAccount, AgentId, Settings, UsageAgent } from '../ai/types';
import { linuxOf } from '../ai/wsl';
import { api, RequestFailed } from './api';
import {
   AGENT_NAMES,
   openSettings,
   setDefaultAgent,
   setEffects,
   NOTICE_DEFAULTS,
   refresh,
   saveSettings,
   setNoticeSettings,
   setUsageSettings,
   showProblem,
   useApp,
   useSay,
} from './store';
import { AgentSettingsPage, AGENTS_TEXT } from './SettingsAgents';
import { FlowieSettings, FLOWIE_TEXT } from './FlowieSettings';
import { MemorySettings, MEMORY_TEXT } from './SettingsMemory';
import { OrchestrationSettings, ORCHESTRATION_TEXT } from './SettingsOrchestration';
import { LAYOUT_TEXT, LayoutChoice } from './Layouts';
import { Heading, withCode, type Words } from './settings-ui';
import { plain } from './palette-match';
import { AgentLogo, Button, cn, IconButton } from './ui';
import { nameOf } from './ThemePicker';
import { EffectsLayer, FrostDecoration, frostStyle, useFrost, useThemeEffects } from './effects';

export type SectionId = 'general' | 'flowie' | 'agents' | 'memory' | 'orchestration' | 'appearance' | 'notifications' | 'usage';

// Every fixed label of every section, in both languages: the sections show these and search looks through these,
// so whatever a person reads on a section, in either language, finds it.
// VI: Mọi nhãn cố định của mọi mục, bằng hai ngôn ngữ: các mục hiện đúng những nhãn này và ô tìm xét đúng những nhãn
// VI: này, nên chữ nào người dùng đọc thấy trong một mục, ở ngôn ngữ nào, cũng tìm ra mục đó.
const TEXT = {
   general: {
      updates: { vi: 'Cập nhật', en: 'Updates' },
      aCopyRunFrom: { vi: 'Bản chạy từ mã nguồn không tự cập nhật.', en: 'A copy run from source does not update itself.' },
      theAppLooksFor: { vi: 'App tự tìm bản mới mỗi 4 giờ và hỏi trước khi khởi động lại.', en: 'The app looks for a new version every 4 hours and asks before it restarts.' },
      restartToUpdate: { vi: 'Khởi động lại để cập nhật', en: 'Restart to update' },
      check: { vi: 'Kiểm tra', en: 'Check' },
      download: { vi: 'Tải về', en: 'Download' },
      updateBehavior: { vi: 'Cách cập nhật', en: 'Update behavior' },
      off: { vi: 'Tắt', en: 'Off' },
      checkMode: { vi: 'Chỉ báo', en: 'Check' },
      install: { vi: 'Tự cài', en: 'Install' },
      offAbout: { vi: 'Không tự tìm bản mới; chỉ tìm khi bạn bấm Kiểm tra.', en: 'Does not look for updates; only when you press Check.' },
      checkAbout: { vi: 'Tìm trong nền và báo khi có bản mới; bạn bấm Tải về.', en: 'Checks in the background and tells you when an update is out; you press Download.' },
      installAbout: { vi: 'Tìm và tải trong nền, rồi hỏi trước khi khởi động lại.', en: 'Checks and downloads in the background, then asks before it restarts.' },
      updateDelay: { vi: 'Chờ trước khi cập nhật', en: 'Update delay' },
      daysToWait: { vi: 'Số ngày chờ sau khi một bản mới phát hành; nút Kiểm tra luôn tìm ngay.', en: 'Days to wait before offering a new release; Check always looks at once.' },
      noDelay: { vi: 'Không chờ', en: 'No delay' },
      workspaces: { vi: 'Workspace', en: 'Workspaces' },
      workspaceFolder: { vi: 'Thư mục workspace', en: 'Workspace folder' },
      workspaceInWsl: { vi: 'Riêng dự án trong WSL: worktree nằm trong thư mục <tên dự án>-worktrees, cạnh dự án.', en: 'For projects inside WSL, worktrees go in a <project>-worktrees folder beside the project.' },
      change: { vi: 'Đổi…', en: 'Change…' },
      folderPerProject: { vi: 'Thư mục theo dự án', en: 'Folder per project' },
      folderPerProjectAbout: { vi: 'Mỗi dự án một thư mục con cho các worktree của nó.', en: 'Each project gets a subfolder for its worktrees.' },
      branchPrefix: { vi: 'Tiền tố nhánh', en: 'Branch prefix' },
      branchPrefixAbout: { vi: 'Nhánh mới có dạng <tiền tố>/<tên>.', en: 'New branches are named <prefix>/<name>.' },
      gitUserName: { vi: 'Tên người dùng git', en: 'Git user name' },
      custom: { vi: 'Tuỳ chỉnh', en: 'Custom' },
      none: { vi: 'Không có', en: 'None' },
      customPrefix: { vi: 'Tiền tố tuỳ chỉnh', en: 'Custom prefix' },
      save: { vi: 'Lưu', en: 'Save' },
      worktreesFromOtherTools: { vi: 'Worktree từ công cụ khác', en: 'Worktrees from other tools' },
      noneHidden: { vi: 'Không có worktree nào đang ẩn.', en: 'None hidden.' },
      showThem: { vi: 'Hiện lại', en: 'Show them' },
      links: { vi: 'Liên kết luôn mở không hỏi', en: 'Links that open without asking' },
      linksAbout: { vi: 'Các trang bạn đã chọn "Luôn mở" khi app hỏi. Bỏ một trang thì lần sau app hỏi lại.', en: 'Sites you chose to always open when the app asked. Remove one and the app asks again.' },
      noLinks: { vi: 'Chưa có trang nào; app hỏi trước khi mở trang lạ.', en: 'None yet; the app asks before it opens an unknown site.' },
      remove: { vi: 'Bỏ', en: 'Remove' },
      errors: { vi: 'Lỗi đã ghi', en: 'Recorded errors' },
      errorsAbout: { vi: 'Ghi trên máy này, không gửi đi đâu. File chỉ có loại lỗi và chỗ xảy ra trong mã của Flowie, không có nội dung chat, khoá hay đường dẫn.', en: 'Kept on this computer and sent nowhere. The file holds the kind of error and where in Flowie’s code it happened, no chat text, keys or paths.' },
      saveFile: { vi: 'Lưu file…', en: 'Save file…' },
   },
   flowie: FLOWIE_TEXT,
   agents: AGENTS_TEXT,
   memory: MEMORY_TEXT,
   appearance: {
      ...LAYOUT_TEXT,
      inUse: { vi: 'Đang dùng', en: 'In use' },
      defaultFollowFlowie: { vi: 'Mặc định — theo Flowie', en: 'Default — follow Flowie' },
      lightOrDarkAs: { vi: 'Sáng hay tối theo trang Flowie. Agent đổi được theme bằng `flowie theme`.', en: 'Light or dark as the Flowie page is. Agents can change the theme with `flowie theme`.' },
      choose: { vi: 'Xem thử và chọn…', en: 'Preview and choose…' },
      useDefault: { vi: 'Về mặc định', en: 'Use default' },
      dark: { vi: 'Tối', en: 'Dark' },
      light: { vi: 'Sáng', en: 'Light' },
      builtIn: { vi: 'Dựng sẵn', en: 'Built-in' },
      custom: { vi: 'Tự tạo', en: 'Custom' },
      copyJson: { vi: 'Sao chép JSON', en: 'Copy JSON' },
      delete: { vi: 'Xoá', en: 'Delete' },
      apply: { vi: 'Áp dụng', en: 'Apply' },
      importThemeJson: { vi: 'Nhập theme (JSON)…', en: 'Import theme (JSON)…' },
      themeEffects: { vi: 'Hiệu ứng theme', en: 'Theme effects' },
      snowOrRain: { vi: 'Tuyết/mưa rơi sau chat và khung nhập kính mờ của theme đang dùng. Tự tắt khi hệ thống bật giảm chuyển động.', en: 'Snow or rain behind chats and the frosted composer of the theme in use. Off when the system asks for reduced motion.' },
      noEffects: { vi: 'Theme đang dùng không có hiệu ứng; thử theme Winter.', en: 'The theme in use has no effects; try Winter.' },
      prompt: { vi: 'Dấu nhắc trong terminal', en: 'Terminal prompt' },
      promptAbout: { vi: 'Terminal đang mở đổi theo ngay. Flowie không sửa file cấu hình shell của bạn.', en: 'Open terminals change at once. Flowie does not edit your shell’s files.' },
      commandResults: { vi: 'Kết quả lệnh dạng bảng', en: 'Command results as tables' },
      commandResultsAbout: { vi: 'Terminal hiện kết quả của các lệnh này thành bảng thay cho chữ gốc. Chữ gốc luôn xem và chép được; bỏ chọn thì chỉ có chữ gốc.', en: 'The terminal shows what these commands print as a table in place of the text. The raw text can always be shown and copied; cleared, there is only the raw text.' },
      testRuns: { vi: 'Lệnh test', en: 'Test runs' },
      frostOff: { vi: 'Khung nhập kính mờ đang tắt: chữ của theme này sẽ dưới 4.5:1 trên kính.', en: 'The frosted composer is off: this theme’s text would fall below 4.5:1 on the glass.' },
   },
   usage: {
      showUsageInThe: { vi: 'Hiện usage trong cửa sổ', en: 'Show usage in the window' },
      claudeCodexAndAntigravity: { vi: 'Claude, Codex và Antigravity · làm mới mỗi 15 phút · hiện “đã dùng” hoặc “còn lại”.', en: 'Claude, Codex and Antigravity · refreshed every 15 minutes · shows “used” or “left”.' },
      howUsageShows: { vi: 'Cách hiện usage', en: 'How usage shows' },
      used: { vi: 'Đã dùng', en: 'Used' },
      left: { vi: 'Còn lại', en: 'Left' },
   },
   orchestration: ORCHESTRATION_TEXT,

   notifications: {
      anAgentNeedsYou: { vi: 'Agent cần bạn', en: 'An agent needs you' },
      permissionRequestsPlansTo: { vi: 'Xin quyền, kế hoạch chờ duyệt, câu hỏi của agent.', en: 'Permission requests, plans to review, questions from agents.' },
      anAgentFinished: { vi: 'Agent đã xong', en: 'An agent finished' },
      aChatTurnEnded: { vi: 'Một lượt chat kết thúc.', en: 'A chat turn ended.' },
      aTurnFailed: { vi: 'Lượt bị lỗi', en: 'A turn failed' },
      aChatTurnStopped: { vi: 'Một lượt chat dừng vì lỗi.', en: 'A chat turn stopped with an error.' },
      aMessage: { vi: 'Tin nhắn trong Chat', en: 'A message in Chat' },
      directOrMention: { vi: 'Tin riêng, hoặc tin nhắc tên bạn.', en: 'A direct message, or one that mentions you.' },
      quietHours: { vi: 'Giờ yên lặng', en: 'Quiet hours' },
      noNotificationsInThis: { vi: 'Không hiện thông báo trong khoảng này. Để trống để luôn báo.', en: 'No notifications in this window. Leave empty to always notify.' },
      from: { vi: 'Từ', en: 'From' },
      to: { vi: 'Đến', en: 'To' },
      notificationsShowOnlyWhile: { vi: 'Thông báo về agent chỉ hiện khi cửa sổ Flowie không ở phía trước, và vẫn có khi đã đóng app. Bấm vào thì mở đúng chat.', en: 'Notifications about agents show only while no Flowie window is in front, and even after the app is closed. Clicking one opens its chat.' },
   },
} satisfies Record<SectionId, Record<string, Words>>;

// The sections, each with its title and description; search also looks through its labels (TEXT).
// VI: Các mục, mỗi mục có tiêu đề và mô tả; ô tìm còn xét các nhãn của mục (TEXT).
const SECTIONS: {
   id: SectionId;
   group?: Words;
   icon: ReactNode;
   title: Words;
   about: Words;
   page: () => ReactNode;
}[] = [
   {
      id: 'general',
      icon: <House />,
      title: { vi: 'Chung', en: 'General' },
      about: { vi: 'Phiên bản và bản cập nhật Flowie, nơi đặt worktree và cách đặt tên nhánh.', en: 'The Flowie version and updates, where worktrees go and how their branches are named.' },
      page: () => <GeneralSettings />,
   },
   {
      id: 'flowie',
      icon: <SquareKanban />,
      title: { vi: 'Flowie', en: 'Flowie' },
      about: {
         vi: 'Không bắt buộc. Để trống thì app chạy như bình thường và không gọi server nào.',
         en: 'Optional. Left empty, the app works as usual and asks no server anything.',
      },
      page: () => <FlowieSettings />,
   },
   {
      id: 'agents',
      group: { vi: 'Agent', en: 'Agents' },
      icon: <Sparkles />,
      title: { vi: 'Agent', en: 'Agents' },
      about: {
         vi: 'Agent trên máy này: cách mở, quyền, phiên bản và lịch sử chat.',
         en: 'Agents on this computer: how they open, permissions, versions and chat history.',
      },
      page: () => <AgentSettingsPage />,
   },
   {
      id: 'memory',
      group: { vi: 'Agent', en: 'Agents' },
      icon: <Brain />,
      title: { vi: 'Bộ nhớ', en: 'Memory' },
      about: {
         vi: 'Điều mọi agent, PM và bot đọc ở đầu mỗi phiên. Chỉ khi bạn bấm thì mới có dòng được lưu.',
         en: 'What every agent, PM and bot reads at the start of each session. A line is saved only when you press.',
      },
      page: () => <MemorySettings />,
   },
   {
      id: 'orchestration',
      group: { vi: 'Agent', en: 'Agents' },
      icon: <Workflow />,
      title: { vi: 'Điều phối', en: 'Orchestration' },
      about: {
         vi: 'Agent giao việc cho worker trong worktree con.',
         en: 'Agents hand work to workers in child worktrees.',
      },
      page: () => <OrchestrationSettings />,
   },
   {
      id: 'appearance',
      group: { vi: 'Ứng dụng', en: 'App' },
      icon: <Palette />,
      title: { vi: 'Giao diện', en: 'Appearance' },
      about: { vi: 'Theme của AI Workspace.', en: 'The theme of AI Workspace.' },
      page: () => <AppearanceSettings />,
   },
   {
      id: 'notifications',
      group: { vi: 'Ứng dụng', en: 'App' },
      icon: <Bell />,
      title: { vi: 'Thông báo', en: 'Notifications' },
      about: {
         vi: 'Khi nào app báo cho bạn về agent.',
         en: 'When the app tells you about your agents.',
      },
      page: () => <NoticeSettingsRows />,
   },
   {
      id: 'usage',
      group: { vi: 'Ứng dụng', en: 'App' },
      icon: <Gauge />,
      title: { vi: 'Usage', en: 'Usage' },
      about: {
         vi: 'Mức dùng gói của agent trên thanh trên cùng.',
         en: 'The agents’ plan usage in the top bar.',
      },
      page: () => <UsageSettings />,
   },
];

const matches = (section: (typeof SECTIONS)[number], query: string) => {
   // Each word is looked for at the start of a word, or "hiệu ứng" would match "nhiều" and "dùng".
   // VI: Mỗi từ được tìm ở đầu một từ, nếu không "hiệu ứng" sẽ khớp với "nhiều" và "dùng".
   const split = (value: string) => plain(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
   const words = split(query);
   const labels = [section.title, section.about, ...Object.values(TEXT[section.id])];
   // Agent names come from the catalog, not from TEXT. VI: Tên agent lấy từ danh mục, không nằm trong TEXT.
   const names = section.id === 'agents' ? Object.values(AGENT_NAMES) : [];
   const text = split([...labels.flatMap(({ vi, en }) => [vi, en]), ...names].join(' '));
   return words.every((word) => text.some((one) => one.startsWith(word)));
};

export function SettingsPage() {
   const say = useSay();
   const shown = useApp((state) => state.section);
   const [query, setQuery] = useState('');
   const section = SECTIONS.find(({ id }) => id === shown)!;
   const found = query.trim() ? SECTIONS.filter((one) => matches(one, query)) : SECTIONS;
   // Back to the workspace, with the keyboard focus on the gear that opened Settings: the list it stands in is drawn first.
   // VI: Về workspace, focus bàn phím trở lại nút bánh răng đã mở Settings: danh sách chứa nút này được vẽ trước.
   const close = () => {
      flushSync(() => useApp.setState({ view: 'workspace' }));
      document.querySelector<HTMLElement>('[data-gear] button')?.focus();
   };
   const open = (id: SectionId) => {
      openSettings(id);
      setQuery('');
   };
   const row = (active: boolean) =>
      cn(
         'flex h-[30px] w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] [&_svg]:size-[15px] [&_svg]:shrink-0',
         active ? 'bg-foreground/9 text-foreground' : 'text-foreground/85 hover:bg-foreground/6'
      );
   let group: string | undefined;
   return (
      <div className="flex min-w-0 flex-1" data-settings>
         <nav
            aria-label={say({ vi: 'Cài đặt', en: 'Settings' })}
            className="flex w-[200px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border px-2 py-2.5"
         >
            <button type="button" className={row(false)} onClick={close}>
               <ArrowLeft />
               {say({ vi: 'Về app', en: 'Back to app' })}
            </button>
            <label className="my-1.5 flex h-8 items-center gap-2 rounded-md border border-border px-2.5 text-muted-foreground focus-within:border-foreground/40 [&_svg]:size-[14px]">
               <Search />
               <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                     if (event.key === 'Enter' && found[0]) open(found[0].id);
                     if (event.key === 'Escape') setQuery('');
                  }}
                  placeholder={say({ vi: 'Tìm cài đặt', en: 'Search settings' })}
                  aria-label={say({ vi: 'Tìm cài đặt', en: 'Search settings' })}
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none"
               />
            </label>
            {found.map((one) => {
               const heading = one.group && say(one.group) !== group ? say(one.group) : undefined;
               if (one.group) group = say(one.group);
               return (
                  <div key={one.id} className="contents">
                     {heading && !query.trim() && (
                        <div className="px-2.5 pt-3 pb-1 text-2xs text-muted-foreground">{heading}</div>
                     )}
                     <button
                        type="button"
                        data-settings-section={one.id}
                        aria-current={one.id === shown ? 'page' : undefined}
                        className={row(one.id === shown)}
                        onClick={() => open(one.id)}
                     >
                        {one.icon}
                        <span className="truncate">{say(one.title)}</span>
                     </button>
                  </div>
               );
            })}
            {!found.length && (
               <div className="px-2.5 py-2 text-xs text-muted-foreground">
                  {say({ vi: 'Không có cài đặt nào khớp.', en: 'No settings match.' })}
               </div>
            )}
            {!query.trim() && (
               <>
                  <span className="flex-1" />
                  <div className="mt-3 border-t border-border pt-2">
                     <button type="button" className={row(false)} onClick={() => useApp.setState({ view: 'mobile' })}>
                        <Smartphone />
                        Mobile
                     </button>
                     <button
                        type="button"
                        className={row(false)}
                        onClick={() => useApp.setState({ view: 'automations' })}
                     >
                        <CalendarClock />
                        Automations
                     </button>
                  </div>
               </>
            )}
         </nav>
         <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-11 shrink-0 items-center gap-1.5 px-5 text-[13px]">
               <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-1.5" data-breadcrumb>
                  <span className="text-muted-foreground">{say({ vi: 'Cài đặt', en: 'Settings' })}</span>
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate font-medium">{say(section.title)}</span>
               </nav>
               <IconButton label={say({ vi: 'Đóng', en: 'Close' })} onClick={close}>
                  <X />
               </IconButton>
            </header>
            <div className="min-h-0 flex-1 overflow-auto px-6 pb-8">
               <div className="mx-auto flex max-w-[760px] flex-col gap-3" data-settings-page={section.id}>
                  <h1 className="m-0 mt-2 text-xl font-semibold">{say(section.title)}</h1>
                  <p className="m-0 mb-2 text-[13px] text-muted-foreground">{say(section.about)}</p>
                  {section.page()}
               </div>
            </div>
         </div>
      </div>
   );
}

// Settings › General: Updates (the version, Check, how the background check behaves and how long a new
// release waits) and Workspaces (where worktrees go, a folder per project, the branch prefix, and worktrees from other
// tools kept hidden). Every change goes through main's checks (settings-check.ts); a refused one shows why here and
// changes nothing. They apply to the next background check and the next worktree.
// VI: Settings › General: Cập nhật (phiên bản, nút Kiểm tra, cách kiểm tra nền và bản mới phải chờ bao lâu) và
// VI: Workspace (worktree đặt ở đâu, thư mục theo dự án, tiền tố nhánh, và worktree từ công cụ khác đang ẩn). Mọi thay đổi
// VI: qua các bước kiểm tra của main (settings-check.ts); thay đổi bị từ chối hiện lý do ở đây và không đổi gì. Chúng áp
// VI: dụng cho lần kiểm tra nền và worktree kế tiếp.
function GeneralSettings() {
   const say = useSay();
   const update = useApp((state) => state.update);
   const settings = useApp((state) => state.settings);
   const inWsl = useApp((state) => state.listings.some(({ repo }) => linuxOf(repo.path)));
   const [about, setAbout] = useState<{ version: string; packaged: boolean }>();
   const [problem, setProblem] = useState<Words>();
   const [hidden, setHidden] = useState(0);
   const [custom, setCustom] = useState<string>();
   const [crashes, setCrashes] = useState(0);
   useEffect(() => void api.app.crashes().then(setCrashes), []);
   const hosts = settings?.linkHosts ?? [];
   useEffect(() => void api.app.about().then(setAbout), []);
   // The app's own question adds hosts meanwhile. VI: Câu hỏi của app có thể thêm host trong lúc đó.
   useEffect(() => void api.settings.get().then((now) => useApp.setState({ settings: now }), () => {}), []);
   useEffect(() => void api.settings.hiddenCount().then(setHidden, () => {}), []);
   const policy = settings?.updates ?? { behavior: 'install' as const, delayDays: 0 as const };
   const prefix = settings?.branchPrefix ?? 'git-username';
   const typed = custom ?? settings?.branchPrefixCustom ?? '';
   // Saves through main's checks; a refusal is shown under the cards. VI: Lưu qua bước kiểm tra của main; lời từ chối hiện dưới các thẻ.
   const save = (work: Promise<unknown>) =>
      void work.then(
         () => setProblem(undefined),
         (error: unknown) =>
            setProblem(
               error instanceof RequestFailed && error.failure.vi && error.failure.en
                  ? { vi: error.failure.vi, en: error.failure.en }
                  : { vi: String(error), en: String(error) }
            )
      );
   const card = 'flex flex-col divide-y divide-border rounded-[10px] border border-border';
   const row = 'flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3';
   const field = 'h-7 rounded-md border border-border bg-background px-1.5 text-xs';
   const behaviors = [
      ['off', TEXT.general.off],
      ['check', TEXT.general.checkMode],
      ['install', TEXT.general.install],
   ] as const;
   return (
      <>
         <h2 className="m-0 mt-1 text-[15px] font-semibold">{say(TEXT.general.updates)}</h2>
         <div className={card}>
            <div className={row} data-updates>
               <div className="min-w-[180px] flex-1">
                  <b>Flowie {about ? `v${about.version}` : ''}</b>
                  <div className="text-xs text-muted-foreground">
                     {update.ready
                        ? say({ vi: `Flowie ${update.version} đã sẵn sàng.`, en: `Flowie ${update.version} is ready.` })
                        : update.available
                          ? say({ vi: `Có Flowie ${update.version}.`, en: `Flowie ${update.version} is available.` })
                          : update.percent !== undefined
                            ? say({
                                 vi: `Đang tải Flowie ${update.version ?? ''} · ${update.percent}%`,
                                 en: `Downloading Flowie ${update.version ?? ''} · ${update.percent}%`,
                              })
                            : about && !about.packaged
                              ? say(TEXT.general.aCopyRunFrom)
                              : say(TEXT.general.theAppLooksFor)}
                  </div>
               </div>
               {update.ready ? (
                  <Button primary className="h-7" onClick={api.app.restartToUpdate}>
                     <RefreshCw className="size-3.5" />
                     {say(TEXT.general.restartToUpdate)}
                  </Button>
               ) : update.available ? (
                  <Button primary className="h-7" onClick={api.app.downloadUpdate}>
                     {say(TEXT.general.download)}
                  </Button>
               ) : (
                  <Button
                     className="h-7"
                     disabled={!about?.packaged || update.percent !== undefined}
                     onClick={api.app.checkUpdates}
                  >
                     {say(TEXT.general.check)}
                  </Button>
               )}
            </div>
            <div className={row}>
               <div className="min-w-[180px] flex-1">
                  <b>{say(TEXT.general.updateBehavior)}</b>
                  <div className="text-xs text-muted-foreground">
                     {say(
                        policy.behavior === 'off'
                           ? TEXT.general.offAbout
                           : policy.behavior === 'check'
                             ? TEXT.general.checkAbout
                             : TEXT.general.installAbout
                     )}
                  </div>
               </div>
               <div role="radiogroup" aria-label={say(TEXT.general.updateBehavior)} className="flex rounded-md border border-border p-0.5">
                  {behaviors.map(([value, label]) => (
                     <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={policy.behavior === value}
                        onClick={() => save(saveSettings({ updates: { ...policy, behavior: value } }))}
                        className={cn(
                           'h-6 rounded px-2.5 text-xs',
                           policy.behavior === value ? 'bg-foreground/10 font-medium text-foreground' : 'text-muted-foreground'
                        )}
                     >
                        {say(label)}
                     </button>
                  ))}
               </div>
            </div>
            <div className={row}>
               <div className="min-w-[180px] flex-1">
                  <b>{say(TEXT.general.updateDelay)}</b>
                  <div className="text-xs text-muted-foreground">{say(TEXT.general.daysToWait)}</div>
               </div>
               <select
                  aria-label={say(TEXT.general.updateDelay)}
                  value={policy.delayDays}
                  onChange={(event) =>
                     save(saveSettings({ updates: { ...policy, delayDays: Number(event.target.value) as 0 | 1 | 3 | 7 } }))
                  }
                  className={field}
               >
                  {([0, 1, 3, 7] as const).map((days) => (
                     <option key={days} value={days}>
                        {days === 0
                           ? say(TEXT.general.noDelay)
                           : say({ vi: `${days} ngày`, en: days === 1 ? '1 day' : `${days} days` })}
                     </option>
                  ))}
               </select>
            </div>
         </div>

         <h2 className="m-0 mt-4 text-[15px] font-semibold">{say(TEXT.general.workspaces)}</h2>
         <div className={card} data-workspaces>
            <div className={row}>
               <div className="min-w-[180px] flex-1">
                  <b>{say(TEXT.general.workspaceFolder)}</b>
                  <div className="font-mono text-[12px] break-all text-muted-foreground" data-workspace-dir>
                     {settings?.workspaceDir}
                  </div>
                  {inWsl && <div className="text-xs text-muted-foreground">{say(TEXT.general.workspaceInWsl)}</div>}
               </div>
               <Button className="h-7" onClick={() => save(api.settings.pickWorkspaceDir().then((next) => useApp.setState({ settings: next })))}>
                  {say(TEXT.general.change)}
               </Button>
            </div>
            <div className={row}>
               <div className="min-w-[180px] flex-1">
                  <b>{say(TEXT.general.folderPerProject)}</b>
                  <div className="text-xs text-muted-foreground">{say(TEXT.general.folderPerProjectAbout)}</div>
               </div>
               <button
                  type="button"
                  role="switch"
                  aria-checked={!!settings?.nestWorkspaces}
                  aria-label={say(TEXT.general.folderPerProject)}
                  onClick={() => save(saveSettings({ nestWorkspaces: !settings?.nestWorkspaces }))}
                  className={cn(
                     'relative h-5 w-[34px] shrink-0 rounded-full transition-colors',
                     settings?.nestWorkspaces ? 'bg-primary' : 'bg-foreground/15'
                  )}
               >
                  <span
                     className={cn(
                        'absolute top-[3px] size-[14px] rounded-full bg-background transition-all',
                        settings?.nestWorkspaces ? 'left-[17px]' : 'left-[3px]'
                     )}
                  />
               </button>
            </div>
            <div className={row}>
               <div className="min-w-[180px] flex-1">
                  <b>{say(TEXT.general.branchPrefix)}</b>
                  <div className="text-xs text-muted-foreground">{say(TEXT.general.branchPrefixAbout)}</div>
               </div>
               <select
                  aria-label={say(TEXT.general.branchPrefix)}
                  value={custom !== undefined ? 'custom' : prefix}
                  onChange={(event) => {
                     const value = event.target.value as Settings['branchPrefix'];
                     // Custom waits for its text; the others save at once. VI: Tuỳ chỉnh chờ nhập chữ; các lựa chọn khác lưu ngay.
                     if (value === 'custom') return setCustom(settings?.branchPrefixCustom ?? '');
                     setCustom(undefined);
                     save(saveSettings({ branchPrefix: value }));
                  }}
                  className={field}
               >
                  <option value="git-username">{say(TEXT.general.gitUserName)}</option>
                  <option value="custom">{say(TEXT.general.custom)}</option>
                  <option value="none">{say(TEXT.general.none)}</option>
               </select>
               {(custom !== undefined || prefix === 'custom') && (
                  <form
                     className="flex basis-full items-center gap-2"
                     onSubmit={(event) => {
                        event.preventDefault();
                        save(
                           saveSettings({ branchPrefix: 'custom', branchPrefixCustom: typed }).then(() => setCustom(undefined))
                        );
                     }}
                  >
                     <input
                        value={typed}
                        onChange={(event) => setCustom(event.target.value)}
                        aria-label={say(TEXT.general.customPrefix)}
                        placeholder="team"
                        className={cn(field, 'min-w-0 flex-1 px-2 font-mono')}
                     />
                     <Button type="submit" className="h-7">
                        {say(TEXT.general.save)}
                     </Button>
                  </form>
               )}
            </div>
            <div className={row}>
               <div className="min-w-[180px] flex-1">
                  <b>{say(TEXT.general.worktreesFromOtherTools)}</b>
                  <div className="text-xs text-muted-foreground" data-hidden-count={hidden}>
                     {hidden
                        ? say({ vi: `${hidden} worktree đang ẩn.`, en: `${hidden} hidden.` })
                        : say(TEXT.general.noneHidden)}
                  </div>
               </div>
               <Button
                  className="h-7"
                  disabled={!hidden}
                  onClick={() =>
                     save(
                        api.settings
                           .showHidden()
                           .then(() => api.settings.hiddenCount())
                           .then((count) => {
                              setHidden(count);
                              void refresh();
                           })
                     )
                  }
               >
                  {say(TEXT.general.showThem)}
               </Button>
            </div>
         </div>
         {problem && (
            <p role="alert" className="m-0 text-[13px] text-destructive">
               {say(problem)}
            </p>
         )}
         <Heading title={say(TEXT.general.links)} about={say(hosts.length ? TEXT.general.linksAbout : TEXT.general.noLinks)} />
         {hosts.length > 0 && (
            <div className={card} data-setting-rows>
               {hosts.map((host) => (
                  <div key={host} className={row} data-link-host={host}>
                     <Globe className="size-4 shrink-0 text-muted-foreground" />
                     <b className="min-w-0 flex-1 truncate">{host}</b>
                     <IconButton label={`${say(TEXT.general.remove)} ${host}`} onClick={() => save(saveSettings({ linkHosts: hosts.filter((one) => one !== host) }))}>
                        <X />
                     </IconButton>
                  </div>
               ))}
            </div>
         )}
         <Heading title={say(TEXT.general.errors)} count={crashes} about={say(TEXT.general.errorsAbout)}>
            <Button className="h-7" disabled={!crashes} onClick={() => save(api.app.saveCrashes())}>
               {say(TEXT.general.saveFile)}
            </Button>
         </Heading>
      </>
   );
}

const PROMPTS = [['flowie', { vi: 'Flowie', en: 'Flowie' }], ['plain', { vi: 'Gọn', en: 'Plain' }], ['mine', { vi: 'Giữ của tôi', en: 'Keep mine' }]] as const;
const SAMPLE = new Date(2026, 0, 1, 14, 2).getTime();
// Settings › Appearance (DTD-1783): Default follows the Flowie page; each built-in or custom theme shows a small
// preview drawn with its own colours, applies at once, and copies out as JSON; a JSON file imports as a custom theme.
// The daemon checks every theme (src/ai/themes.ts), so a refused import shows its reasons as any problem does.
// VI: Settings › Giao diện (DTD-1783): Mặc định theo trang Flowie; mỗi theme dựng sẵn hay tự tạo có ô xem trước vẽ bằng
// VI: chính màu của nó, áp dụng ngay, và sao chép ra được dạng JSON; một file JSON nhập vào thành theme tự tạo. Daemon
// VI: kiểm tra mọi theme (src/ai/themes.ts), nên lần nhập bị từ chối hiện lý do như mọi lỗi khác.
function AppearanceSettings() {
   const say = useSay();
   const active = useApp((state) => state.theme?.id);
   const themeEffects = useApp((state) => state.theme?.effects);
   const effectsOn = useApp((state) => state.settings?.effects !== false);
   const readable = useApp((state) => state.settings?.readable);
   const prompt = useApp((state) => state.settings?.prompt) ?? 'flowie';
   const effects = useThemeEffects();
   const frost = useFrost();
   const [entries, setEntries] = useState<ThemeEntry[]>([]);
   const file = useRef<HTMLInputElement>(null);
   const reload = () => void api.themes.list().then(setEntries, () => setEntries([]));
   useEffect(reload, [active]);
   const act = (work: Promise<unknown>) => void work.then(reload).catch(showProblem);
   // The theme's own id when the file names one, else the file's name. VI: Id của chính theme nếu file có, không thì tên file.
   const importFile = async (chosen: File) => {
      const text = await chosen.text();
      let id = chosen.name.replace(/\.json$/i, '').toLowerCase();
      try {
         const given = JSON.parse(text) as { id?: unknown };
         if (typeof given.id === 'string') id = given.id;
      } catch {
         // The daemon words the JSON problem. VI: Daemon diễn đạt lỗi JSON.
      }
      await api.themes.save(id, text);
   };
   // Buttons wrap under the name in a narrow window instead of squeezing it. VI: Nút xuống dòng dưới tên khi cửa sổ hẹp thay vì ép tên.
   const row = 'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] border border-border px-3.5 py-2.5';
   const inUse = <span className="rounded-md bg-foreground/9 px-2 py-0.5 text-xs">{say(TEXT.appearance.inUse)}</span>;
   return (
      <>
         <div className={row} data-theme-default>
            <div className="min-w-[180px] flex-1">
               <b>{say(TEXT.appearance.defaultFollowFlowie)}</b>
               <div className="text-xs text-muted-foreground">
                  {withCode(
                     say(TEXT.appearance.lightOrDarkAs)
                  )}
               </div>
            </div>
            <Button className="h-7" onClick={() => useApp.setState({ themes: true })}>
               {say(TEXT.appearance.choose)}
            </Button>
            {active ? (
               <Button className="h-7" onClick={() => act(api.themes.reset())}>
                  {say(TEXT.appearance.useDefault)}
               </Button>
            ) : (
               inUse
            )}
         </div>
         {/* Theme effects (DTD-1795): a live preview of the theme in use and a switch that overrides it.
             VI: Hiệu ứng theme (DTD-1795): xem trước trực tiếp theme đang dùng và công tắc ghi đè nó. */}
         <div className={row} data-theme-effects>
            <div
               aria-hidden
               className="relative isolate flex h-[64px] w-[150px] shrink-0 items-end overflow-hidden rounded-md border border-border bg-background p-1.5"
               data-effects-preview
            >
               <EffectsLayer effects={effects} active />
               <div
                  className={cn(
                     'relative w-full rounded-md border border-border px-1.5 py-1 text-[10px] text-muted-foreground',
                     frost ? 'composer-frost' : 'bg-foreground/3'
                  )}
                  style={frostStyle(frost, true)}
               >
                  {frost && <FrostDecoration frost={frost} />}
                  Ask anything
               </div>
            </div>
            <div className="min-w-[180px] flex-1">
               <b>{say(TEXT.appearance.themeEffects)}</b>
               <div className="text-xs text-muted-foreground">
                  {themeEffects ? say(TEXT.appearance.snowOrRain) : say(TEXT.appearance.noEffects)}
                  {effects.composer.kind === 'frost' && !frost && <span data-frost-refused> {say(TEXT.appearance.frostOff)}</span>}
               </div>
            </div>
            <button
               type="button"
               role="switch"
               aria-checked={effectsOn}
               aria-label={say(TEXT.appearance.themeEffects)}
               onClick={() => void setEffects(!effectsOn).catch(showProblem)}
               className={cn(
                  'relative h-5 w-[34px] shrink-0 rounded-full transition-colors',
                  effectsOn ? 'bg-primary' : 'bg-foreground/15'
               )}
            >
               <span
                  className={cn(
                     'absolute top-[3px] size-[14px] rounded-full bg-background transition-all',
                     effectsOn ? 'left-[17px]' : 'left-[3px]'
                  )}
               />
            </button>
         </div>
         <LayoutChoice className={row} />
         <div className={row} data-prompt-styles role="radiogroup" aria-label={say(TEXT.appearance.prompt)}>
            <div className="min-w-[180px] flex-1 basis-full">
               <b>{say(TEXT.appearance.prompt)}</b>
               <div className="text-xs text-muted-foreground">{say(TEXT.appearance.promptAbout)}</div>
            </div>
            {PROMPTS.map(([style, name]) => (
               <button
                  key={style}
                  type="button"
                  role="radio"
                  aria-checked={prompt === style}
                  data-prompt-style={style}
                  onClick={() => void saveSettings({ prompt: style }).catch(showProblem)}
                  className={cn('flex w-full items-center gap-3 rounded-lg border p-2 text-left focus-visible:outline-2 focus-visible:outline-ring', prompt === style ? 'border-hot' : 'border-border hover:border-foreground/30')}
               >
                  <span aria-hidden className="@container/tile min-w-0 flex-1 overflow-hidden rounded-md bg-background px-2.5 py-2 font-mono text-xs">
                     {style === 'mine' ? (
                        <span className="block h-6 truncate leading-6 text-foreground">PS C:\shop\web&gt; git log</span>
                     ) : (
                        <>
                           <span className="block h-6"><PromptLine style={style} state="waits" parts={['shop', 'web']} branch="main" changed={4} at={SAMPLE} /></span>
                           <span className="block leading-5"><span className="text-(--terminal-green)">❯</span> git log</span>
                        </>
                     )}
                  </span>
                  <span className="order-first w-24 shrink-0 pl-1.5 text-[13px]">{say(name)}</span>
               </button>
            ))}
         </div>
         <div className={row} data-command-results>
            <div className="min-w-[180px] flex-1 basis-full">
               <b>{say(TEXT.appearance.commandResults)}</b>
               <div className="text-xs text-muted-foreground">{say(TEXT.appearance.commandResultsAbout)}</div>
            </div>
            {KINDS.map((kind) => (
               <label key={kind} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={readable?.[kind] !== false} onChange={(event) => void saveSettings({ readable: { ...readable, [kind]: event.target.checked } }).catch(showProblem)} />
                  {{ status: 'git status', log: 'git log', diff: 'git diff', branch: 'git branch', types: 'tsc', lint: 'eslint', tests: say(TEXT.appearance.testRuns), pulls: 'gh pr list', runs: 'gh run list', docker: 'docker ps', install: 'npm install', files: 'ls, dir' }[kind]}
               </label>
            ))}
         </div>
         {entries.map((entry) => (
            <div key={entry.id} className={row} data-theme-row={entry.id}>
               {entry.theme ? (
                  <div
                     aria-hidden
                     className={cn(
                        entry.base,
                        'flex h-9 w-[92px] shrink-0 items-center gap-1 rounded-md border border-border bg-background px-1.5 text-foreground'
                     )}
                     style={paneVars(entry.theme)}
                  >
                     <span className="text-xs font-semibold">Aa</span>
                     <span className="size-2.5 rounded-full bg-primary" />
                     <span className="size-2.5 rounded-full bg-agent-working" />
                     <span className="size-2.5 rounded-full bg-agent-question" />
                     <span className="size-2.5 rounded-full bg-agent-done" />
                  </div>
               ) : (
                  <div className="h-9 w-[92px] shrink-0 rounded-md border border-dashed border-destructive/60" />
               )}
               <div className="min-w-[140px] flex-1">
                  <b>{say(nameOf(entry))}</b> <span className="font-mono text-xs text-muted-foreground">{entry.id}</span>
                  <div className="text-xs text-muted-foreground">
                     {entry.problems ? (
                        <span className="text-destructive">{entry.problems.join(' ')}</span>
                     ) : (
                        `${entry.base === 'dark' ? say(TEXT.appearance.dark) : say(TEXT.appearance.light)} · ${
                           entry.source === 'built-in' ? say(TEXT.appearance.builtIn) : say(TEXT.appearance.custom)
                        }${effectNames(entry.theme?.effects)}`
                     )}
                  </div>
               </div>
               {entry.theme && (
                  <Button
                     className="h-7"
                     onClick={() => {
                        const exported = entry.source === 'built-in' ? { ...entry.theme, id: `copy-${entry.id}` } : entry.theme;
                        void navigator.clipboard.writeText(JSON.stringify(exported, null, 3)).catch(showProblem);
                     }}
                  >
                     {say(TEXT.appearance.copyJson)}
                  </Button>
               )}
               {entry.source === 'custom' && (
                  <Button className="h-7" onClick={() => act(api.themes.remove(entry.id))}>
                     {say(TEXT.appearance.delete)}
                  </Button>
               )}
               {entry.id === active
                  ? inUse
                  : entry.theme && (
                       <Button primary className="h-7" onClick={() => act(api.themes.apply(entry.id))}>
                          {say(TEXT.appearance.apply)}
                       </Button>
                    )}
            </div>
         ))}
         <div className="flex items-center gap-2">
            <Button className="h-7" onClick={() => file.current?.click()}>
               {say(TEXT.appearance.importThemeJson)}
            </Button>
            <input
               ref={file}
               type="file"
               accept=".json,application/json"
               className="hidden"
               data-theme-import
               onChange={(event) => {
                  const chosen = event.target.files?.[0];
                  event.target.value = '';
                  if (chosen) act(importFile(chosen));
               }}
            />
         </div>
      </>
   );
}

// Which agents' usage the window shows, and whether as used or left, after prototype v3.
// VI: Cửa sổ hiện usage của agent nào, và hiện phần đã dùng hay còn lại, theo prototype v3.
function UsageSettings() {
   const say = useSay();
   const usage = useApp((state) => state.settings?.usage) ?? {
      claude: true,
      codex: true,
      antigravity: true,
      show: 'used' as const,
   };
   // Settings saved before an agent was added lack its key, and a missing key counts as on, as in workspace.ts.
   // VI: Settings lưu trước khi có agent mới thì thiếu khoá của nó, và thiếu khoá tính là bật, như trong workspace.ts.
   const on = (agent: UsageAgent) => usage[agent] !== false;
   const toggle = (agent: UsageAgent) => void setUsageSettings({ [agent]: !on(agent) }).catch(showProblem);
   return (
      <div className="flex items-center gap-3 rounded-[10px] border border-border px-3.5 py-3">
         <div className="min-w-0 flex-1">
            <b>{say(TEXT.usage.showUsageInThe)}</b>
            <div className="text-xs text-muted-foreground">
               {say(TEXT.usage.claudeCodexAndAntigravity)}
            </div>
         </div>
         {(['claude', 'codex', 'antigravity'] as const).map((agent) => (
            <button
               key={agent}
               type="button"
               role="switch"
               aria-checked={on(agent)}
               aria-label={`Usage ${agent}`}
               onClick={() => toggle(agent)}
               className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs',
                  on(agent)
                     ? 'border-transparent bg-pill-active text-foreground'
                     : 'border-border text-muted-foreground'
               )}
            >
               <AgentLogo agent={agent} />
               {agent === 'claude' ? 'Claude' : AGENT_NAMES[agent]}
            </button>
         ))}
         <select
            aria-label={say(TEXT.usage.howUsageShows)}
            value={usage.show}
            onChange={(event) =>
               void setUsageSettings({ show: event.target.value as 'used' | 'left' }).catch(
                  showProblem
               )
            }
            className="h-7 rounded-md border border-border bg-background px-1.5 text-xs"
         >
            <option value="used">{say(TEXT.usage.used)}</option>
            <option value="left">{say(TEXT.usage.left)}</option>
         </select>
      </div>
   );
}

// The effects a theme row names, such as " · snow · frost". VI: Hiệu ứng một dòng theme nêu, như " · snow · frost".
const effectNames = (effects?: ThemeEffects) =>
   [effects?.background, effects?.composer]
      .map((effect) => typeof effect === 'object' ? effect.kind : effect)
      .map((name) => (name && name !== 'none' ? ` · ${name}` : '')).join('');

// Which notifications the computer shows while Flowie is not in front, and the quiet hours.
// VI: Những thông báo máy tính hiện khi Flowie không ở phía trước, và giờ yên lặng.
function NoticeSettingsRows() {
   const say = useSay();
   const saved = useApp((state) => state.settings?.notifications);
   const current = { ...NOTICE_DEFAULTS, ...saved };
   const change = (value: Parameters<typeof setNoticeSettings>[0]) => void setNoticeSettings(value).catch(showProblem);
   const rows: { key: 'needs' | 'done' | 'failed' | 'people'; title: { vi: string; en: string }; detail: { vi: string; en: string } }[] = [
      {
         key: 'needs',
         title: TEXT.notifications.anAgentNeedsYou,
         detail: TEXT.notifications.permissionRequestsPlansTo,
      },
      {
         key: 'done',
         title: TEXT.notifications.anAgentFinished,
         detail: TEXT.notifications.aChatTurnEnded,
      },
      {
         key: 'failed',
         title: TEXT.notifications.aTurnFailed,
         detail: TEXT.notifications.aChatTurnStopped,
      },
      {
         key: 'people',
         title: TEXT.notifications.aMessage,
         detail: TEXT.notifications.directOrMention,
      },
   ];
   return (
      <>
         {rows.map(({ key, title, detail }) => (
            <div key={key} className="flex items-center gap-3 rounded-[10px] border border-border px-3.5 py-3">
               <div className="min-w-0 flex-1">
                  <b>{say(title)}</b>
                  <div className="text-xs text-muted-foreground">{say(detail)}</div>
               </div>
               <button
                  type="button"
                  role="switch"
                  aria-checked={current[key]}
                  aria-label={say(title)}
                  onClick={() => change({ [key]: !current[key] })}
                  className={cn(
                     'relative h-5 w-[34px] shrink-0 rounded-full transition-colors',
                     current[key] ? 'bg-primary' : 'bg-foreground/15'
                  )}
               >
                  <span
                     className={cn(
                        'absolute top-[3px] size-[14px] rounded-full bg-background transition-all',
                        current[key] ? 'left-[17px]' : 'left-[3px]'
                     )}
                  />
               </button>
            </div>
         ))}
         <div className="flex items-center gap-3 rounded-[10px] border border-border px-3.5 py-3">
            <div className="min-w-0 flex-1">
               <b>{say(TEXT.notifications.quietHours)}</b>
               <div className="text-xs text-muted-foreground">
                  {say(TEXT.notifications.noNotificationsInThis)}
               </div>
            </div>
            <input
               type="time"
               aria-label={say(TEXT.notifications.from)}
               value={current.quietFrom}
               onChange={(event) => change({ quietFrom: event.target.value })}
               className="h-7 rounded-md border border-border bg-background px-1.5 text-xs"
            />
            <span className="text-xs text-muted-foreground">–</span>
            <input
               type="time"
               aria-label={say(TEXT.notifications.to)}
               value={current.quietTo}
               onChange={(event) => change({ quietTo: event.target.value })}
               className="h-7 rounded-md border border-border bg-background px-1.5 text-xs"
            />
         </div>
         <p className="m-0 text-xs text-muted-foreground">
            {say(TEXT.notifications.notificationsShowOnlyWhile)}
         </p>
      </>
   );
}
