import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { DatabaseError, type Pool } from 'pg'
import { diagnostic } from '../server/db-errors'
import { database, migrate } from '../server/db'

const marker = 'private-test-value'
const uri = 'postgresql://test:' + marker + '@db.invalid:5432/postgres'

test('fixed error descriptions exclude messages, credentials, stack and unknown codes', () => {
  for (const [code, description] of [
    ['28P01', 'пароль'],
    ['42501', 'прав'],
    ['42601', 'SQL'],
    ['ENOTFOUND', 'DNS'],
    ['ETIMEDOUT', 'время'],
    ['ECONNREFUSED', 'соединение'],
    ['SELF_SIGNED_CERT_IN_CHAIN', 'сертификатов'],
    ['ERR_TLS_CERT_ALTNAME_INVALID', 'хоста'],
    ['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'сертификатов'],
  ]) {
    const error = Object.assign(new Error(uri), { code, detail: marker, query: marker, cause: new Error(marker) })
    const line = diagnostic('connect', error)
    assert.ok(line.includes('code=' + code) && line.includes(description))
    assert.ok(!line.includes(marker))
  }
  assert.match(diagnostic('connect', Object.assign(new Error(uri), { code: marker })), /code=UNKNOWN/)
  assert.match(diagnostic('connect', new Error('Connection terminated due to connection timeout')), /DB_TIMEOUT/)
  assert.match(
    diagnostic('connect', new AggregateError([Object.assign(new Error(uri), { code: 'ENETUNREACH' })])),
    /ENETUNREACH/,
  )
  const pg = new DatabaseError('Tenant or user not found ' + marker, 0, 'error')
  pg.code = 'XX000'
  assert.match(diagnostic('connect', pg), /XX000.*Pooler/)
  assert.ok(!diagnostic('connect', pg).includes(marker))
})

test('CLI reports configuration and CA errors without printing URI, credentials or paths', () => {
  for (const [input, ca, expected] of [
    ['', '', /config.uri code=DB_URI_MISSING/],
    [marker, '', /config.uri code=ERR_INVALID_URL/],
    [uri + '?sslmode=disable', '', /config.uri code=DB_URI_OPTIONS/],
    [uri + '?sslmode=require', '/missing/' + marker, /tls.ca code=ENOENT/],
    [uri, 'package.json', /tls.ca code=DB_CA_INVALID/],
  ] as const) {
    const res = spawnSync(process.execPath, ['--import', 'tsx', 'server/cli.ts', 'migrate'], {
      env: { PATH: process.env.PATH, DATABASE_URL: '', MIGRATION_DATABASE_URL: input, DATABASE_CA_FILE: ca },
      encoding: 'utf8',
    })
    assert.equal(res.status, 1)
    assert.equal(res.stdout, '')
    assert.match(res.stderr, expected)
    assert.ok(!res.stderr.includes(marker) && !res.stderr.includes('postgresql://'))
    assert.equal(res.stderr.trim().split('\n').length, 1)
  }
})

test('accepted URI hints cannot replace TLS verification or redirect the pool', async () => {
  for (const suffix of ['', '?sslmode=require', '?sslmode=verify-full']) {
    const pool = database(uri + suffix)
    assert.equal(typeof pool.options.ssl, 'object')
    assert.equal((pool.options.ssl as { rejectUnauthorized: boolean }).rejectUnauthorized, true)
    assert.equal((pool.options.ssl as { servername: string }).servername, 'db.invalid')
    assert.equal(pool.options.connectionString, uri)
    await pool.end()
  }
  for (const suffix of ['?sslmode=no-verify', '?host=localhost', '?sslmode=require&sslmode=disable'])
    assert.throws(() => database(uri + suffix))
})

test('failed rollback does not mask original SQLSTATE and migration number', async () => {
  let stage = ''
  let discarded = false
  const error = new DatabaseError(marker, 0, 'error')
  error.code = '23505'
  const pool = {
    connect: async () => ({
      query: async (sql: string) => {
        if (sql.includes('CREATE TABLE temper.users')) throw error
        if (sql === 'ROLLBACK') throw Error('connection lost')
        return { rowCount: 0 }
      },
      release: (destroy: boolean) => {
        discarded = destroy
      },
    }),
  } as unknown as Pool
  await assert.rejects(
    migrate(pool, (s) => {
      stage = s
    }),
    (e) => e === error,
  )
  assert.ok(discarded)
  assert.match(diagnostic(stage, error), /stage=migration.sql.001 code=23505/)
  assert.ok(!diagnostic(stage, error).includes(marker))
})
