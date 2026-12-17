import { database, migrate, check, invite } from './db'
import { diagnostic } from './db-errors'

const [, , cmd, role, hours] = process.argv
const source = cmd === 'migrate' && process.env.MIGRATION_DATABASE_URL ? 'MIGRATION_DATABASE_URL' : 'DATABASE_URL'
let stage = 'config'
const progress = (value: string) => {
  stage = value
}
try {
  const pool = database(process.env[source], progress)
  try {
    if (cmd === 'migrate') await migrate(pool, progress)
    else if (cmd === 'check') {
      progress('check')
      console.log(await check(pool))
    } else if (cmd === 'invite') {
      progress('invite')
      process.stdout.write((await invite(pool, role, Number(hours ?? 24))) + '\n')
    } else throw Error()
    progress('pool.close')
  } finally {
    await pool.end()
  }
} catch (error) {
  console.error(diagnostic(stage, error), 'source=' + source)
  process.exitCode = 1
}
