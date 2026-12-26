# Project Instructions (Tamil Bhaktivedanta VedaBase)

## Default publish workflow for routine website edits
For routine edits to this Tamil VedaBase website, follow this workflow automatically unless the user says not to publish:

1. **Edit** the requested change.
2. **Test**: run `npm run typecheck` and `npm run build` (fix real errors before continuing).
3. **Commit** only relevant files (never commit `.env`, credentials, local databases, `data/`, `storage/`, `staging/`, `dist/`, or unrelated files).
4. **Push** normally to `main` on `https://github.com/sriramb2008/vedabase-tamil-library.git` (no force-push).
5. **Vercel deployment**: allow Vercel to deploy the new commit for https://tamilbbt.vercel.app.
6. **Verify live website**: check the live site when access is available; a successful push alone does not confirm deployment. If Vercel/browser access is unavailable, report the limitation honestly.

## Safety
- Preserve Tamil scripture/EPUB content, book IDs/chapter IDs/verse IDs, bookmarks/reading progress, and existing design unless explicitly requested.
- Do not force-push or reset user data.
