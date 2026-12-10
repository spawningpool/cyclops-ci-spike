'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { db } from '@/lib/db';
import { failure, success, type FormState } from '@/lib/form-state';
import { requireUser } from '@/lib/session';

const Name = z.object({ name: z.string().trim().min(1, 'Name is required').max(80) });

export async function createProject(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = Name.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? 'Invalid name');
  await db.project.create({ data: { name: parsed.data.name, ownerId: user.id } });
  revalidatePath('/projects');
  return success();
}

export async function renameProject(
  id: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const parsed = Name.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? 'Invalid name');
  await db.project.updateMany({
    where: { id, ownerId: user.id },
    data: { name: parsed.data.name },
  });
  revalidatePath('/projects');
  return success();
}

export async function deleteProject(id: string): Promise<void> {
  const user = await requireUser();
  await db.project.deleteMany({ where: { id, ownerId: user.id } });
  revalidatePath('/projects');
}
