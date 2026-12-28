// Asks one question of the running app's page: evaluates an expression over the debugging port of a
// TEST build (a release refuses to open one) and prints the answer as JSON. Nothing to install: the
// Node on GitHub's Macs has fetch and WebSocket.
//
//   node page.mjs <port> '<expression>'
const [port, expression] = process.argv.slice(2);

async function pageAddress() {
  for (let left = 60; left > 0; left -= 1) {
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`)
      .then((answer) => answer.json())
      .catch(() => []);
    const page = targets.find((target) => target.type === 'page');
    if (page !== undefined) return page.webSocketDebuggerUrl;
    await new Promise((done) => setTimeout(done, 1000));
  }
  throw new Error(`no page on port ${port}`);
}

function ask(address) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(address);
    setTimeout(() => reject(new Error('the page did not answer in 90 seconds')), 90_000).unref();
    socket.onerror = () => reject(new Error('the connection failed'));
    socket.onopen = () =>
      socket.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: { expression, awaitPromise: true, returnByValue: true },
        })
      );
    socket.onmessage = ({ data }) => {
      const { id, result } = JSON.parse(data);
      if (id !== 1) return;
      socket.close();
      if (result.exceptionDetails) reject(new Error(JSON.stringify(result.exceptionDetails)));
      else resolve(result.result.value);
    };
  });
}

try {
  process.stdout.write(`${JSON.stringify(await ask(await pageAddress()))}\n`);
  process.exit(0);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
  process.exit(1);
}
