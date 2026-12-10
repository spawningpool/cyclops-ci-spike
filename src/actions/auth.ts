'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';

import { db } from '@/lib/db';
import { isUniqueViolation } from '@/lib/db-errors';
import { failure, type FormState } from '@/lib/form-state';
import { hashPassword, verifyPassword } from '@/lib/password';
import { endSession, startSession } from '@/lib/session';

const DUMMY_HASH = `${'0'.repeat(32)}:${'0'.repeat(128)}`;

const Login = z.object({ email: z.email().transform((e) => e.toLowerCase()), password: z.string().min(1) });
const Signup = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(80),
  email: z.email('Enter a valid email address').transform((e) => e.toLowerCase()),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
});

export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = Login.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return failure('Invalid email or password');
  const user = await db.user.findUnique({ where: { email: parsed.data.email } });
  // Verify against a dummy hash for unknown emails so response time does not reveal them.
  const ok = await verifyPassword(parsed.data.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) return failure('Invalid email or password');
  await startSession(user.id);
  redirect('/projects');
}

export async function signup(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = Signup.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? 'Invalid input');
  const { name, email, password } = parsed.data;
  if (await db.user.findUnique({ where: { email } })) {
    return failure('An account with that email already exists');
  }
  const passwordHash = await hashPassword(password);
  try {
    const user = await db.user.create({ data: { name, email, passwordHash } });
    await startSession(user.id);
  } catch (err) {
    // Two signups for one email can both pass the check above; the unique index decides.
    if (isUniqueViolation(err)) return failure('An account with that email already exists');
    throw err;
  }
  redirect('/projects');
}

export async function logout(): Promise<void> {
  await endSession();
  redirect('/login');
}
