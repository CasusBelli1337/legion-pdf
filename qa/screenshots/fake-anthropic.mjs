// A local stand-in for the Anthropic API, for the Centurion screenshot only: a
// development build is pointed at it with ANTHROPIC_BASE_URL, so no key and no
// network are needed. It answers about the fictional Whitlock declaration.
import http from 'node:http';

const ANSWER = `Bexley's testimony supports **three points** in the Whitlock declaration:

- **No steel was ordered.** Meridian "never placed that order" (p. 4, lines 5-6).
- **The date could not be met.** "Without the steel, no" (p. 4, line 18).
- **The deposit was kept.** Not returned, to his knowledge (p. 4, lines 20-21).

| Event | Date | Page |
| --- | --- | --- |
| Agreement signed | January 9, 2026 | p. 1 |
| Deposit paid | March 3, 2026 | p. 2 |
| Delivery due | April 14, 2026 | p. 1 |
`;

const PROPOSAL = 'I can number all six pages for the production.';
const BATES = { prefix: 'ASHFORD', startNumber: 1, padWidth: 6, position: 'bottom-right' };

function streamTo(response, model) {
  const send = (type, data) =>
    response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send('message_start', {
    message: {
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 900, output_tokens: 1 },
    },
  });
  const block = (index, content_block, delta) => {
    send('content_block_start', { index, content_block });
    send('content_block_delta', { index, delta });
    send('content_block_stop', { index });
  };
  return {
    text: (text) => block(0, { type: 'text', text: '' }, { type: 'text_delta', text }),
    tool: (name, input) =>
      block(
        1,
        { type: 'tool_use', id: 'toolu_1', name, input: {} },
        { type: 'input_json_delta', partial_json: JSON.stringify(input) }
      ),
    end: (stop_reason) => {
      send('message_delta', {
        delta: { stop_reason, stop_sequence: null },
        usage: { output_tokens: 300 },
      });
      send('message_stop', {});
      response.end();
    },
  };
}

/** Listens on a free local port. A question that mentions Bates gets a card, any other the answer. */
export async function startFakeAnthropic() {
  const server = http.createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const { model, messages } = JSON.parse(body);
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    const stream = streamTo(response, model);
    const wantsBates = /bates/i.test(JSON.stringify(messages.at(-1).content));
    stream.text(wantsBates ? PROPOSAL : ANSWER);
    if (wantsBates) stream.tool('applyBates', BATES);
    stream.end(wantsBates ? 'tool_use' : 'end_turn');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
