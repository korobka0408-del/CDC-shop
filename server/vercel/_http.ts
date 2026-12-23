import type { IncomingMessage, ServerResponse } from 'node:http';

export interface VercelRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface VercelResponse extends ServerResponse {
  status?: (code: number) => VercelResponse;
  json?: (body: unknown) => void;
  send?: (body: string | Buffer) => void;
}

export function sendJson(res: VercelResponse, statusCode: number, payload: unknown): void {
  if (res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export function sendText(
  res: VercelResponse,
  statusCode: number,
  contentType: string,
  body: string,
  extraHeaders?: Record<string, string>
): void {
  if (res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', contentType);
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  res.end(body);
}

export function getHeader(req: VercelRequest, name: string): string {
  const raw = req.headers[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] || '';
  return raw || '';
}

export function parseRequestUrl(req: VercelRequest): URL {
  const proto = getHeader(req, 'x-forwarded-proto').split(',')[0]?.trim() || 'https';
  const host =
    getHeader(req, 'x-forwarded-host').split(',')[0]?.trim() || getHeader(req, 'host') || 'localhost';
  const base = `${proto}://${host}`;
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, base);

  // If Vercel rewrote the path internally to /api/index, restore the original requested path from headers
  if (parsed.pathname === '/api/index' || parsed.pathname === '/api/index.js') {
    const headerCandidates = [
      getHeader(req, 'x-vercel-original-path'),
      getHeader(req, 'x-original-url'),
      getHeader(req, 'x-forwarded-uri'),
      getHeader(req, 'x-invoke-path'),
      getHeader(req, 'x-matched-path'),
    ];
    for (const candidate of headerCandidates) {
      const trimmed = candidate.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith('/api/index')) continue;
      if (trimmed.startsWith('/')) {
        const restored = new URL(trimmed, base);
        if (!restored.search && parsed.search) {
          restored.search = parsed.search;
        }
        return restored;
      }
    }
  }

  return parsed;
}

export function getQueryString(req: VercelRequest, url: URL, key: string): string {
  const fromObj = req.query?.[key];
  if (typeof fromObj === 'string') return fromObj;
  if (Array.isArray(fromObj) && typeof fromObj[0] === 'string') return fromObj[0];
  return url.searchParams.get(key) || '';
}

const MAX_BODY_BYTES = 6 * 1024 * 1024;

export async function readJsonBody(
  req: VercelRequest
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }> {
  if (req.body !== undefined) {
    if (typeof req.body === 'object' && req.body !== null && !Array.isArray(req.body)) {
      return { ok: true, data: req.body as Record<string, unknown> };
    }
    if (typeof req.body === 'string') {
      if (!req.body.trim()) return { ok: true, data: {} };
      try {
        const parsed = JSON.parse(req.body);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          return { ok: true, data: parsed as Record<string, unknown> };
        }
        return { ok: false, status: 400, error: 'Некоректний формат запиту.' };
      } catch {
        return { ok: false, status: 400, error: 'Некоректний формат запиту.' };
      }
    }
    return { ok: false, status: 400, error: 'Некоректний формат запиту.' };
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const finish = (
      result: { ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string }
    ) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        finish({ ok: false, status: 413, error: 'Розмір запиту перевищує допустимий ліміт.' });
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (total === 0) {
        finish({ ok: true, data: {} });
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          finish({ ok: true, data: parsed as Record<string, unknown> });
        } else {
          finish({ ok: false, status: 400, error: 'Некоректний формат запиту.' });
        }
      } catch {
        finish({ ok: false, status: 400, error: 'Некоректний формат запиту.' });
      }
    });

    req.on('error', () => {
      finish({ ok: false, status: 400, error: 'Не вдалося прочитати тіло запиту.' });
    });
  });
}
