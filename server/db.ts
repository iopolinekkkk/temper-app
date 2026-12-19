import { Pool, type PoolClient } from 'pg'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash, randomBytes, X509Certificate } from 'node:crypto'
import { diagnostic } from './db-errors'

type Progress = (stage: string) => void
function invalid(code: string): never {
  throw Object.assign(new Error('Invalid database configuration'), { code })
}

export function database(uri = process.env.DATABASE_URL, progress: Progress = () => {}) {
  progress('config.uri')
  if (!uri) invalid('DB_URI_MISSING')
  const url = new URL(uri)
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !/^\/[^/]+$/.test(url.pathname) ||
    /[\s#]/.test(uri) ||
    url.hostname.includes('%')
  )
    invalid('ERR_INVALID_URL')
  try {
    decodeURIComponent(url.username)
    decodeURIComponent(url.password)
    decodeURIComponent(url.pathname)
  } catch {
    invalid('ERR_INVALID_URL')
  }
  // pg merges URI options after config. Strip accepted TLS hints so they cannot replace our verified TLS settings.
  if (
    url.search &&
    (url.searchParams.size !== 1 || !['require', 'verify-full'].includes(url.searchParams.get('sslmode') ?? ''))
  )
    invalid('DB_URI_OPTIONS')
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && !url.search
  url.search = ''
  const file = process.env.DATABASE_CA_FILE
  let ca: string | undefined
  if (file && !local) {
    progress('tls.ca')
    ca = readFileSync(file, 'utf8')
    try {
      new X509Certificate(ca)
    } catch {
      invalid('DB_CA_INVALID')
    }
  }
  progress('connect')
  const pool = new Pool({
    connectionString: url.href,
    max: 4,
    connectionTimeoutMillis: 10000,
    ssl: local ? false : { rejectUnauthorized: true, servername: url.hostname, ca },
  })
  pool.on('error', (error) => console.error(diagnostic('pool.idle', error)))
  return pool
}

export const digest = (value: string) => createHash('sha256').update(value).digest('hex')

export async function transaction<T>(
  pool: Pool,
  action: (client: PoolClient) => Promise<T>,
  progress: Progress = () => {},
) {
  progress('connect')
  const client = await pool.connect()
  let discard = false
  try {
    progress('transaction.begin')
    await client.query('BEGIN')
    const result = await action(client)
    progress('transaction.commit')
    await client.query('COMMIT')
    return result
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      discard = true
    }
    throw error
  } finally {
    client.release(discard)
  }
}

export async function migrate(pool: Pool, progress: Progress = () => {}) {
  const dir = new URL('./migrations/', import.meta.url)
  await transaction(
    pool,
    async (client) => {
      progress('migration.lock')
      await client.query('SELECT pg_advisory_xact_lock(72431058)')
      progress('migration.schema')
      await client.query('CREATE SCHEMA IF NOT EXISTS temper')
      progress('migration.history')
      await client.query(
        'CREATE TABLE IF NOT EXISTS temper.migrations (version text PRIMARY KEY, applied_at timestamptz DEFAULT now())',
      )
      progress('migration.read')
      for (const file of readdirSync(dir)
        .filter((name) => name.endsWith('.sql'))
        .sort()) {
        const version = /^([0-9]{1,8})[_-]/.exec(file)?.[1] ?? 'unknown'
        progress('migration.lookup.' + version)
        if ((await client.query('SELECT 1 FROM temper.migrations WHERE version=$1', [file])).rowCount) continue
        progress('migration.read')
        const sql = readFileSync(new URL(file, dir), 'utf8')
        progress('migration.sql.' + version)
        await client.query(sql)
        progress('migration.record.' + version)
        await client.query('INSERT INTO temper.migrations(version) VALUES ($1)', [file])
      }
    },
    progress,
  )
}

export async function check(pool: Pool) {
  const tables = ['users', 'sessions', 'attempts', 'attempt_errors', 'invites', 'migrations', 'cafes']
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
