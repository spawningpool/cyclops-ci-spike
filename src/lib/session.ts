import { createHmac, timingSafeEqual } from 'node:crypto';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { getEnv } from '@/env';
import { db } from '@/lib/db';

const COOKIE = 'session';
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

interface Payload {
  uid: string;
  exp: number;
}

function sign(body: string): string {
  return createHmac('sha256', getEnv().SESSION_SECRET).update(body).digest('base64url');
}

/** `<base64url json>.<hmac>`: tamper-evident, not encrypted; the payload holds no secrets. */
export function encodeSession(payload: Payload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

export function decodeSession(value: string, now = Date.now()): Payload | null {
  const [body, mac] = value.split('.');
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body));
  const actual = Buffer.from(mac);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as Payload;
    return typeof payload.uid === 'string' && payload.exp > now ? payload : null;
  } catch {
    return null;
  }
}

export async function startSession(userId: string): Promise<void> {
  const exp = Date.now() + MAX_AGE_SECONDS * 1000;
  (await cookies()).set(COOKIE, encodeSession({ uid: userId, exp }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: getEnv().APP_URL.startsWith('https://'),
    path: '/',
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(COOKIE);
}

export async function currentUser() {
  const value = (await cookies()).get(COOKIE)?.value;
  const payload = value ? decodeSession(value) : null;
  if (!payload) return null;
  return db.user.findUnique({
    where: { id: payload.uid },
    select: { id: true, email: true, name: true },
  });
}

export async function requireUser() {
  const user = await currentUser();
  if (!user) redirect('/login');
  return user;
}
