'use server'

import { authActionClient } from '@/lib/actions/client'
import {
  createClientSchema,
  updateClientSchema,
  addClientNoteSchema,
} from '@/lib/validations/clients'
import { db } from '@/lib/db'
import { clients, clientNotes, dogs, dogNotes } from '@/lib/db/schema'
import { eq, and, isNull } from 'drizzle-orm'
import { z } from 'zod'

export const createClient = authActionClient
  .schema(createClientSchema)
  .action(async ({ parsedInput, ctx }) => {
    const [newClient] = await db
      .insert(clients)
      .values({
        nominativo: parsedInput.nominativo,
        phone: parsedInput.phone,
        owner2: parsedInput.owner2 || null,
        phone2: parsedInput.phone2 || null,
        owner3: parsedInput.owner3 || null,
        phone3: parsedInput.phone3 || null,
        email: parsedInput.email || null,
        consentGivenAt: new Date(),
        consentVersion: '1.0',
        tenantId: ctx.tenantId,
      })
      .returning({
        id: clients.id,
        nominativo: clients.nominativo,
      })

    // Nota iniziale: riusa client_notes invece di duplicare un campo sul cliente.
    if (parsedInput.notes?.trim()) {
      await db.insert(clientNotes).values({
        clientId: newClient.id,
        content: parsedInput.notes.trim(),
        authorId: ctx.userId,
        tenantId: ctx.tenantId,
      })
    }

    // Primo cane, se e' stato compilato: cosi' chi inserisce un cliente nuovo
    // non deve rifare il giro da "Cani" per aggiungergli l'unico cane che ha.
    // Nome vuoto = nessun cane: la sezione a video puo' essere stata aperta e
    // poi lasciata in bianco, e quello non e' un cane da salvare.
    const dogInput = parsedInput.dog?.name.trim() ? parsedInput.dog : null

    let newDog: { id: string; name: string } | null = null
    if (dogInput) {
      const [dog] = await db
        .insert(dogs)
        .values({
          name: dogInput.name.trim(),
          breedId: dogInput.breedId || null,
          sterilized: false,
          clientId: newClient.id,
          tenantId: ctx.tenantId,
        })
        .returning({ id: dogs.id, name: dogs.name })
      newDog = dog

      if (dogInput.notes?.trim()) {
        await db.insert(dogNotes).values({
          dogId: dog.id,
          content: dogInput.notes.trim(),
          authorId: ctx.userId,
          tenantId: ctx.tenantId,
        })
      }
    }

    return { client: newClient, dog: newDog }
  })

export const updateClient = authActionClient
  .schema(updateClientSchema)
  .action(async ({ parsedInput, ctx }) => {
    const [updatedClient] = await db
      .update(clients)
      .set({
        nominativo: parsedInput.nominativo,
        phone: parsedInput.phone,
        owner2: parsedInput.owner2 || null,
        phone2: parsedInput.phone2 || null,
        owner3: parsedInput.owner3 || null,
        phone3: parsedInput.phone3 || null,
        email: parsedInput.email || null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(clients.id, parsedInput.id),
          eq(clients.tenantId, ctx.tenantId),
          isNull(clients.deletedAt)
        )
      )
      .returning({
        id: clients.id,
        nominativo: clients.nominativo,
      })

    if (!updatedClient) {
      throw new Error('Cliente non trovato')
    }

    return { client: updatedClient }
  })

export const deleteClient = authActionClient
  .schema(z.object({ id: z.string().uuid() }))
  .action(async ({ parsedInput, ctx }) => {
    const now = new Date()

    const [deleted] = await db
      .update(clients)
      .set({ deletedAt: now })
      .where(
        and(
          eq(clients.id, parsedInput.id),
          eq(clients.tenantId, ctx.tenantId),
          isNull(clients.deletedAt)
        )
      )
      .returning({ id: clients.id })

    if (!deleted) {
      throw new Error('Cliente non trovato')
    }

    await db
      .update(dogs)
      .set({ deletedAt: now })
      .where(
        and(
          eq(dogs.clientId, parsedInput.id),
          eq(dogs.tenantId, ctx.tenantId),
          isNull(dogs.deletedAt)
        )
      )

    return { id: deleted.id }
  })

export const addClientNote = authActionClient
  .schema(addClientNoteSchema)
  .action(async ({ parsedInput, ctx }) => {
    const [client] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(
        and(
          eq(clients.id, parsedInput.clientId),
          eq(clients.tenantId, ctx.tenantId),
          isNull(clients.deletedAt)
        )
      )
      .limit(1)

    if (!client) {
      throw new Error('Cliente non trovato')
    }

    const [newNote] = await db
      .insert(clientNotes)
      .values({
        clientId: parsedInput.clientId,
        content: parsedInput.content,
        authorId: ctx.userId,
        tenantId: ctx.tenantId,
      })
      .returning({
        id: clientNotes.id,
        content: clientNotes.content,
        createdAt: clientNotes.createdAt,
      })

    return { note: newNote }
  })
