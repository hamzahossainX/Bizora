import Link from 'next/link';

export default function Pagination({
  page,
  totalPages,
  hrefFor,
}: {
  page: number;
  totalPages: number;
  hrefFor: (p: number) => string;
}) {
  if (totalPages <= 1) return null;
  const items: (number | 'ellipsis')[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || (p >= page - 1 && p <= page + 1)) items.push(p);
    else if (items[items.length - 1] !== 'ellipsis') items.push('ellipsis');
  }
  return (
    <nav aria-label="Pagination" className="mt-12 flex items-center justify-center gap-1.5">
      {page > 1 && (
        <Link
          href={hrefFor(page - 1)}
          className="px-3 py-1.5 rounded-sm text-body-sm font-medium text-fg hover:bg-surface-2 transition-colors"
        >
          Previous
        </Link>
      )}
      {items.map((item, idx) =>
        item === 'ellipsis' ? (
          <span key={`el-${idx}`} className="px-2 text-fg-muted" aria-hidden="true">
            …
          </span>
        ) : (
          <Link
            key={item}
            href={hrefFor(item)}
            aria-current={item === page ? 'page' : undefined}
            className={`min-w-9 h-9 px-2 flex items-center justify-center rounded-sm text-body-sm font-medium transition-colors ${
              item === page ? 'bg-fg text-bg' : 'text-fg hover:bg-surface-2'
            }`}
          >
            {item}
          </Link>
        ),
      )}
      {page < totalPages && (
        <Link
          href={hrefFor(page + 1)}
          className="px-3 py-1.5 rounded-sm text-body-sm font-medium text-fg hover:bg-surface-2 transition-colors"
        >
          Next
        </Link>
      )}
    </nav>
  );
}
