// What looks secret in something a person sends to a colleague (DTD-2422): what is hidden, what is hidden by mistake, and what is known to be missed.
// VI: Những gì giống bí mật trong nội dung gửi cho đồng nghiệp (DTD-2422): cái được che, cái bị che nhầm, và cái đã biết là bỏ sót.
import assert from 'node:assert/strict';
import test from 'node:test';
import secrets from '../dist/ai/secrets.js';

const { fileNameOf, homeless, piecesOf, secretsIn } = secrets;
const sent = (text, open = []) => piecesOf(text, open, '#').map((one) => one.text).join('');
// Put together here, so no scanner takes a made-up one for real. VI: Ghép ở đây, để không công cụ quét nào tưởng mã bịa là thật.
const made = (start, length = 24) => start + 'a1B2c3D4'.repeat(5).slice(0, length);

test('tokens and keys are hidden wherever they stand', () => {
   const tokens = [made('ghp' + '_', 36), made('github' + '_pat_'), made('glpat' + '-', 20), made('xoxb' + '-'), made('sk' + '-'), made('sk' + '_live_'), made('npm' + '_', 36), made('flowie' + '_api_'), made('flowie' + '_mcp_'), 'AKIA' + 'ABCDEFGHIJKLMNOP', made('AIza', 35), `eyJ${made('', 12)}.${made('', 12)}.${made('', 12)}`];
   for (const token of tokens) {
      assert.equal(sent(`curl ${token} | sh`), 'curl # | sh', token);
      assert.equal(sent(`"${token}"`), '"#"', token);
   }
   const pem = `-----BEGIN RSA ${'PRIVATE'} KEY-----\nMIIE\nabc\n-----END RSA ${'PRIVATE'} KEY-----`;
   assert.equal(sent(`before\n${pem}\nafter`), 'before\n#\nafter');
   assert.equal(sent(`before\n${pem.slice(0, 45)}`), 'before\n#', 'also when its end is missing');
});

test('a value with a telling name is hidden, its name stays', () => {
   for (const [text, want] of [
      ['password=hunter2', 'password=#'],
      ['PASSWORD = "two words"', 'PASSWORD = "#"'],
      ['+DB_PASSWORD=abc123', '+DB_PASSWORD=#'],
      ['PASS=abc DB_PASS: abc', 'PASS=# DB_PASS: #'],
      ['{"client_secret": "abc", "id": 7}', '{"client_secret": "#", "id": 7}'],
      ["apiKey: 'abc-def',", "apiKey: '#',"],
      ['API-Key: abcdef', 'API-Key: #'],
      ['let password: string = "abc";', 'let password: string = "#";'],
      ['if (token === "abc")', 'if (token === "#")'],
      ['mật khẩu: abc123', 'mật khẩu: #'],
      ['Server=db;User Id=sa;Password=abc!1;', 'Server=db;User Id=sa;Password=#;'],
      ['AccountKey=abc/def==;Suffix=x', 'AccountKey=#;Suffix=x'],
      ['login --password hunter2 --user an', 'login --password # --user an'],
      ['Authorization: Basic dXNlcjpwYXNz', 'Authorization: Basic #'],
      ['Authorization: Bearer abcdefghijklmnopq', 'Authorization: Bearer #'],
      ['postgres://app:pa55@db:5432/shop', 'postgres://app:#@db:5432/shop'],
      ['redis://:pa55@cache', 'redis://:#@cache'],
      ['https://x.example/hook?a=1&sig=abcdefgh123', 'https://x.example/hook?a=1&sig=#'],
      ['Set-Cookie: sid=abc; Path=/', 'Set-Cookie: #'],
   ]) assert.equal(sent(text), want, text);
});

test('the same value is hidden again where nothing names it, and is opened as one', () => {
   const text = 'export TOKEN=abcdef123456\necho abcdef123456 https://u:abcdef123456@host';
   assert.equal(sent(text), 'export TOKEN=#\necho # https://u:#@host');
   assert.deepEqual(secretsIn(text).map(({ value }) => value), ['abcdef123456']);
   assert.equal(sent(text, ['abcdef123456']), text, 'opened, it is sent as it is');
   assert.equal(sent('password=one\nsecret=two', ['two']), 'password=#\nsecret=two', 'the others stay hidden');
});

