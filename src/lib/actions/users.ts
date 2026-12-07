'use server'

import { authActionClient } from '@/lib/actions/client'
import { createUserSchema, updateUserSchema } from '@/lib/validations/users'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { eq, and, asc, sql } from 'drizzle-orm'
import bcrypt from 'bcryptjs'
import { z } from 'zod'

export const createUser = authActionClient
  .schema(createUserSchema)
  .action(async ({ parsedInput, ctx }) => {
    if (ctx.role !== 'admin') {
      throw new Error('Non autorizzato')
    }

    const hashedPassword = await bcrypt.hash(parsedInput.password, 10)

    // Chi arriva va in fondo. Col solo default 0 ogni collaboratore nuovo
    // sarebbe comparso davanti a tutti nelle colonne dell'agenda, e chi lo
    // inserisce non e' detto che vada a sistemare l'ordine.
    const [ultimo] = await db
      .select({ max: sql<number>`coalesce(max(${users.sortOrder}), 0)` })
      .from(users)
      .where(eq(users.tenantId, ctx.tenantId))

    try {
      const [newUser] = await db
        .insert(users)
        .values({
          name: parsedInput.name,
          username: parsedInput.username,
          password: hashedPassword,
          role: parsedInput.role,
          color: parsedInput.color ?? null,
          tenantId: ctx.tenantId,
          isActive: true,
          sortOrder: (ultimo?.max ?? 0) + 1,
        })
        .returning({
          id: users.id,
          name: users.name,
          username: users.username,
          role: users.role,
          isActive: users.isActive,
        })

      return { user: newUser }
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code: string }).code === '23505'
      ) {
        throw new Error('Username già in uso')
      }
      throw error
    }
  })

export const updateUser = authActionClient
  .schema(updateUserSchema)
  .action(async ({ parsedInput, ctx }) => {
    if (ctx.role !== 'admin') {
      throw new Error('Non autorizzato')
    }

    const updateData: Record<string, unknown> = {
      name: parsedInput.name,
      username: parsedInput.username,
      role: parsedInput.role,
      color: parsedInput.color ?? null,
      updatedAt: new Date(),
    }

    if (parsedInput.password && parsedInput.password.length > 0) {
      updateData.password = await bcrypt.hash(parsedInput.password, 10)
    }

    try {
      const [updatedUser] = await db
        .update(users)
        .set(updateData)
        .where(
          and(eq(users.id, parsedInput.id), eq(users.tenantId, ctx.tenantId))
        )
        .returning({
          id: users.id,
          name: users.name,
          username: users.username,
          role: users.role,
          isActive: users.isActive,
        })

      if (!updatedUser) {
        throw new Error('Utente non trovato')
      }

      return { user: updatedUser }
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code: string }).code === '23505'
      ) {
        throw new Error('Username già in uso')
      }
      throw error
    }
  })

const userIdSchema = z.object({
  userId: z.string().uuid(),
})

/**
 * Sposta un collaboratore di un posto e rinumera l'elenco intero (vedi sotto
 * perche' non basta scambiare due numeri).
 *
 * Gli aggiornamenti vanno in fila e non in una transazione: neon-http non fa
 * transazioni interattive. Il caso peggiore e' una rinumerazione lasciata a
 * meta', che si rimette a posto con un altro clic.
 */
export const moveUser = authActionClient
  .schema(z.object({ userId: z.string().uuid(), direction: z.enum(['up', 'down']) }))
  .action(async ({ parsedInput, ctx }) => {
    if (ctx.role !== 'admin') {
      throw new Error('Non autorizzato')
    }

    // L'elenco intero, nell'ordine che si vede a video: il vicino e' quello
    // della riga sopra o sotto, non "il numero piu' vicino", che con numeri
    // uguali non vorrebbe dire niente.
    const elenco = await db
      .select({ id: users.id, sortOrder: users.sortOrder, name: users.name })
      .from(users)
      .where(eq(users.tenantId, ctx.tenantId))
      .orderBy(asc(users.sortOrder), asc(users.name))

    const i = elenco.findIndex((u) => u.id === parsedInput.userId)
    if (i === -1) throw new Error('Utente non trovato')

    const j = parsedInput.direction === 'up' ? i - 1 : i + 1
    if (j < 0 || j >= elenco.length) return { moved: false }

    // Si rinumera l'elenco intero, non si scambiano i due numeri. Scambiarli
    // basterebbe solo se i numeri fossero 1..n senza buchi ne' ripetizioni, e
    // non e' garantito: una disattivazione, un riempimento non passato o due
    // numeri uguali e il risultato sposterebbe anche persone che nessuno ha
    // toccato. Rinumerare e' qualche riga in piu' da scrivere - qui si parla
    // di una manciata di collaboratori - e rimette a posto anche quelli.
    const nuovo = [...elenco]
    const [spostato] = nuovo.splice(i, 1)
    nuovo.splice(j, 0, spostato)

    for (const [posizione, u] of nuovo.entries()) {
      if (u.sortOrder === posizione + 1) continue
      await db.update(users).set({ sortOrder: posizione + 1, updatedAt: new Date() })
        .where(and(eq(users.id, u.id), eq(users.tenantId, ctx.tenantId)))
    }

    return { moved: true }
  })

export const deactivateUser = authActionClient
  .schema(userIdSchema)
  .action(async ({ parsedInput, ctx }) => {
    if (ctx.role !== 'admin') {
      throw new Error('Non autorizzato')
    }

    if (parsedInput.userId === ctx.userId) {
      throw new Error('Non puoi disattivare il tuo stesso account')
    }

    const [deactivated] = await db
      .update(users)
      .set({ isActive: false, updatedAt: new Date() })
      .where(
        and(
          eq(users.id, parsedInput.userId),
          eq(users.tenantId, ctx.tenantId)
        )
      )
      .returning({
        id: users.id,
        name: users.name,
        isActive: users.isActive,
      })

    if (!deactivated) {
      throw new Error('Utente non trovato')
    }

    return { user: deactivated }
  })

export const reactivateUser = authActionClient
  .schema(userIdSchema)
  .action(async ({ parsedInput, ctx }) => {
    if (ctx.role !== 'admin') {
      throw new Error('Non autorizzato')
    }

    const [reactivated] = await db
      .update(users)
      .set({ isActive: true, updatedAt: new Date() })
      .where(
        and(
          eq(users.id, parsedInput.userId),
          eq(users.tenantId, ctx.tenantId)
        )
      )
      .returning({
        id: users.id,
        name: users.name,
        isActive: users.isActive,
      })

    if (!reactivated) {
      throw new Error('Utente non trovato')
    }

    return { user: reactivated }
  })
