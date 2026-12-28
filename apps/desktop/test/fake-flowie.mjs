// A stand-in for Flowie's MCP endpoint, under `/flowie` as the real one stands. `state.tools` answers each tool, `state.token` is
// the token it takes, `state.asked` keeps what came in, and a tool named in `state.lose` does its work but its answer is lost.
// VI: Bản giả của endpoint MCP của Flowie, nằm dưới `/flowie` như server thật. `state.tools` trả lời từng tool, `state.token` là
// VI: token nó nhận, `state.asked` giữ những gì đã tới, còn tool có tên trong `state.lose` vẫn làm việc nhưng câu trả lời bị mất.
import { createServer } from 'node:http';

export async function fakeFlowie(tools = {}) {
   const state = {
      token: 'token-one',
      asked: [],
      lose: new Set(),
      tools: {
         get_my_access: () => ({ workspaceId: 'w1', scopes: ['context:read', 'issues:read', 'projects:read'], userId: 'u1', userName: 'Minh' }),
         list_workspaces: () => ({ items: [{ id: 'w1', name: 'Team one', slug: 'team-one' }] }),
         ...tools,
      },
   };
   const server = createServer(async (request, response) => {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const answer = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (request.method !== 'POST' || request.url !== '/flowie/mcp/') return response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Some site</title>');
      const { id, params } = JSON.parse(Buffer.concat(chunks).toString());
      state.asked.push({ tool: params.name, args: params.arguments, cookie: request.headers.cookie });
      if (request.headers.authorization !== `Bearer ${state.token}`) return answer(401, { error: 'invalid_token' });
      const tool = state.tools[params.name];
      const value = tool ? await tool(params.arguments) : { error: 'Not Found', message: 'Tool not found.', statusCode: 404 };
      if (state.lose.has(params.name)) return response.destroy();
      answer(200, { jsonrpc: '2.0', id, result: { isError: !!value.statusCode, structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] } });
   });
   await new Promise((done) => server.listen(0, '127.0.0.1', done));
   const { port } = server.address();
   return {
      state,
      address: `http://127.0.0.1:${port}/flowie`,
      root: `http://127.0.0.1:${port}`,
      stop: () => {
         server.closeAllConnections();
         return new Promise((done) => server.close(done));
      },
      start: () => new Promise((done) => server.listen(port, '127.0.0.1', done)),
   };
}
