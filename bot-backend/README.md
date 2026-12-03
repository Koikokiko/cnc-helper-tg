# CNC Helper Telegram bot backend

Отдельный webhook backend. Mini App и Google Drive/cloud repo не изменяются.

## Архитектура
- Cloudflare Worker принимает Telegram webhook.
- KV хранит состояние каждого чата (30 дней), поэтому пользователь может выйти и вернуться.
- BOT_TOKEN и WEBHOOK_SECRET задаются как Worker secrets; в Git их не помещать.
- Ветка и папка backend изолированы от сайта Mini App.

## Развёртывание
1. Создать Cloudflare Worker и KV namespace с именем `BOT_STATE`.
2. В `wrangler.toml` заменить placeholder KV id на ID namespace.
3. Установить secrets `BOT_TOKEN` и `WEBHOOK_SECRET` (случайная строка 32+ символа).
4. Развернуть Worker.
5. Один раз установить webhook Telegram на URL Worker с заголовком `X-Telegram-Bot-Api-Secret-Token`.
6. Проверить /start, все три режима и повторный вход в чат.

## Текущее состояние
Исходный движок генерации одиночных циклов перенесён из ENGINE в Mini App. Логика многоцелевого режима и выравнивания перенесена в Worker. Перед публикацией обязательны тесты G-code на эталонных примерах из Mini App.

## Важно
Этот каталог пока не активирует webhook сам по себе. Для запуска нужны Cloudflare account deployment и защищённые secrets. Никогда не коммитить токен бота.
