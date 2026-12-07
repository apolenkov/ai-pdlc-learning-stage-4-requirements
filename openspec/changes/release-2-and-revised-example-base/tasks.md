## 1. Выпуск 2.0.0

- [ ] 1.1 Версия 2.0.0 и раздел CHANGELOG; `npm run check` и CI зелёные.
- [ ] 1.2 После слияния: аннотированный тег `v2.0.0` на merge-коммите и релиз GitHub с заметками из CHANGELOG.

## 2. Новая ветка-пример

- [ ] 2.1 Собрать ветку по составу из proposal; `prepare-course-import verify` — `course import: PASS`.
- [ ] 2.2 В чистом клоне: `npm ci`, `npm run check`, два `bootstrap` в изолированном Store registry.
- [ ] 2.3 `bootstrap` с `url.insteadOf` во временном `GIT_CONFIG_GLOBAL`: старая ветка отказывает на проверке origin, новая проходит.
- [ ] 2.4 Обычный push; SHA старых веток на сервере не изменились.

## 3. Ссылки

- [ ] 3.1 Перевести ссылки `main` на новую ветку, дополнить `[Unreleased]`, обновить абзац SECURITY.md.
- [ ] 3.2 CI, включая `example-import` на новой ветке, зелёный.
- [ ] 3.3 Заархивировать этот Change.
