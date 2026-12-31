import WebSocket from 'ws';

const baseUrl = (process.env.SMOKE_BASE_URL || 'http://127.0.0.1:5000').replace(/\\/$/, '');
const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS || 5000);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${baseUrl}${path}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function checkHealth(path, label) {
  const response = await request(path);
  assert(response.status === 200, `${label}: expected HTTP 200, received ${response.status}`);
  const body = await response.json();
  assert(body.status === 'ok', `${label}: response status was not "ok"`);
  console.log(`PASS ${label}`);
}

async function checkPublicMarkets() {
  const response = await request('/api/markets');
  assert(response.status === 200, `Public markets: expected HTTP 200, received ${response.status}`);
  const body = await response.json();
  assert(body.success === true && Array.isArray(body.data) && body.data.length > 0,
    'Public markets: expected a non-empty market list');
  console.log(`PASS public markets (${body.data.length} markets)`);
}

async function checkProtectedApi() {
  const response = await request('/api/portfolio');
  assert(response.status === 401,
    `Protected portfolio API: expected unauthenticated HTTP 401, received ${response.status}`);
  console.log('PASS protected portfolio API rejects unauthenticated requests');
}

async function checkUnauthenticatedWebSocket() {
  const wsUrl = baseUrl.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:') + '/ws';
  await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) reject(error);
      else resolve();
    };

    const socket = new WebSocket(wsUrl);
    const timeout = setTimeout(() => {
      socket.terminate();
      finish(new Error('WebSocket authentication check timed out'));
    }, timeoutMs);

    socket.once('unexpected-response', (_request, response) => {
      const status = response.statusCode;
      response.resume();
      if (status === 401) {
        console.log('PASS WebSocket rejects unauthenticated handshakes');
        finish();
      } else {
        finish(new Error(`WebSocket: expected HTTP 401, received ${status}`));
      }
    });
    socket.once('open', () => {
      socket.close();
      finish(new Error('WebSocket accepted a connection without an authentication token'));
    });
    socket.once('error', error => {
      finish(new Error(`WebSocket connection failed before an HTTP rejection could be verified: ${error.message}`));
    });
  });
}

async function main() {
  console.log(`ApexTrade deployment smoke check: ${baseUrl}`);
  await checkHealth('/health/live', 'liveness endpoint');
  await checkHealth('/health/ready', 'database readiness endpoint');
  await checkPublicMarkets();
  await checkProtectedApi();
  await checkUnauthenticatedWebSocket();
  console.log('All deployment smoke checks passed.');
}

main().catch(error => {
  console.error(`DEPLOYMENT SMOKE CHECK FAILED: ${error.message}`);
  process.exitCode = 1;
});
