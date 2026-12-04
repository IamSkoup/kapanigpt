> Обновление 04.12.2026: приложение опубликовано по разрешению владельца: https://kapanigpt.kapani.workers.dev. Старые данные не переносились. Подключены Hyperdrive с отключённым кэшем и TLS verify-full, отдельная схема fedya_cloudflare в существующем Supabase Free. На опубликованном Worker проверены Firebase signup/password login, PostgreSQL usage/preferences/promo, настоящий текстовый и vision-ответ Kilo, Firestore запись/чтение. Тестовый аккаунт и записи удалены. ЮKassa/Brave secrets отсутствуют, автодеплой GitHub ещё не включён. Разделы ниже отражают первоначальный план переноса и исторические локальные проверки.

# Перенос FedyaGPT на Cloudflare Workers

Статус: ветка migration/cloudflare-workers; публикация и перенос данных НЕ выполнены.
Исходный commit: 5d261b4de2fb85d5c7dc15a50fe0942a0502530f.

## Архитектура и выбор базы

Сохранены App Router, React UI, Firebase project kapanigpt и Firestore, Drizzle PostgreSQL schema и все прикладные запросы. Сборка — Vinext/Vite + Cloudflare Vite Plugin; worker/index.ts передаёт запросы vinext/server/fetch-handler. Статического экспорта нет. Шаблон Sites с фиктивными DB/BUCKET не участвует в новой сборке; .openai/hosting.json сохранён как историческая конфигурация.

Выбран внешний PostgreSQL + Hyperdrive. Hyperdrive не хранит данные и не заменяет сервер PostgreSQL. У внешнего провайдера должен быть отдельно подтверждён бесплатный тариф, достаточный объём и срок хранения. Никакие платные ресурсы автоматически не создаются. Можно рассмотреть Neon Free, но проверять действующие условия и размер исходной БД перед созданием.

