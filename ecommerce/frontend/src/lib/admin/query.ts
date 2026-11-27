export type QueryFieldType = 'string' | 'int' | 'enum' | 'intEnum';

export interface QueryFieldSpec<T = unknown> {
  key: string;
  type: QueryFieldType;
  allowed?: readonly (string | number)[];
  default?: T;
}

export type QuerySpec = readonly QueryFieldSpec[];

export function readListQuery<T extends Record<string, unknown>>(
  params: URLSearchParams | Record<string, string | string[] | undefined>,
  spec: QuerySpec,
): T {
  const getParam = (key: string): string | null => {
    if (params instanceof URLSearchParams) {
      return params.get(key);
    }
    const val = params[key];
    if (Array.isArray(val)) return val[0] ?? null;
    return val ?? null;
  };

  const result: Record<string, unknown> = {};

  for (const field of spec) {
    const raw = getParam(field.key);
    if (raw === null || raw === '') {
      continue;
    }

    if (field.type === 'string') {
      const trimmed = raw.trim();
      if (trimmed && trimmed !== field.default) {
        result[field.key] = trimmed;
      }
    } else if (field.type === 'int') {
      const parsed = parseInt(raw, 10);
      if (!Number.isNaN(parsed)) {
        if (field.key === 'page') {
          if (parsed >= 2) {
            result[field.key] = parsed;
          }
        } else if (field.default === undefined || parsed !== field.default) {
          result[field.key] = parsed;
        }
      }
    } else if (field.type === 'enum') {
      if (field.allowed && field.allowed.includes(raw)) {
        if (field.default === undefined || raw !== field.default) {
          result[field.key] = raw;
        }
      }
    } else if (field.type === 'intEnum') {
      const parsed = parseInt(raw, 10);
      if (!Number.isNaN(parsed) && field.allowed && field.allowed.includes(parsed)) {
        if (field.default === undefined || parsed !== field.default) {
          result[field.key] = parsed;
        }
      }
    }
  }

  return result as T;
}

export function writeListQuery(query: Record<string, unknown>, spec: QuerySpec): string {
  const params = new URLSearchParams();

  for (const field of spec) {
    const val = query[field.key];
    if (val === undefined || val === null || val === '') continue;

    if (field.type === 'string') {
      const strVal = String(val).trim();
      if (strVal && strVal !== field.default) {
        params.set(field.key, strVal);
      }
    } else if (field.type === 'int') {
      const numVal = typeof val === 'number' ? val : parseInt(String(val), 10);
      if (!Number.isNaN(numVal)) {
        if (field.key === 'page') {
          if (numVal >= 2) {
            params.set(field.key, String(numVal));
          }
        } else if (field.default === undefined || numVal !== field.default) {
          params.set(field.key, String(numVal));
        }
      }
    } else if (field.type === 'enum') {
      const strVal = String(val);
      if (field.allowed && field.allowed.includes(strVal)) {
        if (field.default === undefined || strVal !== field.default) {
          params.set(field.key, strVal);
        }
      }
    } else if (field.type === 'intEnum') {
      const numVal = typeof val === 'number' ? val : parseInt(String(val), 10);
      if (!Number.isNaN(numVal) && field.allowed && field.allowed.includes(numVal)) {
        if (field.default === undefined || numVal !== field.default) {
          params.set(field.key, String(numVal));
        }
      }
    }
  }

  return params.toString();
}

export function withFilter<T extends Record<string, unknown>>(
  query: T,
  patch: Partial<T>,
): T {
  const next = { ...query, ...patch };
  delete next.page;
  return next;
}
