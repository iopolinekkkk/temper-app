import { buildApp } from './app'
import { database } from './db'

try {
  const production = process.env.NODE_ENV === 'production'
  const pool = database()
  const app = await buildApp(
    pool,
    process.env.APP_ORIGIN || (production ? '' : 'http://localhost:5173'),
    process.env.CLOSED_TEST === 'true',
    production,
  )
  app.addHook('onClose', async () => pool.end())
  await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT || 3000) })
  console.log('ТЕМПЕР запущен')
} catch {
  console.error('Ошибка запуска. Проверьте конфигурацию сервера.')
  process.exitCode = 1
}
