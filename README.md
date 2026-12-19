# ТЕМПЕР

Telegram Mini App для тренировки бариста. React и Fastify используют одни техкарты и правила проверки. В рабочем режиме один процесс Node.js отдаёт `dist/` и `/api`. История хранится в PostgreSQL. Supabase Auth, Data API, SDK, ключи Supabase и токен бота не нужны.

## Локальный запуск

Нужны Node.js 22.13+ и Docker Compose v2. В чистой рабочей копии без переменных от рабочей БД выполните

```sh
npm ci --include=dev
cp .env.example .env
npm run db:up
npm run db:migrate
npm run db:check
CLOSED_TEST=true npm run dev:api
```

Во втором терминале выполните `npm run dev` и откройте `http://localhost:5173`. Vite проксирует /api на 127.0.0.1:3000. При смене адреса укажите точный APP_ORIGIN. Для отключения общих кодов перезапустите API через `CLOSED_TEST=false npm run dev:api`. Команды с переменными рассчитаны на sh. В Windows задайте значения в .env. Не перезаписывайте существующий .env. Для остановки БД используйте `docker compose down`, именованный том сохраняется.

- `npm run build` проверяет типы и собирает клиент без подключения к БД. `npm run preview` показывает только статику.
- `npm test` выполняет проверки рецептов и API после `npm run db:up`. Тесты обращаются только к локальному PostgreSQL Compose на 127.0.0.1, создают базу со случайным именем и удаляют только её. Для отдельного локального кластера с тем же тестовым пользователем можно задать TEST_PG_PORT. Не направляйте этот порт через туннель к рабочей БД. Тесты игнорируют DATABASE_URL и MIGRATION_DATABASE_URL.
- `npm start` сначала выполняет `npm run db:migrate`, затем запускает Fastify на 0.0.0.0 и PORT (локально 3000). При NODE_ENV=production нужен внешний HTTPS и точный APP_ORIGIN. Для локальной проверки этого режима настройте TLS на обратном прокси и передавайте запросы на порт Fastify с заменой X-Forwarded-For адресом клиента.

## Supabase

1. Используйте существующий проект. Для новой установки выберите New project, регион и уникальный пароль БД, сохраните его в менеджере паролей. Data API можно отключить. Не добавляйте схему temper в exposed schemas.
2. Откройте **Connect → Session pooler → URI**. Нужен Session pooler с IPv4, хостом `aws-0-eu-central-1.pooler.supabase.com`, портом `5432` и базой `postgres` для текущего проекта. Скопируйте полную строку с именем пользователя из панели. Замените [YOUR-PASSWORD] или [YOUR-DATABASE-PASSWORD] на URL-кодированный пароль. Кодируйте только пароль, например @ как %40. Не отправляйте URI в чат и не сохраняйте в Git.
3. Укажите URI в серверном DATABASE_URL. Используйте URI без параметров после знака вопроса. Драйвер настроен на TLS с проверкой цепочки и имени хоста для всех удалённых подключений. При частном центре сертификации скачайте корневой сертификат проекта в настройках базы, добавьте его в Render как Secret File `supabase.crt` и задайте DATABASE_CA_FILE=/etc/secrets/supabase.crt. Используйте CA, соответствующий сертификату pooler. Не отключайте проверку TLS. Пул ограничен четырьмя соединениями.
4. Миграции выполняются автоматически при каждом старте. Вручную их можно применить командой `npm run db:migrate` из доверенной локальной копии с серверным окружением. MIGRATION_DATABASE_URL имеет приоритет только при миграциях. Обе строки должны вести в одну базу. Новые версии добавляйте в server/migrations отдельными файлами с возрастающим номером. Транзакция и блокировка защищают от одновременного запуска. Нет очистки или начального заполнения.
5. До регистрации выполните `npm run db:check` из доверенной копии с тем же DATABASE_URL. Команда проверяет соединение и таблицы. Для новой установки ожидается `{ users: 0, attempts: 0 }`. На Render Free отдельная консоль не требуется. Альтернатива в Supabase SQL Editor после запуска

```sql
SELECT (SELECT count(*) FROM temper.users) AS users,
       (SELECT count(*) FROM temper.users WHERE mentor_id IS NOT NULL) AS links,
       (SELECT count(*) FROM temper.attempts) AS attempts;
```

Все три числа для новой схемы равны нулю. Уже существующие данные сохраняются. После создания аккаунтов откройте **Table Editor → схема temper → users**. Не передавайте содержимое таблиц третьим лицам.

### Разделение прав

Для минимальных прав сначала выполните миграции от владельца схемы, затем создайте отдельную роль в Supabase с защищённым паролем (например, через psql с командой `\password temper_runtime` после CREATE ROLE). От владельца выполните

