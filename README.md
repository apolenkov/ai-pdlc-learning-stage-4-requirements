> **Архив: репозиторий перенесён.** Комплект «Шаги 4–5. Требования продукта (Store)» теперь — папка [`stages/stage-4-requirements`](https://github.com/apolenkov/ai-pdlc-learning-site/tree/main/stages/stage-4-requirements) репозитория курса [ai-pdlc-learning-site](https://github.com/apolenkov/ai-pdlc-learning-site). Здесь правки больше не принимаются.
>
> История сохранена целиком: коммиты в новом репозитории те же, с теми же хэшами, поэтому адреса вида `…/tree/<хэш>` и команды из гайдов работают. Как получить комплект отдельным репозиторием (GitHub или GitLab), не делая fork всего репозитория курса, — в [инструкции](https://github.com/apolenkov/ai-pdlc-learning-site/blob/main/stages/README.md#получите-комплект-отдельным-репозиторием).
>
> Здесь остаются учебные базы шагов 4–5, ветки `course/example/stage-4-import-base*` (три ветки), теги и релизы `v1.0.0`…`v2.0.0`. Не удаляйте репозиторий: гайд шага 5 называет `IMPORT_BASE_SHA` из этих веток. Как взять ветки в свою выгрузку — [в инструкции](https://github.com/apolenkov/ai-pdlc-learning-site/blob/main/stages/README.md#ветки-примера).
>
> **Archived: this repository moved.** The kit "Steps 4–5. Product requirements (Store)" is now the folder [`stages/stage-4-requirements`](https://github.com/apolenkov/ai-pdlc-learning-site/tree/main/stages/stage-4-requirements) of the course repository [ai-pdlc-learning-site](https://github.com/apolenkov/ai-pdlc-learning-site). Changes are no longer accepted here. The history is kept as it was: the commits in the new repository are the same, with the same hashes. To use the kit as a repository of its own without forking the whole course repository, see the [instructions](https://github.com/apolenkov/ai-pdlc-learning-site/blob/main/stages/README.md#получите-комплект-отдельным-репозиторием). The learning bases of steps 4–5, the branches `course/example/stage-4-import-base*` (three of them), and the tags and releases `v1.0.0`…`v2.0.0` stay here. Do not delete this repository: the guide of step 5 names `IMPORT_BASE_SHA` from these branches. How to fetch them into your copy: [instructions](https://github.com/apolenkov/ai-pdlc-learning-site/blob/main/stages/README.md#ветки-примера).

# Шаги 4–5. Метарепозиторий продукта и OpenSpec Store

[![License: MIT](https://img.shields.io/github/license/apolenkov/ai-pdlc-learning-stage-4-requirements)](LICENSE)

Метарепозиторий продукта с OpenSpec Store: аналитик в личном fork готовит Change по запросу лимита суммы кредита. Это шаги 4–5 маршрута курса, после шага 3 «Изменение в OpenSpec»; реализация кода сюда не входит.

> **For engineers.** This is the product meta repository for steps 4–5 of the
> [AI PDLC Learning](https://apolenkov.github.io/ai-pdlc-learning-site/) course: an
> analyst proposes an OpenSpec Change here, while the service code stays a
> read-only snapshot. The TypeScript scripts in [`scripts/`](scripts) prepare a
> learner's personal base and fail closed: every imported requirement file is
> checked against the planning commit by Git blob ID and SHA-256; the planning
> and service snapshots are cloned at full pinned SHAs into a staging directory
> and moved into place only after that check; an existing OpenSpec Store
> registration is never replaced without explicit confirmation.
> `npm ci && npm run check` (Node 26) runs, in order: type checks (`tsc`), lint
> (ESLint, ls-lint and the folder file counter), Prettier formatting check,
> dependency layers, unused code, duplicates, tests, pinned MTP skills,
> `openspec validate --strict` and the privacy scan (host names, forbidden
> files); secrets are searched by gitleaks in CI on manual dispatch and, if
> installed, in pre-push.
> [CI](.github/workflows/ci.yml) also bootstraps the published example base
> against the pinned service, with the example's own scripts and with the
> current ones. [The architecture overview](docs/architecture/overview.md)
> covers the chain of trust, the design decisions and the known limits.
>
> English overview: [README.en.md](README.en.md).

![Импортированные требования и проверка правила о лимите кредита в OpenSpec](https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements/releases/download/c1338-demo-2026-12-10/ai-pdlc-learning-stage-4-requirements-demo.gif)

|           |                                                                                                                                                                                                                                                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Шаг курса | [Шаг 4. Команда продукта](https://apolenkov.github.io/ai-pdlc-learning-site/guides/s4-team.html) и [шаг 5. Контекст продукта](https://apolenkov.github.io/ai-pdlc-learning-site/guides/s4-product.html)                                                                                                                                                    |
| Вход      | учебная база — ветка `course/<LOGIN>/stage-4-import-base`, которую готовит организатор; без организатора — опубликованная `course/example/stage-4-import-base-openspec-230-r2` из этого репозитория: вы получаете её из своего fork, сверяете SHA с исходным репозиторием курса и сами создаёте из неё личную базу `course/your_login/stage-4-import-base` |
| Действие  | в личной ветке от базы аналитик готовит Change в `openspec/`, сверяясь с read-only снимками в `.workspace/`                                                                                                                                                                                                                                                |
| Результат | PR с Change в своём fork метарепозитория, одобренный владельцем продукта; архитектор приглашён через @, потому что изменение затрагивает интеграцию с системой банка                                                                                                                                                                                       |

**С чего начать.** На GitHub нажмите **Fork**. Учебная база — не `main`, поэтому снимите флажок **Copy the main branch only**. Если вы работаете в GitLab, создайте проект через **New project → Import project → Repository by URL** и вставьте адрес `https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements.git`. Дальше порядок зависит от того, есть ли у вас организатор: раздел 1 описывает оба маршрута.

```text
личный Git SHA согласованного planning source
              │ организатор переносит весь набор планирования
              ▼
personal import-base в product-meta ── публикация ветки
              │ ученик копирует все ветки в fork и клонирует свой fork
              ▼
ai-pdlc-learning-stage-4-requirements/
├── openspec/                         единственное место изменения требований
├── .workspace/planning/stage-3/      source provenance, только чтение
└── .workspace/services/...           контекст сервиса, только чтение
```

## Комплект и закреплённые версии

Аналитик работает в личном fork метарепозитория, а два закреплённых снимка в `.workspace/` использует только для проверки.

Для будущей реализации готовый комплект для практикума разработки состоит из двух соседних рабочих папок:

- `ai-pdlc-learning-stage-4-requirements/` — требования, планы Changes и задачи в `openspec/`.
- `ai-pdlc-learning-stage-4-code/` — код в `src/` и тесты в `test/`.

В папке кода `openspec/config.yaml` уже содержит указатель на Store `sdd-credit-calculator-product-meta`. Местных `openspec/specs/` и `openspec/changes/` там нет: для нового комплекта не нужно переносить или удалять старые требования. Указатель не клонирует product-meta и не регистрирует Store.

Project skill подготовки создаёт отдельный соседний checkout кода на точном service
pin, но не создаёт в нём ветку разработки и не разрешает реализацию. Существующие
личные папки, ветки и service pins не заменяются автоматически.

Точные команды будущей реализации приведены в [инструкции разработчика](https://github.com/apolenkov/ai-pdlc-learning-stage-4-code/blob/main/docs/developer-handoff.md).

Planning SHA и service SHA фиксируют независимые роли: происхождение требований и
версию кода для чтения. Репозитории и SHA могут совпасть, но service pin выбирают
и проверяют отдельно, а не копируют из planning provenance. Код сервиса на этих
шагах не меняется, Apply не запускается, задачи реализации остаются `- [ ]`.

## Два честных входа

Шаги 4–5 продолжают обязательный шаг 3 «Изменение в OpenSpec». Организатор готовит и публикует персональную ветку `course/<LOGIN>/stage-4-import-base` из полного SHA согласованного planning source. В неё входят все фактически активные Changes источника и весь `openspec/specs/`; предметная main spec может отсутствовать. Если ученик прошёл шаг 3, его активный Change также входит в source и импортируется без специального имени или фиксированного количества.

Если вы начинаете сразу с шагов 4–5, есть два варианта. С организатором он передаёт вам личную базу. Без организатора вы сами берёте опубликованную example import-base (`course/example/stage-4-import-base-openspec-230-r2`) и создаёте из неё личную базу в своём fork (раздел 1). Это пример, а не ваша вымышленная история шагов 1–3. Не используйте неподготовленную `main` метарепозитория как эквивалент personal import-base.

Эта `main` — шаблон и источник для подготовки, а не учебный вход: маршрут
начинается с подготовленной import-base, выданной организатором или опубликованной
как `course/example/stage-4-import-base-openspec-230-r2`. Основной
интерфейс маршрута — VS Code с агентом Kilo; навыки OpenSpec лежат в
универсальном `.agents/skills` и читаются Kilo автоматически. Для работы
на шагах 4–5 нужен агент с доступом к утверждённой модели: модель помогает пройти
обсуждение и подготовить OpenSpec Change. Если модель недоступна, остановитесь
на последнем ручном шаге (1, 2 или 3) и вернитесь к шагам 4–5 после
восстановления доступа; полный курс без шагов 4–5 не завершён.

Перед работой разберите [исходный запрос и ответы](request-and-answers.md) —
это источник фактов упражнения, [общий шаблон intent](intent-template.md),
[предоставленный пример шагов 1–3](examples/clear-calculation-result.md) и отдельный
[запрос лимита для шагов 4–5](intents/intent-2-credit-limit.md). Пример помогает оформить
смысл, но не является второй версией фактов или личным документом ученика. В шагах 1–3
личный рабочий репозиторий хранит один актуальный intent и его историю. В шагах 4–5
появляется новая потребность — получить лимит из другой системы; не смешивайте её
с предыдущим запросом. В личной ветке обновляйте `intents/intent-2-credit-limit.md`
по мере подтверждения ответов; это один рабочий документ для запроса шагов 4–5, не копия
для каждого шага. Git даёт людям и модели проверяемый актуальный контекст, а
метарепозиторий связывает требования, схемы, код и историю изменений.

## Маршрут работы

1. [Шаги 1–2. Создайте fork и подготовьте комплект](docs/workspace-setup.md).
2. [Шаги 3–8. Прочитайте контракт, создайте ветку и подготовьте Change](docs/planning-workflow.md).

## STOP: реализация отдельно

Результат шагов 4–5 — согласованный активный Change. Не запускайте Apply, не отмечайте tasks выполненными и не редактируйте `.workspace`. Разработчик позже использует отдельный рабочий checkout сервиса; read-only snapshot внутри Store им не является.

[Инструкция организатору](docs/organizer-stage-4.md) описывает подготовку и публикацию import-base. [CONTRIBUTING.md](CONTRIBUTING.md) отделяет сопровождение эталона от работы ученика.

## Как сделан проект

Часть коммитов написана вместе с агентами. На коммите `d00c2ae` (2026-12-06) 14 из 64 коммитов в `main` несут трейлер `Co-Authored-By` агента: 11 Claude и 3 Devin. Автор в git у всех 64 коммитов: владелец репозитория, агенты указаны только трейлером. Трейлер показывает участие, а не долю кода, поэтому долю раздел не называет.

С 2026-11-25 каждое изменение приходит через pull request (7 из 7 коммитов первой линии `main` на `d00c2ae`), слияния идут с аккаунта владельца. Часть более ранних коммитов попала в `main` напрямую.

Хук [`.githooks/pre-push`](.githooks/pre-push), который подключает `npm ci`, запускает перед push `npm run check`: типы (`tsc`), линт (ESLint, ls-lint и счётчик файлов в папках), форматирование Prettier, правила слоёв, неиспользуемый код, повторы, тесты, закреплённые навыки MTP, `openspec validate --strict` и privacy-скан; при установленном gitleaks 8.19 или новее еще ищет секреты. С 2026-12-02 ([#5](https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements/pull/5)) в [REVIEW.md](REVIEW.md) записаны правила ревью: ревьюер в свежем контексте, отдельно от автора. С 2026-12-06 ([#12](https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements/pull/12)) изменение, написанное моделью, перед слиянием проверяет модель другого семейства.

Требования записаны как [OpenSpec Changes](openspec/changes/); завершенные лежат в [`archive/`](openspec/changes/archive/). Граница материалов описана в [решении курса](https://github.com/apolenkov/ai-pdlc-learning/blob/main/docs/decisions/open-learning-public-boundary.md): учебный материал публикуется открыто, командные материалы живут в закрытом репозитории.

История до 2026-11-23, когда создан этот репозиторий, перенесена из прежнего закрытого репозитория автора.
