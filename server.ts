import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createApiRouter } from './server/router';

export const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '6mb' }));

// Mount API routes, /robots.txt, and /sitemap.xml synchronously for Vercel serverless cold starts
app.use(createApiRouter());

// Always return JSON for unmatched API routes instead of falling through to SPA HTML
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ success: false, error: 'API-маршрут не знайдено.' });
});

// Safe JSON error handler for API errors (never leaks stack traces or raw HTML error pages)
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api')) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 500;
    const message =
      status === 413
        ? 'Розмір запиту перевищує допустимий ліміт.'
        : status === 400
          ? 'Некоректний формат запиту.'
          : 'Тимчасова помилка сервера. Спробуйте ще раз.';
    if (!res.headersSent) {
      res.status(status).json({ success: false, error: message });
    }
    return;
  }
  next(err);
});

const isVercel = Boolean(process.env.VERCEL);
const isProd = process.env.NODE_ENV === 'production';

async function startLocalServer() {
  // Load .env only in local runtime (Vercel provides environment variables directly)
  const dotenvPkg = 'dotenv/config';
  await import(dotenvPkg);

  if (!isProd) {
    // Load Vite dynamically so serverless production bundles never import dev middleware
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));

    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${port}`);
  });
}

if (!isVercel) {
  startLocalServer();
}

export default app;