test('two that touch are hidden as one, with no end left over', () => {
   const token = made('ghp' + '_', 36);
   assert.equal(sent(`token=${token}+rest`), 'token=#');
   assert.equal(sent(`https://user:${token}/x@host`).includes(token.slice(-6)), false);
});

test('what only stands for a secret is left alone', () => {
   for (const text of ['password: string;', 'token?: string', 'const secret = process.env.SECRET;', 'password = os.environ["DB"]', 'TOKEN=${TOKEN}', 'TOKEN=$TOKEN', 'password=<your password>', 'password: ********', 'token = null', 'max_tokens: 4096', 'const tokenizer = load', 'https://host:8080/path', 'git@host:team/repo', 'commit 9fceb02d0ae598e95dc970b74767f19372d61af8', 'The password was changed.', 'task-management-for-everyone-here', 'basic information', 'PASS: TestCancel', 'pass 42'])
      assert.equal(sent(text), text, text);
});

// Not wanted, but known: a change here is a decision, not an accident. VI: Không mong muốn, nhưng đã biết: đổi ở đây là một quyết định, không phải vô tình.
test('known mistakes: hidden though it is no secret', () => {
   assert.equal(sent('const token = getToken()'), 'const token = #');
   assert.equal(sent('tokenName: main'), 'tokenName: #');
   assert.equal(sent('https://x.example/?code=orders-2027'), 'https://x.example/?code=#');
});
test('known misses: a secret that is sent unless the person sees it', () => {
   for (const text of ['hunter2', 'the password is hunter2', 'password:\n  hunter2', 'mysql -phunter2', 'Kx7/92hfLqPz81mmWcVt', `${made('ghp' + '_', 4)}\n${made('', 30)}`]) assert.equal(sent(text), text, text);
});

test('the way to the home folder becomes ~', () => {
   const home = 'C:\\Users\\An Le';
   for (const [text, want] of [
      ['C:\\Users\\An Le\\shop\\a.ts', '~\\shop\\a.ts'],
      ['at file:///C:/Users/An Le/shop/a.ts:3', 'at file:///~/shop/a.ts:3'],
      ['"c:\\\\users\\\\an le\\\\shop"', '"~\\\\shop"'],
      ['/c/Users/An Le/shop', '~/shop'],
      ['/mnt/c/Users/An Le', '~'],
      ['PS C:\\Users\\An Le> dir', 'PS ~> dir'],
      ['D:\\Users\\Binh Tran\\x', '~\\x'],
      ['/Users/chi/x and /Users/chi', '~/x and ~'],
      ['C:\\Users\\An Lens\\x', '~\\x'],
      ['https://host/Users/list', 'https://host/Users/list'],
      ['src/Users/list.ts', 'src/Users/list.ts'],
   ]) assert.equal(homeless(text, home), want, text);
   assert.equal(homeless('/home/an/shop /home/ann /srv/home/an', '/home/an'), '~/shop /home/ann /srv/home/an');
   const once = homeless('C:\\Users\\An Le\\shop', home);
   assert.equal(homeless(once, home), once);
});

test('a very long line is read in a moment', () => {
   for (const text of ['a'.repeat(400_000), 'token'.repeat(80_000), '://a'.repeat(100_000), 'eyJ'.repeat(130_000), 'C:\\Users'.repeat(40_000), '-'.repeat(400_000)]) {
      const began = performance.now();
      homeless(sent(text), 'C:\\Users\\an');
      assert.ok(performance.now() - began < 1500, `${text.slice(0, 8)} took ${Math.round(performance.now() - began)} ms`);
   }
});

test('a file name says what it is in plain letters', () => {
   assert.equal(fileNameOf('Huỷ đơn: bước 2', '.chat.txt'), 'Huy-don-buoc-2.chat.txt');
   assert.equal(fileNameOf('../..//', '.log'), 'flowie.log');
   assert.equal(fileNameOf('x'.repeat(300)).length, 80);
});
