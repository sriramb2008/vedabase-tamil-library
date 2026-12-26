import type { Bookmark } from '../../shared/types';
import { getDb } from './db';

export async function listBookmarks(): Promise<Bookmark[]> {
  const db = await getDb();
  const all = (await db.getAll('bookmarks')) as Bookmark[];
  return all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function getBookmark(id: string): Promise<Bookmark | undefined> {
  const db = await getDb();
  return db.get('bookmarks', id);
}

export async function putBookmark(bookmark: Bookmark): Promise<void> {
  const db = await getDb();
  await db.put('bookmarks', bookmark, bookmark.id);
}

export async function removeBookmark(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('bookmarks', id);
}

export function bookmarkId(bookId: string, unitId?: string, fragment?: string): string {
  return [bookId, unitId ?? '', fragment ?? ''].join('|');
}
