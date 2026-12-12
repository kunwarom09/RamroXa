import { NextResponse } from 'next/server';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const dynamic = 'force-dynamic';

const ALLOWED_HOSTS = new Set(['drive.google.com', 'lh3.googleusercontent.com']);
const CACHE_DIR = path.join(process.cwd(), 'public', 'uploads', 'cache');

// Simple in-process queue (max 6 concurrent upstream fetches) + in-flight deduplication + memory index
const inFlight = new Map();
const cachedIndex = new Map();
const queue = [];
let activeCount = 0;
const MAX_CONCURRENT = 10;

function runQueued(task) {
  return new Promise((resolve, reject) => {
    const run = async () => {
      activeCount++;
      try {
        resolve(await task());
      } catch (err) {
        reject(err);
      } finally {
        activeCount--;
        if (queue.length > 0) {
          const next = queue.shift();
          next();
        }
      }
    };

    if (activeCount < MAX_CONCURRENT) {
      run();
    } else {
      queue.push(run);
    }
  });
}

function getExtFromContentType(ct = '') {
  const lower = ct.toLowerCase();
  if (lower.includes('webp')) return '.webp';
  if (lower.includes('png')) return '.png';
  if (lower.includes('gif')) return '.gif';
  if (lower.includes('avif')) return '.avif';
  return '.jpg';
}

function getContentTypeFromExt(ext = '') {
  switch (ext.toLowerCase()) {
    case '.webp':
      return 'image/webp';
    case '.png':
      return 'image/png';
    case '.gif':
      return 'image/gif';
    case '.avif':
      return 'image/avif';
    default:
      return 'image/jpeg';
  }
}

async function findCachedFile(hash) {
  const mem = cachedIndex.get(hash);
  if (mem) return mem;
  for (const ext of ['.jpg', '.webp', '.png', '.gif', '.avif']) {
    const full = path.join(CACHE_DIR, `${hash}${ext}`);
    try {
      await fs.promises.access(full);
      const entry = { path: full, contentType: getContentTypeFromExt(ext) };
      cachedIndex.set(hash, entry);
      return entry;
    } catch {
      // not cached with this extension
    }
  }
  return null;
}

async function fetchWithRetry(targetUrl) {
  let lastStatus = 500;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) {
      await new Promise((r) => setTimeout(r, 700 * attempt));
    }
    const res = await fetch(targetUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; HipshadeMediaCache/1.0)',
        Accept: 'image/*,*/*;q=0.8'
      }
    });
    lastStatus = res.status;
    if (res.status === 429 || res.status >= 500) {
      continue;
    }
    if (!res.ok) {
      throw new Error(`Upstream returned HTTP ${res.status}`);
    }
    const ct = res.headers.get('content-type') || 'image/jpeg';
    if (!ct.toLowerCase().startsWith('image/')) {
      throw new Error(`Unexpected content-type: ${ct}`);
    }
    const arr = await res.arrayBuffer();
    return { buffer: Buffer.from(arr), contentType: ct };
  }
  throw new Error(`Upstream rate-limited or failed (HTTP ${lastStatus})`);
}

export async function GET(req) {
  try {
    const { searchParams } = new URL(req.url);
    const rawUrl = searchParams.get('url') || '';
    if (!rawUrl) {
      return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
    }

    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return NextResponse.json({ error: 'Invalid URL' }, { status: 400 });
    }

    if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
      return NextResponse.json({ error: 'Host not allowed' }, { status: 403 });
    }

    const hash = crypto.createHash('sha1').update(rawUrl).digest('hex');
    const cached = await findCachedFile(hash);
    if (cached) {
      try {
        const data = await fs.promises.readFile(cached.path);
        return new NextResponse(data, {
          status: 200,
          headers: {
            'Content-Type': cached.contentType,
            'Cache-Control': 'public, max-age=31536000, immutable'
          }
        });
      } catch {
        cachedIndex.delete(hash);
      }
    }

    let pending = inFlight.get(hash);
    if (!pending) {
      pending = runQueued(async () => {
        const result = await fetchWithRetry(rawUrl);
        await fs.promises.mkdir(CACHE_DIR, { recursive: true });
        const ext = getExtFromContentType(result.contentType);
        const outPath = path.join(CACHE_DIR, `${hash}${ext}`);
        await fs.promises.writeFile(outPath, result.buffer);
        cachedIndex.set(hash, { path: outPath, contentType: result.contentType });
        return result;
      }).finally(() => {
        inFlight.delete(hash);
      });
      inFlight.set(hash, pending);
    }

    const { buffer, contentType } = await pending;
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable'
      }
    });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Failed to proxy image' }, { status: 502 });
  }
}
