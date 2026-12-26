// Worktree and branch names, after Orca (src/main/ipc/worktrees/paths/worktree-name-sanitization.ts and
// src/shared/worktree/naming): Unicode letters stay, so Vietnamese names work; what git or Windows
// refuse is replaced; suggested names are sea creatures never used before in the repo.
// VI: Tên worktree và nhánh, theo Orca: giữ chữ Unicode để tên tiếng Việt dùng được; ký tự git hay Windows
// VI: không nhận thì được thay; tên gợi ý là sinh vật biển chưa từng dùng trong repo.

const WINDOWS_DEVICES = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

const CREATURES = [
   'angelfish',
   'anchovy',
   'barracuda',
   'beluga',
   'clownfish',
   'cod',
   'coral',
   'crab',
   'cuttlefish',
   'dolphin',
   'dugong',
   'eel',
   'flounder',
   'grouper',
   'haddock',
   'halibut',
   'herring',
   'jellyfish',
   'krill',
   'lobster',
   'mackerel',
   'manatee',
   'marlin',
   'minnow',
   'narwhal',
   'nautilus',
   'octopus',
   'orca',
   'otter',
   'oyster',
   'pufferfish',
   'ray',
   'remora',
   'salmon',
   'sardine',
   'scallop',
   'seahorse',
   'seal',
   'shrimp',
   'snapper',
   'squid',
   'starfish',
   'stingray',
   'sturgeon',
   'swordfish',
   'tarpon',
   'triggerfish',
   'trout',
   'tuna',
   'turtle',
   'urchin',
   'walrus',
   'wrasse',
];

function segment(input: string) {
   const cleaned = input
      .normalize('NFC')
      .trim()
      .replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '-')
      .replace(/-+/g, '-')
      .replace(/\.{2,}/g, '.')
      .replace(/^[.-]+|[.-]+$/g, '')
      .replace(/\.lock$/, '-lock');
   return WINDOWS_DEVICES.test(cleaned) ? `${cleaned}-` : cleaned;
}

// One folder-safe name; '' when nothing usable is left. VI: Một tên dùng được làm thư mục; rỗng nếu không còn gì.
export const sanitizeWorktreeName = (input: string) => segment(input.replaceAll('/', '-'));

// Words that say nothing at the end of a name. VI: Những từ đứng cuối tên thì không nói lên điều gì.
const LOOSE = new Set(['', ...'a an the and or of to in on at by for from with as into is are that which của và hoặc hay cho với trong ngoài ở để theo từ tới đến bằng tại vào về là khi thì mà các những một'.split(' ')]);

// What a worker is called by its task: the first four words, less the loose ones at the end.
// VI: Tên của worker theo việc được giao: bốn từ đầu, bỏ các từ lửng ở cuối.
export function nameOfTask(task: string) {
   const words = task.normalize('NFC').trim().split(/\s+/).slice(0, 4);
   while (words.length > 1 && LOOSE.has(words.at(-1)!.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))) words.pop();
   return words.join(' ');
}

// A branch keeps its `/` parts, each made safe. VI: Nhánh giữ các phần ngăn bởi `/`, từng phần được làm sạch.
export const sanitizeBranchName = (input: string) =>
   input.split('/').map(segment).filter(Boolean).join('/');

export function suggestName(used: Iterable<string>, random = Math.random) {
   const taken = new Set([...used].map((name) => name.trim().toLowerCase()));
   const free = CREATURES.filter((name) => !taken.has(name));
   if (free.length) return free[Math.floor(random() * free.length)];
   for (let tier = 2; ; tier += 1) {
      const next = CREATURES.map((name) => `${name}-${tier}`).filter((name) => !taken.has(name));
      if (next.length) return next[Math.floor(random() * next.length)];
   }
}

// `<prefix>/<name>`, the prefix from the settings (Orca's default is the git user name).
// VI: `<tiền tố>/<tên>`, tiền tố theo cài đặt (mặc định của Orca là tên người dùng git).
export function branchFor(name: string, prefix: string) {
   const head = sanitizeBranchName(prefix.toLowerCase().replace(/\s+/g, '-'));
   return head ? `${head}/${name}` : name;
}
