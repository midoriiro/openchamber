import http from 'node:http';
import { findDefinitions } from './definition.js';

const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
const token = process.env.OPENCHAMBER_SERVICE_TOKEN;
if (!port || !token) throw new Error('OpenChamber service environment is required.');

const json = (res, status, value) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(value));
};

const readBody = async (req) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new Error('Request too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
};

http.createServer(async (req, res) => {
  if (req.headers.authorization !== 'Bearer ' + token) return json(res, 401, { error: 'unauthorized' });
  if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true });
  if (req.method !== 'POST' || req.url !== '/code-intelligence/definition') return json(res, 404, { error: 'not-found' });
  let request;
  try {
    request = await readBody(req);
    if (request?.v !== 1 || request.method !== 'definition' || typeof request.requestId !== 'string') {
      return json(res, 400, { error: 'invalid-request' });
    }
    const locations = findDefinitions(request);
    return json(res, 200, { requestId: request.requestId, ok: true, data: { locations } });
  } catch (error) {
    if (typeof request?.requestId !== 'string') return json(res, 400, { error: 'invalid-request' });
    return json(res, 200, {
      requestId: request.requestId, ok: false,
      error: { code: 'DEFINITION_FAILED', message: error instanceof Error ? error.message.slice(0, 1024) : 'Definition failed.' },
    });
  }
}).listen(port, '127.0.0.1');
