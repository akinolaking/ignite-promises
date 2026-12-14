import { Problem, bad } from './errors.mjs';

export function endpoint(methods, run) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!methods.includes(req.method)) {
      res.setHeader('Allow', methods.join(', '));
      return res.status(405).json({ error: 'Method not allowed' });
    }
    try {
      const result = await run(req);
      return res.status(200).json(result);
    } catch (err) {
      // No tokens, journal text, provider errors or account details in logs or responses.
      if (err instanceof Problem) {
        const body = { error: err.message };
        if (err.code) body.code = err.code;
        return res.status(err.status).json(body);
      }
      return res.status(503).json({ error: 'Service currently unavailable. Please try again.' });
    }
  };
}

export function readBody(req, fields) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
    throw new Problem(415, 'Expected application/json');
  }
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
  catch { return bad(); }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(k => !fields.includes(k))) bad();
  return body;
}

function reject(res, status, message) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(status).json({ error: message });
}

// Accept the original path, or Vercel's internal /api?__action=... rewrite.
// Remove transport metadata only. The application never grants access based
// on hosting share links. Modules still validate every application parameter.
export function router(groups) {
  const handlers = new Map();
  for (const group of groups) {
    for (const [name, handler] of Object.entries(group)) {
      if (!/^[a-z][a-zA-Z]*$/.test(name) || handlers.has(name)) throw new Error('Invalid route: ' + name);
      handlers.set(name, handler);
    }
  }
  return async (req, res) => {
    const [path] = req.url.split('?', 1);
    const direct = /^\/api\/([a-z][a-zA-Z]*)$/.exec(path)?.[1];
    const rewritten = ['/api', '/api/', '/api/index'].includes(path);
    if (!direct && !rewritten) return reject(res, 404, 'Not found');
    const params = new URLSearchParams(req.url.slice(path.length));
    const action = params.getAll('__action');
    if (action.length > 1 || (!rewritten && action.length && action[0] !== direct)) {
      return reject(res, 400, 'Invalid route');
    }
    const name = rewritten ? action[0] : direct;
    const handler = handlers.get(name);
    if (!handler) return reject(res, 404, 'Not found');
    params.delete('__action');
    // The Vercel matcher also appends its named :action capture. It may
    // confirm the selected path, never choose or override that path.
    const captures = params.getAll('action');
    if (captures.length > 1 || (captures.length && captures[0] !== name)) {
      return reject(res, 400, 'Invalid route');
    }
    params.delete('action');
    // A Vercel share URL carries this extra platform parameter. Do not
    // forward its value to domain logic, external providers or telemetry.
    if (params.getAll('_vercel_share').length > 1) return reject(res, 400, 'Invalid route');
    params.delete('_vercel_share');
    // Keep access to the Node request's lazy body parser without modifying it.
    const input = { method: req.method, headers: req.headers, params, get body() { return req.body; },
      // Read the stream before accessing the lazy platform JSON parser.
      rawBody: async () => {
        const cap = 512 * 1024;
        if (Number(req.headers['content-length']) > cap) throw new Problem(413,'Event too large');
        const raw = req.rawBody;
        if (typeof raw === 'string' || Buffer.isBuffer(raw)) {
          if (Buffer.byteLength(raw) > cap) throw new Problem(413,'Event too large');
          return Buffer.from(raw);
        }
        if (req[Symbol.asyncIterator]) {
          const parts = []; let size = 0;
          for await (const chunk of req) {
            size += Buffer.byteLength(chunk);
            if (size > cap) throw new Problem(413,'Event too large');
            parts.push(Buffer.from(chunk));
          }
          return Buffer.concat(parts);
        }
        throw new Problem(400,'Original event required');
      }
    };
    const start = Date.now();
    try { return await handler(input, res); }
    finally {
      if (process.env.VERCEL === '1') console.info(JSON.stringify({
        event: 'api.request', route: name, status: res.statusCode, elapsedMs: Date.now()-start
      }));
    }
  };
}
