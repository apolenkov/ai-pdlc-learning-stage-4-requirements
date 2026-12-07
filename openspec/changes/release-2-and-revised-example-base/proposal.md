## Why

После 1.1.0 из метарепозитория удалены команды `start`, `acceptance:http`, `validate:structure` и `skills:install`, а новой версии и релиза нет. Ученик без организатора получает ветку-пример `course/example/stage-4-import-base-openspec-230` (`9125ba6f66e866770928bf95b74fe428d8630cb0`) со старыми скриптами: на машине с правилом `url.insteadOf` для GitHub её `bootstrap` отклоняет верный checkout.

## What Changes

- **BREAKING** (уже в `main`): выпустить это состояние как 2.0.0 — версия в `package.json` и `package-lock.json`, раздел CHANGELOG, тег `v2.0.0` и релиз GitHub.
- Опубликовать рядом новую ветку-пример `course/example/stage-4-import-base-openspec-230-r2` со скриптами 2.0.0 и теми же данными примера.
- Перевести ссылки `main` (README, README.en, AGENTS.md, CONTRIBUTING.md, SECURITY.md, project skill `setup-analysis-workspace`, `EXAMPLE_BRANCH` в CI) на новую ветку; старую назвать устаревшей.

Ветки `course/example/stage-4-import-base-openspec-230` и `course/example/stage-4-import-base` не переписываются и не удаляются.

## Состав новой ветки

Ветка строится по разделам 2–5 `docs/organizer-stage-4.md`:

1. старт от тега `v2.0.0`;
2. коммит с теми же правками текста, что получит `main`: новое имя примера в README, README.en, AGENTS.md, CONTRIBUTING.md, SECURITY.md, project skill и `ci.yml`. Без него ветка велела бы ученику сверять `IMPORT_BASE_SHA` с SHA старой ветки, а SECURITY.md внутри неё описывал бы старые скрипты;
Этот же коммит убирает из ветки каталог настоящего Change: он о выпуске репозитория и не должен лежать у ученика рядом с активными Changes примера;
3. коммит импорта: `openspec/specs`, активные Changes `add-payment-summary` и `add-reset-and-years-term`, `docs/course/*` — байты из старой ветки. Planning source и SHA берутся из её `planning-provenance.json`, service pin — из `services.lock.yaml` тега (тот же, что в старой ветке).

## Ученики, начавшие раньше

- Fork, созданный до публикации новой ветки, не содержит её: README предлагает получить ветку прямо из исходного репозитория, не пересоздавая fork.
- Личная база, уже созданная от прежней ветки, не переделывается и не переписывается: если её `bootstrap` отклоняет origin из-за `url.insteadOf`, команду запускают с `GIT_CONFIG_GLOBAL=/dev/null`.

## Capabilities

Требования к калькулятору не меняются, delta specs нет (`skip_specs`).

## Impact

Выпуск, одна новая опубликованная ветка и ссылки на неё. Fork и личные ветки учеников не меняются.
