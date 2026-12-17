import { database, migrate, check, invite } from './db'
const [, , cmd, role, hours] = process.argv
try {
  const pool = database(
    cmd === 'migrate' ? process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL : process.env.DATABASE_URL,
  )
  try {
    if (cmd === 'migrate') await migrate(pool)
    else if (cmd === 'check') console.log(await check(pool))
    else if (cmd === 'invite') process.stdout.write((await invite(pool, role, Number(hours ?? 24))) + '\n')
    else throw Error()
  } finally {
    await pool.end()
  }
} catch {
  console.error('Ошибка команды БД. Проверьте параметры, соединение, сертификат и права.')
  process.exitCode = 1
}
