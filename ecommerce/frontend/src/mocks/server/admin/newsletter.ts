import { getDb } from '../db';
import { json, type MockResponse, queryOne } from '../http';

export function listNewsletter(
  query?: Record<string, string | string[] | undefined>,
): MockResponse {
  const db = getDb();
  const q = (queryOne(query, 'q') || '').toLowerCase().trim();

  let list: { email: string; createdAt: string }[] = [];
  for (const email of db.newsletter) {
    const createdAt = db.newsletterDates?.get(email) || '2026-06-01T09:00:00Z';
    list.push({ email, createdAt });
  }

  if (q) {
    list = list.filter((item) => item.email.toLowerCase().includes(q));
  }

  // Newest first
  list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const totalItems = list.length;
  const pageStr = queryOne(query, 'page');
  const pageSizeStr = queryOne(query, 'pageSize');
  const page = pageStr && /^\d+$/.test(pageStr) ? Math.max(1, parseInt(pageStr, 10)) : 1;
  const pageSize =
    pageSizeStr && /^\d+$/.test(pageSizeStr)
      ? Math.min(100, Math.max(1, parseInt(pageSizeStr, 10)))
      : 25;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const offset = (page - 1) * pageSize;
  const items = list.slice(offset, offset + pageSize);

  return json(200, {
    items,
    page,
    pageSize,
    totalItems,
    totalPages,
  });
}
