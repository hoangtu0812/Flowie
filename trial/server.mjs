// A stand-in for the part of a Flowie server that Chat between people uses, under `/flowie` as on a shared host. A refresh cookie works once,
// and the cookies are HttpOnly and SameSite=Lax, as the real server gives them. It speaks http, so their `Secure` is not proved by it.
// VI: Bản giả của phần máy chủ Flowie mà Chat giữa người với người dùng, nằm dưới `/flowie` như trên host dùng chung. Cookie refresh chỉ dùng được
// VI: một lần, và cookie là HttpOnly, SameSite=Lax như máy chủ thật cấp. Nó chạy http, nên không chứng minh được phần `Secure`.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
const { WebSocketServer } = createRequire(new URL('../ws/', import.meta.url))('ws');
export const codes = new Map(), tokens = { refreshes: 0, cookies: 0, agents: new Set() };

export const PEOPLE = { me: { id: 'me', name: 'Lê An' }, other: { id: 'other', name: 'Vũ Giang' }, binh: { id: 'binh', name: 'Trần Bình' }, chi: { id: 'chi', name: 'Phạm Chi' }, dung: { id: 'dung', name: 'Đỗ Dung' } };

export async function fakePeople() {
   const asked = [];
   // The same with what stands after the “?”. VI: Như trên, kèm phần sau dấu “?”.
   const sought = [];
   const access = new Map();
   const refresh = new Map();
   const sockets = new Set();
   const conversations = new Map();
   // Uploaded files by id: what was sent, and the draft or message each belongs to. VI: Các tệp đã tải lên theo id: nội dung đã gửi, và nháp hay tin mà mỗi tệp thuộc về.
   const files = new Map();
   const TASKS = { 'KV-1': { id: 't1', accessible: true, title: 'Check the release', dueDate: '2027-01-05T00:00:00', status: { name: 'Todo', category: 'UNSTARTED', color: '#888888' }, assignee: PEOPLE.chi }, 'KV-9': { accessible: false } };
   const cards = (content) => [...new Set(content.match(/\bKV-\d+\b/g) ?? [])].flatMap((identifier) => (TASKS[identifier] ? { identifier, ...TASKS[identifier], ...(site.across && TASKS[identifier].accessible && { workspaceSlug: 'w3-team' }) } : []));
   let turn = 0;
   let made = 0;
   // `away`: 502 to everything; `gone`: the line is cut; `gate`: a promise the paths that match wait for. VI: `away`: trả 502 cho mọi thứ; `gone`: đứt đường truyền; `gate`: lời hứa mà các đường dẫn khớp phải chờ.
   // `page`: how many messages make a page; `older`: what the pages before a message wait for, or 'fail'; `newer`: the same for the pages after one. VI: `page`: một trang có bao nhiêu tin; `older`: thứ mà các trang trước một tin phải chờ, hoặc 'fail'; `newer`: cũng vậy với các trang sau một tin.
   // `across`: as since DTD-2434, every workspace at once, each named by its slug; its tasks are of a third one. VI: `across`: như từ DTD-2434, mọi workspace cùng lúc, có slug của từng cái; task thì thuộc một workspace thứ ba.
   // `staff`: the people of each workspace; `down`: the one whose people cannot be read. VI: `staff`: người của từng workspace; `down`: workspace không đọc được người.
   // `merged`: old ids of direct chats, and the chat each is a part of now. VI: `merged`: id cũ của các chat riêng, và cuộc mà mỗi id nay thuộc về.
   // `online`: who is here now. VI: `online`: những người đang online.
   // `web`: the pages of the web itself, for the version that still shows them. VI: `web`: các trang của chính web, cho bản còn hiện chúng.
   const site = { web: undefined, away: false, gone: false, account: 'me', refuse: undefined, blind: false, start: undefined, gate: undefined, lose: undefined, revoked: [], tasks: [], workspaces: ['w1'], page: 50, older: undefined, newer: undefined, online: ['binh'], across: false, merged: {}, staff: { w1: ['me', 'other', 'binh', 'chi'], w2: ['me', 'binh', 'dung'] }, down: undefined };

   const quote = (one) => (one ? { id: one.id, seq: one.seq, authorId: one.author.id, authorName: one.author.name, excerpt: one.content.slice(0, 200), filename: one.attachments[0]?.filename ?? null, deleted: !!one.deletedAt } : null);
   const person = (id) => ({ ...PEOPLE[id], avatarUrl: null });
   const add = (id, kind, members, name = null, workspaceId = 'w1') => conversations.set(id, { id, workspaceId, kind, name, members, muted: false, messages: [], read: Object.fromEntries(members.map((one) => [one, 0])) });
   function say(conversationId, authorId, content, { clientKey = null, mentions = [], createdAt = new Date().toISOString(), ...more } = {}) {
      const conversation = conversations.get(conversationId);
      const seq = (conversation.messages.at(-1)?.seq ?? 0) + 1;
      const message = { id: `${conversationId}-m${seq}`, conversationId, seq, author: person(authorId), content, mentionIds: mentions, replyTo: null, reactions: [], attachments: [], issues: cards(content), clientKey, createdAt, editedAt: null, deletedAt: null, ...more };
      conversation.messages.push(message);
      conversation.read[authorId] = seq;
      tell(conversation, (one) => ({ type: 'chat.message.created', conversationId, messageId: message.id, seq, authorId, muted: conversation.muted, mentioned: mentions.includes(one) }));
      return message;
   }
   const tell = (conversation, event) => sockets.forEach((one) => conversation.members.includes(one.person) && one.send(JSON.stringify(event(one.person))));
   const view = (one, me, all) => {
      const last = one.messages.at(-1);
      const fresh = one.messages.filter(({ seq, author }) => seq > one.read[me] && author.id !== me);
      return {
         id: one.id, workspaceId: one.workspaceId, ...(site.across && { workspaceSlug: `${one.workspaceId}-team` }), readOnly: !!one.readOnly, kind: one.kind, name: one.name, createdBy: 'me', ownerId: one.owner ?? 'me', createdAt: '2026-12-01T00:00:00', lastMessageAt: last?.createdAt ?? '2026-12-01T00:00:00', lastSeq: last?.seq ?? 0,
         lastReadSeq: one.read[me], unread: fresh.length, mentioned: fresh.some(({ mentionIds }) => mentionIds.includes(me)), muted: one.muted, memberCount: one.members.length, onlineCount: one.readOnly ? 0 : one.members.filter((id) => site.online.includes(id)).length,
         members: one.members.filter((id) => all || id !== me).slice(0, all ? 99 : 4).map((id) => ({ ...person(id), active: !one.readOnly || id === me, isOnline: site.online.includes(id) && !one.readOnly, lastReadSeq: one.read[id] })),
         lastMessage: last ? { id: last.id, authorId: last.author.id, authorName: last.author.name, excerpt: last.content.slice(0, 200), filename: null, deleted: !!last.deletedAt, createdAt: last.createdAt } : null,
      };
   };

   const cookiesFor = (id) => {
      turn += 1;
      access.set(`a${turn}`, id);
      refresh.set(`r${turn}`, id);
      return [`flowie_access=a${turn}; Path=/; HttpOnly; SameSite=Lax; Max-Age=900`, `flowie_refresh=r${turn}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`];
   };
   const cookie = (request, name) => new RegExp(`${name}=([^;]+)`).exec(request.headers.cookie ?? '')?.[1];
   const page = (answer, title, body = '') => answer.setHeader('content-type', 'text/html').end(`<!doctype html><meta charset="utf-8"><title>${title}</title><body>${body}`);

   const web = createServer(async (request, answer) => {
      const url = new URL(request.url, 'http://x');
      const path = url.pathname.replace(/^\/flowie/, '');
      const chunks = [];
      // `cut`: a file on its way is broken off ('drop') or stands still ('stall') part of the way. VI: `cut`: tệp đang gửi bị đứt ('drop') hoặc đứng yên ('stall') giữa đường.
      if (request.method === 'POST' && /\/files$/.test(path)) { site.uploads = (site.uploads ?? 0) + 1; site.part = 0; }
      try { for await (const chunk of request) { chunks.push(chunk); if (site.cut && /\/files$/.test(path) && (site.part += chunk.length) > 300_000) { if (site.cut === 'stall') { request.pause(); await new Promise((go) => (site.go = go)); } return request.socket.destroy(); } } } catch { return; }
      const raw = Buffer.concat(chunks);
      const body = raw.toString();
      const line = `${request.method} ${path}`;
      asked.push(line);
      sought.push(line + url.search);
      if (site.gone) return request.socket.destroy();
      if (site.away || !url.pathname.startsWith('/flowie')) return answer.writeHead(502).end('bad gateway');
      const json = (data, meta, status = 200) => answer.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ data, ...(meta && { meta }) }));
      const wrong = (status, message = 'No') => answer.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ code: 'X', message }));
      if (line === 'GET /api/v1/auth/providers') return json({ microsoft: { enabled: true }, password: { enabled: false }, app: { enabled: true } });
      if (path.startsWith('/api/')) { tokens.agents.add(request.headers['user-agent']); if (/flowie_refresh/.test(request.headers.cookie ?? '')) tokens.cookies++; }
      const pair = (who) => { const jar = cookiesFor(who).map((one) => one.split(/[=;]/)[1]); return { accessToken: jar[0], refreshToken: jar[1], user: PEOPLE[who], workspace: null }; };
      if (path === '/auth/app') return page(answer, 'Flowie', `<meta name="viewport" content="width=device-width"><h1>Dang nhap Flowie</h1><form method="post" action="/flowie/api/v1/auth/app/codes"><input type="hidden" name="challenge" value="${url.searchParams.get('challenge')}"><input type="hidden" name="state" value="${url.searchParams.get('state')}"><button style="font-size:28px;padding:20px 40px">Cho phep</button></form>`);
      if (line === 'POST /api/v1/auth/app/codes') { const given = new URLSearchParams(body), code = 'c'.repeat(42) + (codes.size % 10); codes.set(code, given.get('challenge')); return answer.writeHead(303, { location: `flowie://signed-in?${new URLSearchParams({ code, state: given.get('state') })}`, 'cache-control': 'no-store' }).end(); }
      if (line === 'POST /api/v1/auth/app/token') { const { code, verifier } = JSON.parse(body), challenge = codes.get(code); codes.delete(code); return challenge && createHash('sha256').update(verifier).digest('base64url') === challenge ? json(pair(site.account)) : wrong(400); }
      if (line === 'POST /api/v1/auth/refresh') {
         const { refreshToken: old, attempt } = JSON.parse(body); tokens.refreshes++; (tokens.attempts ??= []).push(`${old} ${attempt}`);
         // The same pair again gets the same token, as in #881. VI: Gửi lại đúng cặp thì nhận đúng token đó, như ở #881.
         if (attempt && site.was?.pair === `${old} ${attempt}` && refresh.has(site.was.next)) {
            if (site.lose?.test(path)) return request.socket.destroy();
            const jar = cookiesFor(site.was.who), spare = jar[1].split(/[=;]/)[1];
            refresh.delete(spare);
            return json({ accessToken: jar[0].split(/[=;]/)[1], refreshToken: site.was.next, user: PEOPLE[site.was.who], workspace: null });
         }
         const who = refresh.get(old);
         refresh.delete(old);
         if (!who) return wrong(401);
         const jar = cookiesFor(who);
         site.was = { pair: `${old} ${attempt}`, next: jar[1].split(/[=;]/)[1], who };
         if (site.gate?.test(path)) await site.gate.open;
         if (site.lose?.test(path)) return request.socket.destroy();
         return json({ accessToken: jar[0].split(/[=;]/)[1], refreshToken: jar[1].split(/[=;]/)[1], user: PEOPLE[who], workspace: null });
      }
      if (line === 'POST /api/v1/auth/logout') {
         const given = JSON.parse(body).refreshToken;
         site.revoked.push(refresh.delete(given) ? given : `stale ${given}`);
         return answer.writeHead(204).end();
      }
      if (path === '/api/v1/auth/microsoft/start') return site.start ? answer.writeHead(302, { location: site.start }).end() : answer.writeHead(302, { location: '/flowie/api/v1/auth/microsoft/callback?next=/' }).end();
      if (path === '/api/v1/auth/microsoft/callback') return answer.writeHead(302, { location: '/flowie/', 'set-cookie': cookiesFor(site.account) }).end();
      if (path === '/auth/login') return page(answer, 'Log in to My Bank', '<a id="microsoft" href="/flowie/api/v1/auth/microsoft/start?next=/">Continue with Microsoft</a> <a id="direct" href="https://login.microsoftonline.com/x">direct</a> <a id="site" href="https://example.com/x">site</a> <a id="blank" target="_blank" href="https://example.com/y">blank</a> <a id="inside" href="/flowie/team/inbox">inbox</a>');
      if (!path.startsWith('/api/')) return site.web ? site.web(path, answer, !!cookie(request, 'flowie_refresh')) : page(answer, 'Flowie');

      const me = access.get(cookie(request, 'flowie_access'));
      if (!me) return wrong(401);
      if (site.gate?.test(path)) await site.gate.open;
      if (line === 'GET /api/v1/users/me') return json({ ...person(me), email: 'someone@example.com' });
      if (line === 'GET /api/v1/workspaces/me') return json(site.workspaces.map((id) => ({ id: `m-${id}`, role: 'MEMBER', workspace: { id, name: `Team ${id}`, slug: id } })));
      if (line === 'POST /api/v1/auth/presence') return json({});
      const office = url.searchParams.get('workspaceId');
      if (line === 'GET /api/v1/users' && (site.lose?.test(path) || site.down === office)) return wrong(500);
      if (line === 'GET /api/v1/users') return json([...site.staff[office].map((id) => ({ ...person(id), title: 'Engineer', isOnline: id === 'binh', email: 'x@example.com', teams: [{ role: 'MEMBER' }] })), { id: 'bot', name: 'A bot', teams: [{ role: 'BOT' }] }]);
      const mine = [...conversations.values()].filter(({ members }) => members.includes(me));
      const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
      if (line === 'GET /api/v1/chat/search') {
         const wanted = plain(url.searchParams.get('q'));
         const only = url.searchParams.get('conversationId');
         const messages = mine.filter(({ id, workspaceId }) => (site.across || workspaceId === url.searchParams.get('workspaceId')) && (!only || id === only)).flatMap(({ messages }) => messages).filter(({ content, deletedAt }) => !deletedAt && plain(content).includes(wanted)).sort((one, other) => other.createdAt.localeCompare(one.createdAt) || other.seq - one.seq);
         return json({ conversations: [], messages }, { hasMore: false });
      }
      if (line === 'GET /api/v1/issues/options') return json({ projects: [{ id: 'p1', name: 'Storefront', teamId: 'team1' }, { id: 'p2', name: 'Only to look at', teamId: 'team2' }], members: [{ ...PEOPLE.me, teamRoles: { team1: 'MEMBER', team2: 'VIEWER' } }, { ...PEOPLE.chi, teamRoles: { team1: 'MEMBER' } }, { ...PEOPLE.binh, teamRoles: { team1: 'GUEST' } }] });
      if (line === 'POST /api/v1/issues') {
         const { title, assigneeId, dueDate } = JSON.parse(body);
         const identifier = `KV-${Object.keys(TASKS).length + 20}`;
         TASKS[identifier] = { id: `t-${identifier}`, accessible: true, title, dueDate: dueDate ? `${dueDate}T00:00:00` : null, status: { name: 'Todo', category: 'UNSTARTED', color: '#888888' }, assignee: PEOPLE[assigneeId] ?? null };
         site.tasks.push(JSON.parse(body));
         if (!site.lose?.test(path)) return json({ id: TASKS[identifier].id, identifier }, undefined, 201);
         answer.writeHead(201).flushHeaders();
         return setTimeout(() => request.socket.destroy(), 50);
      }
      const beside = url.searchParams.get('withUserId');
      if (line === 'GET /api/v1/chat/conversations') return json(mine.filter(({ workspaceId }) => site.across || workspaceId === url.searchParams.get('workspaceId')).filter(({ kind, members }) => !beside || (kind === 'group' && members.includes(beside))).map((one) => view(one, me)).sort((one, other) => other.lastMessageAt.localeCompare(one.lastMessageAt)));
      if (line === 'GET /api/v1/chat/unread') return json({ messages: mine.filter(({ muted }) => !muted).reduce((sum, one) => sum + view(one, me).unread, 0) });
      if (line === 'POST /api/v1/chat/conversations') {
         const { userIds, name, workspaceId } = JSON.parse(body);
         const known = site.across && userIds.length === 1 && mine.find(({ kind, members }) => kind === 'direct' && members.includes(userIds[0]));
         if (known) return (known.readOnly = false), json(view(known, me, true), { created: false });
         const id = `n${++made}`;
         add(id, userIds.length > 1 ? 'group' : 'direct', [me, ...userIds], name, workspaceId);
         if (site.lose?.test(path)) return request.socket.destroy();
         return json(view(conversations.get(id), me, true), { created: true }, 201);
      }
      if (line === 'GET /api/v1/search') return json(Object.entries(TASKS).filter(([, { title }]) => title?.toLowerCase().includes(url.searchParams.get('query').toLowerCase())).map(([subtitle, { id, title }]) => ({ id, title, subtitle })));
      const code = /^\/api\/v1\/issues\/lookup\/(.+)$/.exec(path)?.[1];
      if (code) return TASKS[code]?.accessible ? json({ identifier: code, ...TASKS[code] }) : wrong(404);
      const [, file, how] = /^\/api\/v1\/attachments\/([^/]+)(?:\/(\w+))?$/.exec(path) ?? [];
      if (file) {
         const found = files.get(file);
         if (!found) return wrong(404);
         if (request.method === 'DELETE') return files.delete(file), json({ id: file, deleted: true });
         return answer.writeHead(200, { 'content-type': found.mimeType, 'content-disposition': `${how === 'preview' ? 'inline' : 'attachment'}; filename="${found.filename}"` }).end(found.bytes);
      }
      const [, message, deed] = /^\/api\/v1\/chat\/messages\/([^/]+)(\/reactions\/toggle|\/issues)?$/.exec(path) ?? [];
      if (message) {
         const place = mine.find(({ messages }) => messages.some(({ id }) => id === message));
         const found = place?.messages.find(({ id }) => id === message);
         if (!found) return wrong(404);
         if (request.method === 'GET') return json(found);
         if (site.refuse) return wrong(400, site.refuse);
         if (deed === '/issues') {
            const [identifier, task] = Object.entries(TASKS).find(([, { id }]) => id === JSON.parse(body).issueId);
            found.issues = [...found.issues.filter((one) => one.identifier !== identifier), { identifier, ...task }];
         } else if (deed) {
            const { emoji } = JSON.parse(body);
            const users = found.reactions.find((one) => one.emoji === emoji)?.userIds ?? [];
            const now = users.includes(me) ? users.filter((one) => one !== me) : [...users, me];
            found.reactions = [...found.reactions.filter((one) => one.emoji !== emoji), ...(now.length ? [{ emoji, count: now.length, reacted: now.includes(me), userIds: now }] : [])];
         } else if (found.author.id !== me) return wrong(403);
         else if (request.method === 'DELETE') Object.assign(found, { content: '', deletedAt: new Date().toISOString(), attachments: [], reactions: [], issues: [], mentionIds: [] });
         else {
            const { content, mentionIds } = JSON.parse(body);
            Object.assign(found, { content, mentionIds, issues: cards(content), editedAt: new Date().toISOString() });
         }
         tell(place, () => ({ type: 'chat.message.updated', conversationId: place.id, messageId: message, seq: found.seq }));
         if (!site.lose?.test(path)) return json(found);
         // Cut after the headers: before them Chromium sends the request again by itself. VI: Cắt sau phần đầu: cắt trước đó thì Chromium tự gửi lại yêu cầu.
         answer.writeHead(200).flushHeaders();
         return setTimeout(() => request.socket.destroy(), 50);
      }
      const [, given, what, whom] = /^\/api\/v1\/chat\/conversations\/([^/]+)(?:\/(\w+))?(?:\/(\w+))?$/.exec(path) ?? [];
      const id = site.merged[given] ?? given;
      const one = mine.find((conversation) => conversation.id === id);
      if (!one) return wrong(404, 'Chat not found.');
      const changed = () => (tell(one, () => ({ type: 'chat.conversation.changed', conversationId: id })), json(view(one, me, true)));
      if (!what && request.method === 'PATCH') return (one.name = JSON.parse(body).name), changed();
      if (!what) return json({ ...view(one, me, true), id: given, mergedIntoId: given === id ? null : id });
      if (what === 'mute') return (one.muted = JSON.parse(body).muted), changed();
      if (what === 'members') {
         if (request.method === 'POST') JSON.parse(body).userIds.forEach((person) => ((one.read[person] = 0), one.members.push(person)));
         else {
            sockets.forEach((socket) => socket.person === whom && socket.send(JSON.stringify({ type: 'chat.conversation.removed', conversationId: id })));
            one.members = one.members.filter((person) => person !== whom);
         }
         return changed();
      }
      if (what === 'issues') return json(one.messages.flatMap(({ id: messageId, issues }) => issues.map((issue) => ({ ...issue, messageId }))));
      if (what === 'files' && request.method === 'GET') {
         const all = one.messages.flatMap(({ id: messageId, seq, attachments, author, createdAt }) => attachments.map((file) => ({ ...file, messageId, seq, createdAt, uploadedBy: author }))).reverse();
         const from = all.findIndex((file) => file.id === url.searchParams.get('before')) + 1;
         const limit = Number(url.searchParams.get('limit'));
         return json(all.slice(from, from + limit), { hasMore: all.length > from + limit });
      }
      if (what === 'read') {
         one.read[me] = Math.max(one.read[me], JSON.parse(body).seq);
         tell(one, () => ({ type: 'chat.read', conversationId: id, userId: me, seq: one.read[me] }));
         return json({});
      }
      if (what === 'typing') return json({});
      if (request.method === 'POST') {
         if (what === 'files') {
            const sent = (await new Response(raw, { headers: { 'content-type': request.headers['content-type'] } }).formData()).get('file');
            if (site.refuse) return wrong(400, site.refuse);
            const made = { id: `f${files.size + 1}`, filename: sent.name.replace(/[^a-zA-Z0-9._-]/g, '_'), mimeType: sent.type || 'application/octet-stream', size: sent.size };
            files.set(made.id, { ...made, bytes: Buffer.from(await sent.arrayBuffer()) });
            if (site.loseFile) return request.socket.destroy();
            await site.hold;
            return json(made);
         }
         const { content, clientKey, mentionIds: mentions, replyToId, attachmentIds } = JSON.parse(body);
         if (site.refuse) return wrong(422, site.refuse);
         if (one.readOnly) return wrong(403, 'You can only read this chat.');
         const known = one.messages.find((message) => message.clientKey === clientKey);
         const made = known ?? say(id, me, content, { clientKey, mentions, attachments: attachmentIds.map((one) => (({ bytes, ...rest }) => rest)(files.get(one))), replyTo: quote(one.messages.find((message) => message.id === replyToId)) });
         if (site.lose?.test(path)) return request.socket.destroy();
         return json(made, undefined, 201);
      }
      const limit = Number(url.searchParams.get('limit') ?? site.page);
      const at = Object.fromEntries(['before', 'after', 'around'].map((key) => [key, url.searchParams.has(key) ? Number(url.searchParams.get(key)) : undefined]));
      if (at.before !== undefined && (await site.older) === 'fail') return wrong(500);
      if (at.after !== undefined && (await site.newer) === 'fail') return wrong(500);
      const all = one.messages;
      const from = at.after !== undefined ? all.findIndex(({ seq }) => seq > at.after) : at.around !== undefined ? Math.max(0, at.around - Math.floor(limit / 2)) : Math.max(0, (at.before ?? all.length + 1) - 1 - limit);
      const part = from < 0 ? [] : all.slice(from, at.before !== undefined ? Math.min(at.before - 1, from + limit) : from + limit);
      return json(part, { hasOlder: !!part.length && part[0].seq > 1, hasNewer: !!part.length && part.at(-1).seq < all.length });
   });
   const line = new WebSocketServer({ noServer: true });
   web.on('upgrade', (request, socket, head) => {
      asked.push('WS');
      if (site.away || site.gone || site.blind) return socket.destroy();
      const person = access.get(cookie(request, 'flowie_access'));
      line.handleUpgrade(request, socket, head, (one) => {
         asked.push(person ? 'WS open' : 'WS 4401'); one.on('close', (code) => asked.push(`WS closed ${code}`));
         if (!person) return one.close(4401);
         one.person = person;
         one.on('message', () => site.mute || one.send('pong')).on('close', () => sockets.delete(one));
         sockets.add(one);
      });
   });
   await new Promise((done) => web.listen(18320, '127.0.0.1', done));

   add('direct', 'direct', ['me', 'binh']);
   add('group', 'group', ['me', 'binh', 'chi'], 'Release room');
   return {
      url: `http://127.0.0.1:${web.address().port}/flowie`,
      asked, sought, site, sockets, conversations, files, say, add,
      send: (event) => sockets.forEach((one) => one.send(JSON.stringify(event))),
      drop: (code) => sockets.forEach((one) => one.close(code)),
      // As when 15 minutes have passed. VI: Như khi đã qua 15 phút.
      expire: () => access.clear(),
      end: () => refresh.clear(),
      close: () => (sockets.forEach((one) => one.terminate()), web.closeAllConnections(), web.close()),
   };
}

// Runs in the main process: which stores of the partition hold something of the server's pages, after writing to each when asked.
// VI: Chạy trong tiến trình chính: những kho nào của partition đang giữ thứ gì của các trang máy chủ, sau khi ghi vào từng kho nếu được yêu cầu.
export async function keptByPages({ BrowserWindow }, { partition, url, write }) {
   const page = new BrowserWindow({ show: false, webPreferences: { partition } });
   try {
      await page.loadURL(url);
      return await page.webContents.executeJavaScript(`(async () => {
         if (${!!write}) {
            localStorage.setItem('draft', 'x');
            await new Promise((done, fail) => Object.assign(indexedDB.open('old'), { onsuccess: ({ target }) => done(target.result.close()), onerror: fail }));
            await caches.open('old');
         }
         return [['localStorage', localStorage.length], ['indexedDB', (await indexedDB.databases()).length], ['caches', (await caches.keys()).length]].flatMap(([name, count]) => (count ? [name] : []));
      })()`);
   } finally {
      page.destroy();
   }
}
