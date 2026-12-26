import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { attachAdminSession } from './auth/middleware';
import type { AppConfig } from './config';
import type { Db } from './db/database';
import { LibraryError, type LibraryService } from './library/service';
import { createAdminRouter } from './routes/admin';
import { createPublicRouter } from './routes/public';

export interface AppDependencies {
  config: AppConfig;
  db: Db;
  service: LibraryService;
}

/**
 * Build the Express application. Security middleware is applied globally; admin routes always
 * check the server-side session and role, and state-changing admin routes require a CSRF token.
 */
export function createApp({ config, db, service }: AppDependencies): express.Express {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'script-src-attr': ["'none'"],
          'style-src': ["'self'", "'unsafe-inline'"],
          'style-src-attr': ["'unsafe-inline'"],
          'img-src': ["'self'", 'data:', 'blob:'],
          'font-src': ["'self'", 'data:'],
          'connect-src': ["'self'"],
          'object-src': ["'none'"],
          'base-uri': ["'self'"],
          'form-action': ["'self'"],
          'frame-ancestors': ["'none'"],
          'worker-src': ["'self'"],
          'manifest-src': ["'self'"],
          'upgrade-insecure-requests': null,
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-origin' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      // HSTS is only meaningful when the app is served over HTTPS in production.
      strictTransportSecurity: config.nodeEnv === 'production' && config.cookieSecure === 'true' ? undefined : false,
    }),
  );

  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.use(express.json({ limit: '128kb' }));
  app.use(cookieParser());
  app.use(attachAdminSession(db));

  app.use('/api', createPublicRouter(service));
  app.use('/api/admin', createAdminRouter(service, db, config));

  // Unknown API routes never fall through to the SPA HTML.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'API முகவரி காணப்படவில்லை.' } });
  });

  // Built single-page app (production build).
  const distDir = config.distDir;
  const indexFile = path.join(distDir, 'index.html');
  let indexHtml: string | null = null;
  try {
    if (fs.existsSync(indexFile)) indexHtml = fs.readFileSync(indexFile, 'utf8');
  } catch {
    indexHtml = null;
  }

  if (indexHtml !== null) {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const rel = filePath.slice(distDir.length).replace(/\\/g, '/');
          if (rel.startsWith('/assets/')) {
            // Vite assets are content-hashed and safe to cache for a long time.
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (rel === '/sw.js' || rel === '/index.html' || rel === '/theme-boot.js' || rel.endsWith('.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (rel.startsWith('/icons/')) {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      }),
    );
  }

  // SPA history fallback for client routes such as /library, /read/bg-2 or /admin.
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    if (indexHtml === null) {
      res
        .status(503)
        .type('text/plain; charset=utf-8')
        .send(
          'Bhaktivedanta VedaBase Tamil API இயங்குகிறது. முன்பக்கம் இன்னும் கட்டப்படவில்லை: `npm run build` இயக்கி, பின்னர் சேவையை மறுதொடக்கம் செய்யவும்.\n' +
            'The API is running, but the web app has not been built yet. Run `npm run build` and restart.',
        );
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(indexHtml);
  });

  // Central error handler — never leak stack traces or storage paths to clients.
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof LibraryError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: { code: 'file_too_large', message: 'கோப்பு அளவு அனுமதிக்கப்பட்ட வரம்பை மீறுகிறது.' } });
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        res.status(400).json({ error: { code: 'too_many_files', message: 'ஒரே நேரத்தில் அனுமதிக்கப்பட்ட கோப்புகளின் எண்ணிக்கையை மீறிவிட்டது.' } });
        return;
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        res.status(400).json({ error: { code: 'unexpected_file', message: 'எதிர்பாராத கோப்புப் புலம் அனுப்பப்பட்டுள்ளது.' } });
        return;
      }
      res.status(400).json({ error: { code: 'upload_error', message: 'கோப்பு பதிவேற்றத்தில் பிழை.' } });
      return;
    }
    const anyErr = err as { type?: string; status?: number; statusCode?: number; message?: string; stack?: string };
    if (anyErr?.type === 'entity.too.large' || anyErr?.status === 413 || anyErr?.statusCode === 413) {
      res.status(413).json({ error: { code: 'payload_too_large', message: 'கோரிக்கை அளவு மிகப் பெரியது.' } });
      return;
    }
    if (err instanceof SyntaxError && (anyErr.status === 400 || anyErr.statusCode === 400)) {
      res.status(400).json({ error: { code: 'invalid_json', message: 'JSON உருவாக்கம் தவறானது.' } });
      return;
    }
    console.error('[server] unexpected error:', anyErr?.message ?? err);
    if (config.nodeEnv !== 'production' && anyErr?.stack) console.error(anyErr.stack);
    res.status(500).json({ error: { code: 'internal_error', message: 'சேவையகத்தில் எதிர்பாராத பிழை ஏற்பட்டது.' } });
  });

  return app;
}
