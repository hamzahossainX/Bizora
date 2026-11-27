import { z } from 'zod';
import type { StaffUser } from '@/lib/admin/types';
import {
  apiError,
  clearCookie,
  cookie,
  json,
  type MockRequest,
  type MockResponse,
  noContent,
  zodFields,
} from '../http';
import { getDb } from '../db';

export const ADMIN_COOKIE = 'aur_admin_session';

function randomHex(length: number): string {
  const chars = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function requireStaff(req: MockRequest): { staff: StaffUser } | MockResponse {
  const token = req.cookies[ADMIN_COOKIE];
  if (!token) {
    return apiError(401, 'UNAUTHENTICATED', 'Please sign in.');
  }

  const db = getDb();
  const staffId = db.adminSessions.get(token);
  if (!staffId) {
    return apiError(401, 'UNAUTHENTICATED', 'Please sign in.');
  }

  const staff = db.staff.find((s) => s.id === staffId);
  if (!staff) {
    return apiError(401, 'UNAUTHENTICATED', 'Please sign in.');
  }

  const cleanStaff: StaffUser = {
    id: staff.id,
    email: staff.email,
    name: staff.name,
    role: staff.role,
    lastSignInAt: staff.lastSignInAt,
  };
  return { staff: cleanStaff };
}

export function requireAdmin(req: MockRequest): { staff: StaffUser } | MockResponse {
  const result = requireStaff(req);
  if ('status' in result) {
    return result;
  }
  if (result.staff.role === 'viewer') {
    return apiError(403, 'FORBIDDEN', 'You have view-only access.');
  }
  return result;
}

const SignInSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export function signIn(req: MockRequest): MockResponse {
  const parseResult = SignInSchema.safeParse(req.body);
  if (!parseResult.success) {
    return apiError(400, 'VALIDATION_FAILED', 'Validation failed.', zodFields(parseResult.error));
  }

  const { email, password } = parseResult.data;
  const lowerEmail = email.toLowerCase();
  const now = Date.now();
  const db = getDb();

  const failures = db.adminSignInFailures.get(lowerEmail) ?? [];
  const recentFailures = failures.filter((t) => now - t < 60000);
  db.adminSignInFailures.set(lowerEmail, recentFailures);

  if (recentFailures.length >= 5) {
    const res = apiError(429, 'RATE_LIMITED', 'Too many attempts. Try again in 60 seconds.', null, {
      retryAfterSeconds: 60,
    });
    res.headers['retry-after'] = '60';
    return res;
  }

  const staff = db.staff.find(
    (s) => s.email.toLowerCase() === lowerEmail && s.password === password,
  );
  if (!staff) {
    recentFailures.push(now);
    db.adminSignInFailures.set(lowerEmail, recentFailures);
    return apiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  db.adminSignInFailures.delete(lowerEmail);
  staff.lastSignInAt = new Date().toISOString();

  const sessionToken = `stfsess_${randomHex(24)}`;
  db.adminSessions.set(sessionToken, staff.id);

  const cleanStaff: StaffUser = {
    id: staff.id,
    email: staff.email,
    name: staff.name,
    role: staff.role,
    lastSignInAt: staff.lastSignInAt,
  };
  return json(200, { staff: cleanStaff }, [cookie(ADMIN_COOKIE, sessionToken, 43200)]);
}

export function signOut(req: MockRequest): MockResponse {
  const token = req.cookies[ADMIN_COOKIE];
  if (token) {
    getDb().adminSessions.delete(token);
  }
  return noContent([clearCookie(ADMIN_COOKIE)]);
}

export function me(req: MockRequest): MockResponse {
  const result = requireStaff(req);
  if ('status' in result) {
    return result;
  }
  return json(200, { staff: result.staff });
}
