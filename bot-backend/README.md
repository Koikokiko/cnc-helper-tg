# CNC Helper Telegram bot backend

Webhook backend для Telegram-бота. Mini App и Google Drive/cloud repo не изменяются.

## Архитектура
- Cloudflare Worker принимает Telegram webhook.
- KV хранит состояние каждого чата до 30 дней.
- BOT_TOKEN и WEBHOOK_SECRET задаются как Worker secrets; в Git их помещать нельзя.
- Код backend находится в папке `bot-backend/` репозитория `cnc-helper-tg`.

## Что реализовано в коде
- Режимы: одиночное обнуление, многоцелевое обнуление, выравнивание стола.
- Выбор станка, щупа, системы координат и операций.
- Inline-кнопки для направлений, возврата и перезапуска.
- Сохранение состояния диалога в KV.
- В многоцелевом режиме запрашиваются параметры точки, направление щупа (когда оно требуется), Z подхода, Z опускания, подача и безопасная Z.
- Для следующих точек значения подхода, опускания, подачи и безопасной Z берутся из предыдущей точки, как в Mini App.

## Что проверено
- Синтаксис `worker.js` проверен компиляцией JavaScript.
- Генератор одиночного G-code сравнен с блоком ENGINE из `index.html`: 27 сочетаний (3 станка × 9 операций), расхождений не найдено.
- Генератор многоцелевой программы сравнен с `genProgram()` Mini App на трёх контрольных программах — по одной для каждого станка, каждая содержит все 9 операций. G-code совпал полностью.
- Проверен синтаксис Worker после изменений.
- Проверен факт, что `index.html` не менялся в ходе работы.

## Что ещё НЕ проверено
- Дополнительные граничные тесты многоцелевого режима (пустые/отрицательные/предельные значения и переходы назад).
- Сквозной тест Telegram webhook и сохранения состояния в реальном KV.
- Проверка выравнивания стола на расширенном наборе контрольных чисел и на реальном станке.
- Запуск Worker в Cloudflare и подключение Telegram webhook.

## Развёртывание
1. Создать Cloudflare Worker и KV namespace с binding `BOT_STATE`.
2. В `wrangler.toml` заменить placeholder KV id на ID namespace.
3. Установить secrets `BOT_TOKEN` и `WEBHOOK_SECRET` в Cloudflare.
4. Развернуть Worker.
5. Установить Telegram webhook на URL Worker с заголовком `X-Telegram-Bot-Api-Secret-Token`.
6. Провести сквозные проверки в Telegram.

В `wrangler.toml` пока намеренно оставлен placeholder `REPLACE_WITH_KV_NAMESPACE_ID`. Без KV ID и secrets развёртывание не готово.

## Безопасность
Не присылайте токен бота в чат и не добавляйте его в Git. Устанавливайте его только как secret в Cloudflare.


## Автоматический деплой через GitHub Actions

Добавлен workflow `.github/workflows/deploy-telegram-worker.yml`. Он запускается вручную из Actions или автоматически при изменениях в `bot-backend/` на `main`.

Перед первым запуском владелец аккаунта должен один раз подготовить Cloudflare и GitHub secrets:

1. В Cloudflare создать KV namespace с названием, например, `BOT_STATE`. Скопировать его Namespace ID.
2. Создать Cloudflare API Token с правами на Workers Scripts:Edit, Workers KV Storage:Edit и Account Settings:Read для нужного аккаунта. Скопировать Account ID.
3. В GitHub открыть Settings → Secrets and variables → Actions → New repository secret и добавить:
   - `CLOUDFLARE_API_TOKEN` — API Token Cloudflare;
   - `CLOUDFLARE_ACCOUNT_ID` — Account ID Cloudflare;
   - `BOT_STATE_KV_ID` — Namespace ID KV;
   - `BOT_TOKEN` — токен Telegram-бота от BotFather;
   - `WEBHOOK_SECRET` — случайная длинная строка (не менее 32 символов).
4. Открыть GitHub → Actions → Deploy Telegram bot Worker → Run workflow.

Workflow подставляет KV ID в конфигурацию только во время сборки и устанавливает BOT_TOKEN / WEBHOOK_SECRET как Cloudflare Worker secrets. Секреты не записываются в репозиторий.

После успешного деплоя Cloudflare покажет адрес Worker вида `https://cnc-helper-telegram-bot.<account-subdomain>.workers.dev`. Webhook Telegram пока нужно установить отдельно, подставив адрес Worker и тот же WEBHOOK_SECRET в команду:

```bash
curl -X POST "https://api.telegram.org/bot${BOT_TOKEN}/setWebhook" \
  --data-urlencode "url=${WORKER_URL}/" \
  --data-urlencode "secret_token=${WEBHOOK_SECRET}"
```

В команде замените заполнители локально. Не публикуйте её с настоящим BOT_TOKEN или WEBHOOK_SECRET и не отправляйте их в чат.

После установки webhook проверьте ответ Telegram методом `getWebhookInfo`. Не запускайте проверку G-code на подключённом станке до отдельного приёмочного тестирования всех сценариев.
