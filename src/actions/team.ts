'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { db } from '@/lib/db';
import { isUniqueViolation } from '@/lib/db-errors';
import { failure, success, type FormState } from '@/lib/form-state';
import { requireUser } from '@/lib/session';

const Invite = z.object({
  email: z.email('Enter a valid email address').transform((e) => e.toLowerCase()),
});

/** Records the invite as pending. No email is sent: the fixture never reaches the network. */
export async function inviteTeammate(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = Invite.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? 'Invalid email');
  const { email } = parsed.data;
  if (email === user.email) return failure('You are already on the team');
  const existing = await db.invite.findUnique({
    where: { invitedById_email: { invitedById: user.id, email } },
  });
  if (existing) return failure(`${email} has already been invited`);
  try {
    await db.invite.create({ data: { email, invitedById: user.id } });
  } catch (err) {
    if (isUniqueViolation(err)) return failure(`${email} has already been invited`);
    throw err;
  }
  revalidatePath('/team');
  return success();
}