```sql
CREATE ROLE temper_runtime LOGIN;
GRANT CONNECT ON DATABASE postgres TO temper_runtime;
GRANT USAGE ON SCHEMA temper TO temper_runtime;
GRANT SELECT ON ALL TABLES IN SCHEMA temper TO temper_runtime;
GRANT INSERT (login, password_hash, role, name, surname, mentor_id, cafe_id), UPDATE (name, surname, mentor_id, login, password_hash, role, cafe_id), DELETE
  ON temper.users TO temper_runtime;
GRANT SELECT, INSERT (name, address), UPDATE (name, address) ON temper.cafes TO temper_runtime;
GRANT INSERT, DELETE ON temper.sessions TO temper_runtime;
GRANT INSERT, DELETE ON temper.attempts, temper.attempt_errors TO temper_runtime;
GRANT UPDATE (redeemed_at) ON temper.invites TO temper_runtime;
```

В DATABASE_URL укажите URI Session pooler для этой роли с суффиксом проекта в имени пользователя и её паролем. В MIGRATION_DATABASE_URL оставьте URI владельца. Проверяйте права при добавлении таблиц. Для выпуска приглашений используйте отдельное защищённое окружение с DATABASE_URL владельца или оператора с INSERT на temper.invites.

При обновлении с версии 2 повторите GRANT для users, attempts и attempt_errors, если используете отдельную роль. После всех миграций владелец назначает администратора в SQL Editor через [server/promote-admin.sql](server/promote-admin.sql). Замените ВАШ_ЛОГИН на логин проверенного аккаунта под вашим контролем. Его связи с наставником и учениками снимаются, история сохраняется, все его сессии завершаются. Для проверки v3.1 используйте отдельную базу. При обновлении с 3.0 после миграции 003 повторите GRANT для users и cafes, если используете отдельную роль. Перед первым распределением переносите наставника и его стажёров одной группой для сохранения связей. Старые попытки остаются без кофейни.

## Render Free

Создайте **New → Web Service** из iopolinekkkk/temper-app, ветка **development-v3.1**, корень репозитория, Runtime **Node**, тариф **Free**. Выберите имя и скопируйте фактический адрес сервиса. Если URL стал известен только после создания, сохраните его в APP_ORIGIN и перезапустите сервис.

| Параметр | Значение |
| --- | --- |
| Build Command | `npm ci --include=dev && npm run build` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |
| NODE_VERSION | `22` (последняя 22.x, минимум 22.13) |
| NODE_ENV | `production` |
| APP_ORIGIN | `https://<имя-сервиса>.onrender.com` без пути и завершающего слеша |
| DATABASE_URL | Полный URI из Supabase Session pooler |
| CLOSED_TEST | `false` по умолчанию |
| MIGRATION_DATABASE_URL | Необязательно, отдельный URI для миграций |
| DATABASE_CA_FILE | Необязательно, путь к файлу CA |
| PORT | Назначает Render |

Не добавляйте секреты в VITE_*, public, Pages или команды сборки. Отдельный Pre-Deploy Command не нужен. Если миграции не прошли, сервер не стартует. Render завершает TLS и проксирует запросы на PORT. После простоя Free первый запрос может занять около минуты. Повторный деплой не стирает Supabase.

## Регистрация и проверка Telegram

- Для закрытого теста задайте на Render `CLOSED_TEST=true` и перезапустите сервис. Строка `111` создаёт ученика, `000` создаёт наставника. Любой, кто знает эти коды, сможет зарегистрироваться. Выключите их через `CLOSED_TEST=false` и перезапуск. Существующие аккаунты сохранятся.
- В обычном режиме запускайте в приватном терминале `npm run --silent invite -- student 24` или `npm run --silent invite -- mentor 48`. Последний параметр задаёт срок в часах. Команда однократно выводит код для передачи получателю. Не запускайте её в логах сборки. Введите приглашение в поле «Код». Оно погашается только после успешной регистрации.
- Откройте новый HTTPS-адрес. Проверьте /api/health (ожидается `{"ok":true}`), пустую схему, регистрацию, заполнение имени, сдачу напитка, профиль и выход. Для входа используйте тот же домен, что указан в APP_ORIGIN. Сессия живёт до 8 часов. Каждый новый запуск показывает вход. Клиент хранит CSRF-токен только в памяти. Роль не зависит от Telegram ID.
- Сначала проверьте URL через отдельного тестового бота в Telegram на телефоне. Проверьте cookie, свайпы, клавиатуру, нижние отступы, повторный вход под другим логином, видео и статистику после перезапуска. При необходимости используйте актуальную версию Telegram с поддержкой cookie в WebView.
- Только после проверки вручную смените ссылку у рабочего бота через **@BotFather → /setmenubutton**. Если используется Main Mini App, обновите и его URL через /mybots. Сохраните прежний URL для отката. Pages остаётся на main, workflow автоматически запускается при push в main. Не запускайте его вручную для development-v3 и не публикуйте новый dist отдельно от API.
