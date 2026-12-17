import { brotliCompress, gzip, constants } from 'node:zlib';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);
const MIN_COMPRESS_BYTES = 2048;

type JsonEncoding = 'br' | 'gzip';

function encodingQuality(header: string, encoding: JsonEncoding): number {
  let wildcard: number | undefined;
  for (const entry of header.split(',')) {
    const [rawName, ...parameters] = entry.trim().toLowerCase().split(';');
    const name = rawName.trim();
    const qParameter = parameters.map(value => value.trim()).find(value => value.startsWith('q='));
    const parsed = qParameter ? Number(qParameter.slice(2)) : 1;
    const quality = Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : 0;
    if (name === encoding) return quality;
    if (name === '*') wildcard = quality;
  }
  return wildcard ?? 0;
}

function preferredEncoding(header: string): JsonEncoding | null {
  const br = encodingQuality(header, 'br');
  const gzip = encodingQuality(header, 'gzip');
  if (br <= 0 && gzip <= 0) return null;
  // Prefer Brotli when qualities are equal; otherwise honor the client's q values.
  return br >= gzip && br > 0 ? 'br' : 'gzip';
}

/**
 * Send JSON with optional Brotli/Gzip compression.
 * Existing Cache-Control and Vary values (for example Vary: Cookie) are preserved.
 */
export async function sendCatalogJson(req: Request, res: Response, body: unknown): Promise<Response> {
  const data = Buffer.from(JSON.stringify(body) ?? 'null');
  res.vary('Accept-Encoding');

  const encoding = data.length >= MIN_COMPRESS_BYTES
    ? preferredEncoding(req.get('accept-encoding') || '')
    : null;

  if (!encoding) return res.type('application/json').send(data);

  try {
    const compressed = encoding === 'br'
      ? await brotliAsync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
      : await gzipAsync(data, { level: 5 });

    if (res.headersSent || res.destroyed || res.writableEnded) return res;
    res.removeHeader('Content-Length');
    res.setHeader('Content-Encoding', encoding);
    return res.type('application/json').send(compressed);
  } catch {
    if (res.headersSent || res.destroyed || res.writableEnded) return res;
    return res.type('application/json').send(data);
  }
}