Совместимость операций проверена по исходникам:
- lib/usage.ts: pg transaction + SELECT FOR UPDATE, фиксированный порядок блокировок обоих периодов; UPDATE rowCount; GREATEST; атомарное списание кошелька. Всё остаётся PostgreSQL.
- lib/yookassa.ts: транзакция, FOR UPDATE, повторное подтверждение статуса платежа, upsert подписки; всё сохранено.
- app/api/promo/claim: INSERT SELECT, GREATEST/COALESCE и ON CONFLICT RETURNING; всё сохранено.
- lib/preferences.ts, billing: upsert/select/update, bigint milliseconds, boolean и частичный уникальный индекс; драйвер pg сохранён.
- D1: SQLite не принимает FOR UPDATE и GREATEST в этой форме; callback-транзакции node-postgres и rowCount/rows нельзя заменить D1 batch без изменения алгоритма. Поэтому D1 не выбран; примеры и прежние SQLite drizzle/*.sql сохранены, запускать их против PostgreSQL нельзя.

Пул pg создаётся лениво для каждого Worker-запроса, а не глобально. Поток ответа обёрнут так, чтобы закрыть пул после завершения/отмены: чат списывает лимит в конце генерации. max=4 оставляет запас в лимите исходящих соединений. В Hyperdrive ОБЯЗАТЕЛЬНО отключить query caching: иначе чтение тарифов/лимитов может устаревать. При наличии binding он приоритетнее DATABASE_URL.

## Бесплатные лимиты (официальные документы проверены 04.12.2026)

- Workers Free: 100 000 запросов/день, 10 мс CPU/HTTP-запрос, 128 MB памяти, 50 subrequests, 6 одновременных исходящих соединений. Ожидание сети не расходует CPU. HTTP wall time не имеет фиксированного ограничения, пока клиент подключён; waitUntil после ответа — до 30 секунд. SSR, JSON/base64 и длинный контекст могут превысить CPU: бесплатная работа не гарантирована до наблюдения реальных CPU metrics.
  https://developers.cloudflare.com/workers/platform/limits/
- Hyperdrive Free: 100 000 SQL statements/день, включая чтения/записи; внешний PostgreSQL оплачивается/лимитируется отдельно.
  https://developers.cloudflare.com/hyperdrive/platform/pricing/
- D1 Free (не используется): 5 млн прочитанных и 100 000 записанных строк/день, 5 GB суммарно, 500 MB/базу, 10 баз. Это не безлимит.
  https://developers.cloudflare.com/d1/platform/pricing/
  https://developers.cloudflare.com/d1/platform/limits/
- pg >=8.16.3 и nodejs_compat официально поддерживаются Hyperdrive; здесь pg ^8.23.1.
  https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/node-postgres/
- Vinext beta требует проверки совместимости приложения; production bundle и локальные тесты не доказывают CPU Free или работу внешних аккаунтов.
  https://github.com/cloudflare/vinext

## Локальная сборка и проверка

Node 22.13+ (CI использует 22), npm ci, npm test, npm run typecheck, npm run build, npm run deploy:check, npm run test:worker.
Последняя команда сама запускает production Vite preview с workerd, проверяет SSR, JS-ресурс и API без авторизации, завершает процесс. Это НЕ проверка пользовательских интеграций. SMOKE_PROVIDER=true дополнительно разрешает реальный вызов /api/provider-health; по умолчанию он отключён.
Для разработки: скопировать .dev.vars.example в .dev.vars, указать локальную/тестовую DATABASE_URL, npm run dev. Не добавлять этот файл в Git.

## Подготовка аккаунтов и секретов (до публикации)

1. Создать/выбрать Workers Free аккаунт Cloudflare и workers.dev subdomain; не подключать платный план автоматически. Узнать реальный origin, например https://kapanigpt.<ваш-subdomain>.workers.dev. В этой ветке неизвестный адрес намеренно не выдуман.
2. Выбрать независимый PostgreSQL; восстановить копию данных по следующему разделу. Для тестирования использовать отдельную БД и тестовые платежи, чтобы не менять лимиты/подписки реальных пользователей.
3. После wrangler login создать Hyperdrive командой: npx wrangler hyperdrive create kapanigpt-db --connection-string "$TARGET_DATABASE_URL" --caching-disabled. Выполнять из доверенного терминала; не сохранять URL/пароль в истории или логах. Добавить выданный ID в hyperdrive массив wrangler.jsonc (пример уже в комментарии), binding HYPERDRIVE. Проверить caching.disabled=true через dashboard/Hyperdrive info. Для локального binding настроить CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE на тестовую БД.
4. В wrangler.jsonc vars задать FEDYA_SITE_URL равным реальному HTTPS origin без завершающего слэша. YOOKASSA_MODE=test для тестового Worker, live для production; не переносить тестовые подписки в production. Секреты вводить интерактивно через npx wrangler secret put ИМЯ --name kapanigpt (после согласованного создания Worker), либо в Cloudflare Dashboard Variables and Secrets:
   - BRAVE_SEARCH_API_KEY — серверный ключ Brave;
   - KILO_API_KEY — опционально, если gateway требует Bearer; исходная версия обращалась без ключа;
   - YOOKASSA_SHOP_ID и YOOKASSA_SECRET_KEY — соответствующая пара тестового/боевого магазина;
   - DATABASE_URL — только для прямого pg вместо Hyperdrive; production с Hyperdrive не требует этого секрета.
   Firebase Web SDK config остаётся публичной. Firebase private key приложению не нужен: сервер проверяет RS256 токен через Google JWK, aud/iss/sub/exp/iat, запрещает anonymous. JWK и импортированные CryptoKey кэшируются; пользовательские claims/данные не кэшируются.
5. В Firebase Authentication → Settings → Authorized domains добавить точный workers.dev hostname и будущий custom domain. Проект Firebase не менять, пользователей не пересоздавать. Проверить действующие Firestore security rules и доступ только к истории своего UID. Правила отсутствуют в этом репозитории; их фактическая безопасность здесь не проверена. Сессия браузера/localStorage Netlify не переносится между origin: пользователи войдут заново, облачные данные останутся за тем же UID. Локальную несинхронизированную историю нужно отдельно экспортировать до отключения старого сайта.

## Сохранение PostgreSQL

Без доступа к исходной БД нельзя выполнить или подтвердить перенос данных. Никогда не запускать drizzle push или SQLite drizzle/*.sql против production.

1. Получить исходную DATABASE_URL безопасно в кабинете старого хостинга. Снять pg_dump в custom format (-Fc --no-owner --no-acl) всего приложения, включая ai_site_settings, кошельки, checkouts и migration metadata. Хранить dump вне Git и публичных outputs, с ограниченным доступом. Зафиксировать версию PostgreSQL, extension list, таблицы, constraints, индексы и row counts. Проверить восстановление копии.
2. В пустую независимую БД восстановить pg_restore --no-owner --no-acl --exit-on-error. Не применять schema SQL поверх восстановленного dump. Сравнить схемы, counts и контрольные суммы выгрузок в детерминированном порядке, balances, активные/истёкшие subscriptions, promo UID, оба usage периода, preferences, pending/completed payments, уникальные индексы и site settings. Провести параллельные списания и повторную сверку одного тестового платежа: должны быть атомарными и однократными.
3. db/postgres/*.sql — точные копии двух PostgreSQL миграций из netlify/database/migrations. Они нужны только для НОВОЙ пустой тестовой БД. Старые drizzle/*.sql — SQLite, сохранены для истории. Ни старые таблицы, ни миграции не удалены.
4. Перед финальным переносом согласовать окно остановки записей: активные запросы/платежи должны завершиться, старый хост не должен продолжать менять БД после финального dump. Финальный dump/restore и сравнение провести снова; проверить Firestore отдельно, он не переносится через pg_dump.
5. Для отката после новых записей на Cloudflare нужна обратная синхронизация/финальная выгрузка под блокировкой записей. Простое переключение на устаревшую старую БД потеряет изменения. Старую БД и dump не удалять до приёмки.

## GitHub и публикация — только после подтверждения владельца

Workflow cloudflare-production.yml на PR/main запускает проверки. Публикация пропускается, пока GitHub repository variable ENABLE_CLOUDFLARE_DEPLOY не равна true. Environment cloudflare-production настроить с required reviewers (если доступно в тарифе GitHub). Добавить GitHub secrets CLOUDFLARE_API_TOKEN (Workers Scripts Edit + необходимые права аккаунта) и CLOUDFLARE_ACCOUNT_ID. Секреты приложения хранятся в Worker, в build не передаются.

После подтверждения: сначала отдельный тестовый Worker с отдельной БД и ЮKassa test credentials, пройти приёмку ниже. Затем согласовать финальный перенос, вернуть YOOKASSA_MODE=live и боевые credentials, проверить FEDYA_SITE_URL, включить ENABLE_CLOUDFLARE_DEPLOY=true; main будет автоматически публиковаться после проверок. npm run deploy тоже публикует — сейчас НЕ запускать.

netlify.toml и прежний workflow сохранены для отката; workflow переведён на ручной запуск и требует ENABLE_LEGACY_NETLIFY_DEPLOY=true. Исходная ветка main не менялась. docs/index.html пока содержит существующий redirect на Netlify: менять его на подтверждённый Cloudflare origin только при согласованном переключении; иначе это преждевременное изменение production. После приёмки удалить legacy workflow/config, отозвать NETLIFY_AUTH_TOKEN/NETLIFY_SITE_ID и выключить старый сайт/базу. В runtime/package lock зависимости @netlify/database больше нет.

## Приёмка внешних интеграций

Проверять на тестовой копии, записывать дату, hostname, ожидаемый и фактический результат. Не считать отсутствие ошибки сборки доказательством работы функции:
- Регистрация email/password, вход существующим UID, выход, обновление токена, отказ expired/forged/cross-project токенам.
- История Firestore: старые чаты после повторного входа, запись/чтение нового, запрет чужому UID; local-only чаты отдельно.
- Preferences: сохранить/прочитать about/instructions/tone/historyEnabled после перезагрузки; текстовые вложения, создание файлов и скачивание.
- serval/leopard/lion в chat/work и все уровни reasoning с доступными тарифами; Kilo реальный ответ и недоступность, лимит не списывается при ошибке.
- Изображение: клиентское сжатие и JPEG upload в /api/chat, реальный vision ответ, неверный/большой payload отклоняется.
- База знаний: персонажи Капаней с нового аккаунта, без зависимости от private prompt upload.
- Лимиты: free/paid, 5 часов/неделя, image/day, token fallback; конкурентные запросы возле границы, rowCount, отсутствие двойного списания/частично изменённых периодов.
- Promo: однократность в параллельных запросах, сохранение действующей подписки.
- ЮKassa TEST: pending → succeeded, canceled, повторный GET, неверные amount/currency/metadata/paymentId, test/live mismatch, возврат на новый origin; один и тот же order не продлевает подписку дважды. Live платежи в этой работе не выполнялись.
- Brave: запрос со свежими источниками, отказ ключа/таймаут и корректное отображение отсутствия источников.
- /api/provider-health: реальная проверка inference; endpoint включает сетевой запрос и имеет 10-минутный isolate cache.
- Cloudflare: SSR/статические ресурсы/все маршруты, отсутствие 1102 и exceededCpu, CPU p50/p99 на изображениях и длинной истории, память и SQL statements/day. Локальный workerd не воспроизводит квоты Free.

## Уже существующие ограничения исходного проекта

/api/kapani/login,status,purchase,tokens возвращали 410 до переноса: старый банк и покупка токенов отключены автором. Текущий баланс кошелька и его расход сохраняются. /api/image возвращал 503 (raster generation не подключена), /api/image/file/[id] — 404 (старое private storage недоступно). Это не новые удаления; восстановление потребует исходного провайдера/хранилища и отдельной проверки. Анализ присланных изображений работает через /api/chat по исходной логике. Произвольных промокодов нет — имеется одноразовая opening promo. Полное наличие всех перечисленных возможностей в исходнике не подтверждено.

## Аудит Netlify

runtime: db/index.ts очищен, npm dependency и lock очищены; сетевых обращений к Netlify API в приложении нет. Остальные упоминания относятся к сохранённым legacy netlify.toml, netlify/database/migrations, ручному legacy workflow, историческому redirect docs/index.html и тестам старых миграций. README переведён на Cloudflare, комментарии и prompt очищены. Повторная проверка: rg -n -i netlify --hidden -g '!.git/**' -g '!node_modules/**' -g '!dist/**'. Удалять архивы и redirect только после успешного внешнего переноса и подтверждения.

## Проверки в этой сессии

Node 24.21.0 / Windows: production Vite build успешно, tsc --noEmit успешно, 18 тестов успешно (в том числе RS256 с настоящей криптографической подписью и mock JWK endpoint; request scope/stream cleanup с mock pg, без настоящей БД). Wrangler dry-run успешно: 1544.54 KiB исходных модулей / 452.45 KiB gzip, 21 static asset. Локальный workerd запущен, SSR, загрузка JS и 15 API guard/legacy ответов проверены. GET provider-health не вызывался: это не проверка работы Kilo. Browser показывает формы входа и регистрации. Реальный вход/регистрация/Firestore/SQL/Kilo/Brave/vision/платёж не проверены из-за отсутствия тестовых аккаунтов, credentials и БД. Production CPU не измерялся. Compatibility date=2026-05-15 соответствует установленному workerd/Wrangler и включает populate process.env; текущая дата новее, но выставление её ломает закреплённый runtime. CI Node 22 подготовлен, удалённый CI ещё не запускался.

Текущий Netlify origin при осмотре показал Site not available, поэтому работоспособность старого production не использовалась как эталон. tests/web-search.cjs ранее требовал устаревший вызов searchWeb(question, signal); обновлён под уже существующий в исходнике AbortSignal.any с 5-секундным таймаутом.
