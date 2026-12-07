/**
 * Esegue un file .sql di drizzle/ sul database indicato dall'env caricato.
 * Uso: dotenv -e .env.dev -- npx tsx src/lib/db/apply-sql.ts drizzle/0010_....sql
 *
 * Le migration di questo progetto si scrivono a mano e si applicano cosi' o con
 * `drizzle-kit push`; push pero' crea solo le colonne, non esegue i riempimenti.
 */
import { neon } from '@neondatabase/serverless'
import { readFileSync } from 'node:fs'

const file = process.argv[2]
if (!file) {
  console.error('Manca il file .sql')
  process.exit(1)
}
const url = process.env.DATABASE_URL
if (!url) {
  console.error('Manca DATABASE_URL')
  process.exit(1)
}

const host = url.replace(/^.*@/, '').replace(/\/.*$/, '')
const sql = neon(url)

const statements = readFileSync(file, 'utf8')
  .split('--> statement-breakpoint')
  .map((s) => s.trim())
  .filter((s) => s && !s.split('\n').every((l) => l.trim().startsWith('--') || !l.trim()))

async function main() {
  console.log(`${file} -> ${host}: ${statements.length} istruzioni`)
  for (const [i, statement] of statements.entries()) {
    await sql.query(statement)
    console.log(`  ${i + 1}/${statements.length} ok`)
  }
  console.log('fatto')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
