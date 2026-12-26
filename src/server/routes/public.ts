import { Router, type NextFunction, type Request, type Response } from 'express';
import type { LibraryService } from '../library/service';

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<void> | void;

function wrap(handler: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export function createPublicRouter(service: LibraryService): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  router.get('/catalogue', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(service.getCatalogue());
  });

  router.get(
    '/books/:bookId/content',
    wrap((req, res) => {
      const content = service.getContent(String(req.params.bookId));
      if (!content) {
        res.status(404).json({
          error: { code: 'not_found', message: 'நூல் கிடைக்கவில்லை அல்லது இன்னும் வெளியிடப்படவில்லை.' },
        });
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('ETag', `"${content.checksum}"`);
      res.setHeader('X-Content-Checksum', content.checksum);
      res.send(content.json);
    }),
  );

  router.get('/books/:bookId/toc', (req, res) => {
    const toc = service.getToc(String(req.params.bookId));
    if (!toc) {
      res.status(404).json({
        error: { code: 'not_found', message: 'நூலின் உள்ளடக்க அட்டவணை கிடைக்கவில்லை.' },
      });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(toc);
  });

  router.get(
    '/books/:bookId/cover',
    wrap(async (req, res) => {
      const cover = await service.getCover(String(req.params.bookId));
      if (!cover) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', cover.mime);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('ETag', `"${cover.tag}"`);
      res.send(cover.data);
    }),
  );

  router.get('/search', (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : NaN;
    const limit = Number.isFinite(limitRaw) ? limitRaw : 60;
    res.setHeader('Cache-Control', 'no-store');
    res.json(service.searchPublished(q.slice(0, 200), limit));
  });

  return router;
}
