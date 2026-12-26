import { Router, type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import { CATEGORY_KEYS } from '../../shared/constants';
import { clearSessionCookie, requireAdmin, requireCsrf, setSessionCookie } from '../auth/middleware';
import { getDummyHash, verifyPassword } from '../auth/password';
import { cleanupExpiredSessions, createSession, deleteSession } from '../auth/sessions';
import type { AppConfig } from '../config';
import type { Db } from '../db/database';
import type { ImportOutcome, LibraryService } from '../library/service';
import { isEpubFilename, normalizeUploadFilename, sniffImageMime } from '../util/filename';

interface AdminUserRow {
  id: string;
  username: string;
  password_hash: string;
  role: string;
  failed_attempts: number;
  locked_until: string | null;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

const loginSchema = z.object({
  username: z.string().trim().min(1).max(80),
  password: z.string().min(1).max(300),
});

const metadataSchema = z
  .object({
    title: z.string().max(300).optional(),
    subtitle: z.string().max(300).nullable().optional(),
    author: z.string().max(300).nullable().optional(),
    translator: z.string().max(300).nullable().optional(),
    publisher: z.string().max(200).nullable().optional(),
    description: z.string().max(6000).nullable().optional(),
    language: z.string().max(12).optional(),
    category: z.string().max(60).optional(),
  })
  .strict();

function wrap(handler: (req: Request, res: Response, next: NextFunction) => Promise<void> | void) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function rejected(code: string, message: string): ImportOutcome {
  return { status: 'rejected', code, message };
}

export function createAdminRouter(service: LibraryService, db: Db, config: AppConfig): Router {
  const router = Router();

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 12,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => !config.rateLimitEnabled,
    message: {
      error: {
        code: 'rate_limited',
        message: 'பல உள்நுழைவு முயற்சிகள் செய்யப்பட்டுள்ளன. சிறிது நேரம் கழித்து மீண்டும் முயலவும்.',
      },
    },
  });

  const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => !config.rateLimitEnabled,
    message: { error: { code: 'rate_limited', message: 'பதிவேற்ற முயற்சிகள் அதிகம். சிறிது நேரம் கழித்து முயலவும்.' } },
  });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxEpubBytes,
      files: config.maxUploadFiles,
      fields: 10,
      fieldSize: 4096,
    },
  });

  const csrf = requireCsrf(config);

  /* ------------------------------ auth ------------------------------ */

  router.post(
    '/login',
    loginLimiter,
    wrap(async (req, res) => {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: { code: 'invalid_request', message: 'பயனர் பெயர் மற்றும் கடவுச்சொல்லை உள்ளிடவும்.' } });
        return;
      }
      const { username, password } = parsed.data;
      const now = new Date();
      const nowIso = now.toISOString();
      const genericError = {
        error: { code: 'invalid_credentials', message: 'பயனர் பெயர் அல்லது கடவுச்சொல் தற்போது சரியில்லை.' },
      };

      const user = db.prepare('SELECT * FROM admin_users WHERE username = ?').get(username) as AdminUserRow | undefined;
      if (!user) {
        // Spend the same scrypt work as a real verification so timing does not reveal valid usernames.
        await verifyPassword(password, await getDummyHash());
        service.audit(`unknown:${username.slice(0, 40)}`, 'admin.login_failed', null, { reason: 'unknown_user' });
        res.status(401).json(genericError);
        return;
      }
      if (user.locked_until && new Date(user.locked_until).getTime() > now.getTime()) {
        service.audit(user.username, 'admin.login_blocked', null, { reason: 'locked' });
        res.status(429).json({
          error: {
            code: 'account_locked',
            message: 'பல தோல்வியான முயற்சிகள் காரணமாக கணக்கு தற்காலிகமாக பூட்டப்பட்டுள்ளது. சிறிது நேரம் கழித்து மீண்டும் முயலவும்.',
          },
        });
        return;
      }
      const valid = await verifyPassword(password, user.password_hash);
      if (!valid) {
        const attempts = Number(user.failed_attempts) + 1;
        if (attempts >= MAX_FAILED_ATTEMPTS) {
          const lockUntil = new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString();
          db.prepare('UPDATE admin_users SET failed_attempts = 0, locked_until = ?, updated_at = ? WHERE id = ?').run(
            lockUntil,
            nowIso,
            user.id,
          );
          service.audit(user.username, 'admin.account_locked', null, { minutes: LOCK_MINUTES });
        } else {
          db.prepare('UPDATE admin_users SET failed_attempts = ?, updated_at = ? WHERE id = ?').run(attempts, nowIso, user.id);
        }
        service.audit(user.username, 'admin.login_failed', null, { reason: 'bad_password', attempts });
        res.status(401).json(genericError);
        return;
      }

      cleanupExpiredSessions(db, now);
      db.prepare('UPDATE admin_users SET failed_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?').run(
        nowIso,
        nowIso,
        user.id,
      );
      const session = createSession(
        db,
        user.id,
        { ip: req.ip, userAgent: req.get('user-agent') ?? '' },
        config.sessionTtlHours,
        now,
      );
      setSessionCookie(res, config, req, session.token, config.sessionTtlHours * 3600_000);
      service.audit(user.username, 'admin.login', null, { ip: req.ip });
      res.json({
        user: { username: user.username, role: user.role },
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt,
      });
    }),
  );

  router.get('/me', requireAdmin, (req, res) => {
    const admin = req.admin!;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ user: { username: admin.username, role: admin.role }, csrfToken: admin.csrfToken, expiresAt: admin.expiresAt });
  });

  router.post('/logout', requireAdmin, csrf, (req, res) => {
    const admin = req.admin!;
    deleteSession(db, admin.sessionId);
    clearSessionCookie(res, config, req);
    service.audit(admin.username, 'admin.logout', null, undefined);
    res.json({ ok: true });
  });

  /* ------------------------------ reads ------------------------------ */

  router.get('/books', requireAdmin, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(service.listAdminBooks());
  });

  router.get('/books/:bookId/preview', requireAdmin, (req, res) => {
    const preview = service.getPreview(String(req.params.bookId));
    if (!preview) {
      res.status(404).json({ error: { code: 'not_found', message: 'நூல் அல்லது முன்னோட்ட உள்ளடக்கம் கிடைக்கவில்லை.' } });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(preview);
  });

  router.get(
    '/books/:bookId/cover',
    requireAdmin,
    wrap(async (req, res) => {
      const cover = await service.getCover(String(req.params.bookId), { allowUnpublished: true });
      if (!cover) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', cover.mime);
      res.setHeader('Cache-Control', 'no-store');
      res.send(cover.data);
    }),
  );

  router.get('/audit', requireAdmin, (req, res) => {
    const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ events: service.listAudit(Number.isFinite(limitRaw) ? limitRaw : 100) });
  });

  /* ------------------------------ writes ------------------------------ */

  // Upload one or more EPUBs as new draft books. Only .epub files are accepted.
  router.post(
    '/books',
    requireAdmin,
    csrf,
    uploadLimiter,
    upload.array('files', config.maxUploadFiles),
    wrap(async (req, res) => {
      const files = Array.isArray(req.files) ? req.files : [];
      const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
      if (files.length === 0) {
        res.status(400).json({ error: { code: 'no_files', message: 'EPUB கோப்பு எதுவும் அனுப்பப்படவில்லை.' } });
        return;
      }
      if (!CATEGORY_KEYS.includes(category)) {
        res.status(400).json({ error: { code: 'invalid_category', message: 'தவறான பிரிவு தேர்ந்தெடுக்கப்பட்டுள்ளது.' } });
        return;
      }
      const actor = `admin:${req.admin!.username}`;
      const results: Array<{ originalFilename: string; outcome: ImportOutcome }> = [];

      for (const file of files) {
        const originalFilename = normalizeUploadFilename(file.originalname);
        if (!isEpubFilename(originalFilename)) {
          service.audit(actor, 'upload.rejected', null, {
            originalFilename,
            reason: 'invalid_extension',
            mimetype: file.mimetype,
          });
          results.push({
            originalFilename,
            outcome: rejected('invalid_extension', 'EPUB கோப்புகள் மட்டுமே ஏற்கப்படும் (.epub).'),
          });
          continue;
        }
        try {
          const outcome = await service.importEpub({
            buffer: file.buffer,
            originalFilename,
            category,
            sourceFolder: null,
            actor,
          });
          results.push({ originalFilename, outcome });
        } catch (err) {
          service.audit(actor, 'upload.failed', null, { originalFilename, error: (err as Error).message });
          results.push({
            originalFilename,
            outcome: rejected('import_failed', 'இறக்குமதி செய்யும்போது சேவையகப் பிழை ஏற்பட்டது. மீண்டும் முயலவும்.'),
          });
        }
      }
      res.json({ results });
    }),
  );

  // Replace the current version of a book with a new EPUB while preserving the bookId.
  router.post(
    '/books/:bookId/replace',
    requireAdmin,
    csrf,
    uploadLimiter,
    upload.single('file'),
    wrap(async (req, res) => {
      const bookId = String(req.params.bookId);
      const actor = `admin:${req.admin!.username}`;
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: { code: 'no_file', message: 'EPUB கோப்பு அனுப்பப்படவில்லை.' } });
        return;
      }
      const originalFilename = normalizeUploadFilename(file.originalname);
      if (!isEpubFilename(originalFilename)) {
        service.audit(actor, 'replace.rejected', bookId, { originalFilename, reason: 'invalid_extension' });
        res.status(400).json({ error: { code: 'invalid_extension', message: 'EPUB கோப்புகள் மட்டுமே ஏற்கப்படும் (.epub).' } });
        return;
      }
      const outcome = await service.replaceBookVersion(bookId, {
        buffer: file.buffer,
        originalFilename,
        actor,
      });
      res.json({ result: outcome, book: service.getAdminBook(bookId) });
    }),
  );

  router.patch('/books/:bookId', requireAdmin, csrf, (req, res) => {
    const parsed = metadataSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'invalid_request', message: 'உருவாக்கம் தவறானது.', details: parsed.error.issues.slice(0, 8) },
      });
      return;
    }
    const book = service.updateMetadata(String(req.params.bookId), parsed.data, `admin:${req.admin!.username}`);
    res.json({ book });
  });

  router.post('/books/:bookId/publish', requireAdmin, csrf, (req, res) => {
    const book = service.publish(String(req.params.bookId), `admin:${req.admin!.username}`);
    res.json({ book });
  });

  router.post('/books/:bookId/unpublish', requireAdmin, csrf, (req, res) => {
    const book = service.unpublish(String(req.params.bookId), `admin:${req.admin!.username}`);
    res.json({ book });
  });

  router.delete('/books/:bookId', requireAdmin, csrf, (_req, res) => {
    // Permanent/soft deletion is disabled in the normal website workflow to protect scripture data.
    res.status(403).json({
      error: {
        code: 'delete_disabled',
        message: 'Book deletion is disabled to protect the library. Use Unpublish to hide a book from the public catalogue.',
      },
    });
  });

  router.put(
    '/books/:bookId/cover',
    requireAdmin,
    csrf,
    upload.single('file'),
    wrap(async (req, res) => {
      const bookId = String(req.params.bookId);
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: { code: 'no_file', message: 'அட்டைப் படக் கோப்பு அனுப்பப்படவில்லை.' } });
        return;
      }
      const name = normalizeUploadFilename(file.originalname).toLowerCase();
      const allowedExt = /\.(png|jpe?g|webp)$/i.test(name);
      const sniffed = sniffImageMime(file.buffer);
      if (!allowedExt || !sniffed) {
        res.status(400).json({
          error: { code: 'invalid_cover', message: 'PNG, JPEG அல்லது WebP அட்டைப் படங்கள் மட்டுமே ஏற்கப்படும்.' },
        });
        return;
      }
      const book = await service.setCover(bookId, file.buffer, sniffed, `admin:${req.admin!.username}`);
      res.json({ book });
    }),
  );

  return router;
}
