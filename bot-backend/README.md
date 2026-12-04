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
- «Назад» возвращает на предыдущий шаг; в многоцелевом режиме — на предыдущее поле, уже введённое значение можно оставить.
- Значения точки проверяются сразу при вводе. Точка попадает в программу только после ввода всех полей.
- Смена станка удаляет введённые точки; смена щупа или системы координат их сохраняет.
- Кнопки из старых сообщений не меняют диалог на другом шаге.
- Состояние диалога хранится в KV 30 дней.

## Развёртывание
Workflow `.github/workflows/deploy-telegram-worker.yml` запускается вручную или при изменениях в `bot-backend/` на `main`.
Он выполняет `wrangler deploy` и использует секреты GitHub `CLOUDFLARE_API_TOKEN` и `CLOUDFLARE_ACCOUNT_ID`.
`BOT_TOKEN` и `WEBHOOK_SECRET` задаются как secrets самого Worker в Cloudflare: workflow их не передаёт.
ID пространства KV записан в `wrangler.toml`.

Страницы настройки на адресе Worker (требуют `WEBHOOK_SECRET`): `/setup-webhook`, `/setup-profile`, `/setup-commands`.

Мини-приложение в меню чата не добавляется: `.github/workflows/configure-telegram-menu.yml` оставляет кнопку меню списком команд (секрет GitHub `TELEGRAM_BOT_TOKEN`).
Мини-приложение публикуется стандартной сборкой GitHub Pages из ветки `main`.

## Безопасность
Не присылайте токен бота в чат и не добавляйте его в Git.
Перед первым запуском программы на станке проверьте её построчно.
