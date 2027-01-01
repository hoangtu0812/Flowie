// Run with Node 24+ after installing the desktop workspace and Playwright Chromium.
// Rasterize the same Lucide and Lobe marks as Desktop at 3× for native Image without a runtime SVG library.
// VI: Chạy bằng Node 24+ sau khi cài workspace desktop và Chromium của Playwright.
// Xuất các biểu tượng Lucide và Lobe của Desktop ở 3× cho Image gốc mà không cần thư viện SVG lúc chạy.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const desktop = createRequire(new URL('../../desktop/package.json', import.meta.url));
const { chromium } = desktop('@playwright/test');
const React = desktop('react');
const { renderToStaticMarkup } = desktop('react-dom/server');
const lucide = desktop('lucide-react');
const { AGENT_MARKS } = desktop('./src/ai-ui/agent-marks.ts');
const browser = await chromium.launch({ headless: true, executablePath: process.argv[2] });
try {
   const page = await browser.newPage({ viewport: { width: 1152, height: 1152 } });
   async function draw(svg, name, size = 72, height = size) {
      const path = fileURLToPath(new URL('../src/art/' + name + '.png', import.meta.url));
      await page.setContent('<style>*{margin:0}svg{width:' + size + 'px;height:' + height + 'px}</style>' + svg);
      await page.screenshot({ path, omitBackground: true, clip: { x: 0, y: 0, width: size, height } });
   }
   for (const name of [
      'Activity',
      'ExternalLink',
      'Globe',
      'LayoutPanelLeft',
      'MessageSquare',
      'Network',
      'SquareKanban',
      'ChevronLeft',
      'ChevronRight',
      'ChevronsRight',
      'ChevronDown',
      'ChevronUp',
      'History',
      'Monitor',
      'Paperclip',
      'Folder',
      'Bell',
      'Terminal',
      'GitBranch',
      'ArrowUp',
      'Square',
      'X',
      'QrCode',
      'ArrowLeftRight',
      'Camera',
      'Check',
      'FileCheck',
      'Image',
      'ListChecks',
      'Shield',
      'ShieldCheck',
      'ShieldQuestion',
      'ShieldX',
      'Sparkles',
      'Plus',
      'Search',
      'Gauge',
      'Settings',
      'Zap',
      'SquareTerminal',
      'RefreshCw',
      'Ellipsis',
      'CircleHelp',
      'Circle',
      'CircleAlert',
      'CircleCheck',
      'CircleDashed',
      'CircleDot',
      'CircleX',
      'GitPullRequest',
      'FolderGit2',
      'Copy',
      'Pencil',
      'TextCursorInput',
      'Minus',
      'FileDiff',
      'FileText',
      'PanelLeft',
      'Keyboard',
      'Maximize2',
      'Minimize2',
      'Workflow',
      'Crown',
      'UserRoundSearch',
      'UserRound',
      'CodeXml',
      'ScanEye',
      'FlaskConical',
      'UserCheck',
      'Rocket',
      'Puzzle',
      'Database',
      'Languages',
      'Paintbrush',
      'Bug',
      'Wrench',
      'Send',
      'BookText',
      'Smartphone',
      'Tag',
      'Brain',
      'CircleMinus',
      'Timer',
      'Star',
      'SlidersHorizontal',
      'Undo2',
      'Redo2',
      'Play',
      'Trash2',
      'Lock',
      'Split',
      'Layers',
      'Eye',
      'FilePen',
      'FolderSearch',
      'RotateCcw',
      'ArrowRight',
      'SignalLow',
      'SignalMedium',
      'SignalHigh',
      'Repeat2',
      'Users',
      'Pause',
      'Info',
      'Clock',
      'WifiOff',
      'MessageCircle',
      'GitMerge',
      'MessagesSquare',
      'Reply',
      'Link',
      'UserPlus',
      'LogOut',
      'SquarePen',
      'Smile',
      'BellOff',
      'ArrowDown',
   ]) {
      await draw(renderToStaticMarkup(React.createElement(lucide[name], { strokeWidth: 1.8 })), name);
   }
   for (const [name, svg] of Object.entries(AGENT_MARKS)) if (name !== 'terminal') await draw(svg, name);
   await draw(readFileSync(new URL('faces.svg', import.meta.url), 'utf8'), 'faces', 468, 180);
   // The bots of the PM's room, all poses of all roles on one sheet, drawn large so a bot on the first page of a room keeps its hard edges.
   // VI: Các bot trong phòng PM, mọi dáng của mọi vai trên một tấm, vẽ lớn để bot ở trang chào của phòng vẫn sắc cạnh.
   await draw(readFileSync(new URL('../../desktop/src/ai-ui/bots.svg', import.meta.url), 'utf8'), 'bots', 1152);
} finally {
   await browser.close();
}
