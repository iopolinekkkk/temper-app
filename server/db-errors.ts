import { DatabaseError } from 'pg'

// Only fixed descriptions and recognized codes may reach the deployment log.
// Never serialize pg errors: even message, detail, stack and cause can contain credentials.
const descriptions: Record<string, string> = {
  DB_URI_MISSING: 'Не задан URI PostgreSQL.',
  ERR_INVALID_URL:
    'Проверьте схему URI (postgres или postgresql), имя пользователя, хост, порт, базу и URL-кодирование пароля.',
  DB_URI_OPTIONS:
    'Недопустимые параметры URI. Удалите строку запроса или оставьте только sslmode=require или verify-full.',
  DB_CA_INVALID: 'Файл DATABASE_CA_FILE не содержит корректного сертификата PEM.',
  ENOTFOUND: 'DNS не нашёл хост. Сверьте адрес Session pooler с панелью Supabase.',
  EAI_AGAIN: 'Временная ошибка DNS. Повторите подключение.',
  ECONNREFUSED: 'Сервер отклонил соединение. Проверьте адрес и порт Session pooler (5432).',
  '28P01': 'PostgreSQL отклонил пароль. Проверьте учётные данные и URL-кодирование пароля.',
  '08P01': 'Ошибка протокола PostgreSQL. Проверьте endpoint и режим pooler.',
  '28000': 'Авторизация отклонена. Проверьте пользователя pooler с суффиксом проекта и правила доступа.',
  '42501': 'Недостаточно прав. Проверьте CREATE на базе, права на схему temper и владельца объектов.',
  '3D000': 'Указанная база не существует. Проверьте имя базы в URI.',
  '53300': 'Исчерпан лимит подключений PostgreSQL.',
  '57P03': 'PostgreSQL временно не принимает подключения.',
  '57014': 'Запрос отменён. Проверьте таймаут SQL и блокировки.',
  '55P03': 'Не удалось получить блокировку. Проверьте другие миграции и lock_timeout.',
  '42601': 'Синтаксическая ошибка SQL.',
  '42P01': 'Таблица не найдена. Проверьте порядок применения миграций.',
  '42P07': 'Таблица уже существует. Проверьте соответствие схемы журналу миграций.',
  ERR_TLS_CERT_ALTNAME_INVALID: 'Имя хоста не совпадает с сертификатом TLS. Проверьте адрес pooler.',
  CERT_HAS_EXPIRED: 'Истёк срок действия сертификата TLS.',
  CERT_NOT_YET_VALID: 'Сертификат TLS ещё не действует.',
  TLS_UNSUPPORTED: 'Сервер не поддерживает TLS. Проверьте адрес и порт.',
  POOLER_USER: 'Pooler не распознал проект или пользователя. Сверьте регион и имя пользователя из Connect.',
  DB_TIMEOUT: 'Истекло время подключения к PostgreSQL. Проверьте доступность хоста и порта.',
  DB_NETWORK: 'Соединение с PostgreSQL прервано или сеть недоступна.',
}

for (const code of [
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_GET_ISSUER_CERT',
  'CERT_UNTRUSTED',
]) {
  descriptions[code] = 'Не удалось проверить цепочку сертификатов TLS. Проверьте CA для pooler и DATABASE_CA_FILE.'
}
for (const code of ['ECONNRESET', 'EHOSTUNREACH', 'EPIPE', 'ENETUNREACH', 'ECONNABORTED', '08001', '08003', '08006'])
  descriptions[code] = descriptions.DB_NETWORK
for (const code of ['ETIMEDOUT', 'ERR_TLS_HANDSHAKE_TIMEOUT']) descriptions[code] = descriptions.DB_TIMEOUT

export function diagnostic(stage: string, error: unknown) {
  const err = error instanceof AggregateError ? (error.errors[0] ?? error) : error
  const raw = err && typeof err.code === 'string' ? err.code : ''
  const message = err instanceof Error ? err.message : ''
  const sql = err instanceof DatabaseError && /^[0-9A-Z]{5}$/.test(raw)
  let code = Object.hasOwn(descriptions, raw) || sql ? raw : 'UNKNOWN'
  let reason: string | undefined = descriptions[code]
  if (/tenant or user not found/i.test(message)) {
    if (!sql) code = 'POOLER_USER'
    reason = descriptions.POOLER_USER
  } else if (stage === 'tls.ca' || stage === 'migration.read') {
    if (['ENOENT', 'EACCES', 'EISDIR', 'EPERM'].includes(raw)) code = raw
    reason =
      stage === 'tls.ca'
        ? (reason ?? 'Не удалось прочитать DATABASE_CA_FILE. Проверьте путь и права.')
        : 'Не удалось прочитать SQL-файлы миграций. Проверьте сборку и права.'
  } else if (code === 'UNKNOWN') {
    if (/connection timeout|timeout exceeded when trying to connect/i.test(message)) code = 'DB_TIMEOUT'
    else if (/does not support ssl/i.test(message)) code = 'TLS_UNSUPPORTED'
    else if (/connection terminated/i.test(message)) code = 'DB_NETWORK'
    else if (/password authentication failed/i.test(message)) code = '28P01'
    else if (/SASL:|SCRAM|authentication failed/i.test(message)) code = '28000'
    reason = descriptions[code]
  }
  if (!reason && sql && raw.startsWith('28')) reason = descriptions['28000']
  if (!reason && sql && raw.startsWith('08')) reason = descriptions.DB_NETWORK
  const fallback =
    stage.startsWith('migration.') || sql
      ? 'Ошибка PostgreSQL при выполнении SQL. Проверьте указанный этап и SQLSTATE.'
      : 'Ошибка PostgreSQL. Проверьте настройки указанного этапа.'
  return '[db] stage=' + stage + ' code=' + code + ' — ' + (reason || fallback)
}
