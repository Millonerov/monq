import type { IncomingMessage, ServerResponse } from 'http';

type RequestHandler = (req: IncomingMessage, res: ServerResponse) => unknown;
let cachedApp: RequestHandler | null = null;
let loadErrorDetail: string | null = null;

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.url && req.url.includes('__monq_path=')) {
    const urlObj = new URL(req.url, 'http://localhost');
    const monqPath = urlObj.searchParams.get('__monq_path');
    if (monqPath !== null) {
      urlObj.searchParams.delete('__monq_path');
      const qs = urlObj.searchParams.toString();
      const basePath =
        urlObj.pathname === '/api/index' || urlObj.pathname === '/api/index.ts'
          ? `/api/${monqPath.replace(/^\/+/, '')}`
          : urlObj.pathname;
      req.url = `${basePath}${qs ? `?${qs}` : ''}`;
    }
  }

  if (!cachedApp) {
    try {
      const mod = await import('../server.js');
      cachedApp = (mod.default || mod.app) as RequestHandler;
      loadErrorDetail = null;
    } catch (err) {
      loadErrorDetail =
        err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    }
  }

  if (!cachedApp) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error: 'Server initialization failed',
        detail: loadErrorDetail || 'Unknown boot error',
      })
    );
    return;
  }

  return cachedApp(req, res);
}
