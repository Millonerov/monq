import type { IncomingMessage, ServerResponse } from 'http';
import app from '../server';

export default function handler(req: IncomingMessage, res: ServerResponse) {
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
  return app(req, res);
}
