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
- Проверен факт, что `index.html` не менялся в ходе работы.

## Что ещё НЕ проверено
- Полное сравнение многоцелевых программ с `genProgram()` Mini App на эталонных примерах.
- Сквозной тест Telegram webhook и сохранения состояния в реальном KV.
- Выравнивание стола на контрольных числах и на реальном станке.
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
