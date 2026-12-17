import { Pool, type PoolClient } from 'pg'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'

export function database(uri = process.env.DATABASE_URL) {
  if (!uri) throw Error('DATABASE_URL')
  const url = new URL(uri)
  // pg merges URI options after config, including sslmode and host overrides.
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.search || !url.hostname) throw Error('URI')
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  const file = process.env.DATABASE_CA_FILE
  const pool = new Pool({
    connectionString: uri,
    max: 4,
    connectionTimeoutMillis: 10000,
    ssl: local
      ? false
      : { rejectUnauthorized: true, servername: url.hostname, ca: file ? readFileSync(file, 'utf8') : undefined },
  })
  pool.on('error', () => console.error('Соединение с PostgreSQL прервано'))
  return pool
}

export const digest = (value: string) => createHash('sha256').update(value).digest('hex')

export async function transaction<T>(pool: Pool, action: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await action(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

export async function migrate(pool: Pool) {
  const dir = new URL('./migrations/', import.meta.url)
  await transaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(72431058)')
    await client.query('CREATE SCHEMA IF NOT EXISTS temper')
    await client.query(
      'CREATE TABLE IF NOT EXISTS temper.migrations (version text PRIMARY KEY, applied_at timestamptz DEFAULT now())',
    )
    for (const file of readdirSync(dir)
      .filter((name) => name.endsWith('.sql'))
      .sort()) {
      if ((await client.query('SELECT 1 FROM temper.migrations WHERE version=$1', [file])).rowCount) continue
      await client.query(readFileSync(new URL(file, dir), 'utf8'))
      await client.query('INSERT INTO temper.migrations(version) VALUES ($1)', [file])
    }
  })
}

export async function check(pool: Pool) {
  const tables = ['users', 'sessions', 'attempts', 'attempt_errors', 'invites', 'migrations']
  for (const table of tables) await pool.query('SELECT 1 FROM temper.' + table + ' LIMIT 0')
  return (
    await pool.query(
      'SELECT (SELECT count(*)::int FROM temper.users) users, count(*)::int attempts FROM temper.attempts',
    )
  ).rows[0]
}

export async function invite(pool: Pool, role: string, hours: number) {
  if (!['student', 'mentor'].includes(role) || !Number.isInteger(hours) || hours < 1 || hours > 8760)
    throw Error('invite')
  const code = randomBytes(18).toString('base64url')
  await pool.query("INSERT INTO temper.invites(digest,role,expires_at) VALUES ($1,$2,now()+$3 * interval '1 hour')", [
    digest(code),
    role,
    hours,
  ])
  return code
}
