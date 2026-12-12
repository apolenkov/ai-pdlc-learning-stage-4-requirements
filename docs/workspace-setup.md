# Подготовка рабочей папки

## 1. Создайте fork и получите учебную базу

Выберите свой маршрут. Организатор есть — идите по подразделу «С организатором». Организатора нет, вы учитесь самостоятельно — по подразделу «Самостоятельно, без организатора». Шаги 2–8 общие.

### Самостоятельно, без организатора

Готовой личной базы у вас нет: её создаёте вы сами из опубликованного примера `course/example/stage-4-import-base-openspec-230-r2`. Пример — единственная допустимая стартовая точка; `main` и ветки без проверки SHA не используйте. Договор подготовки из шести значений, который с организатором передаёт он, вы собираете сами в шагах 4–7.

Прежняя ветка `course/example/stage-4-import-base-openspec-230` устарела: для новых fork её не используйте. Она оставлена, чтобы сверять SHA уже созданных баз. Базу, созданную от неё, переделывать не нужно. Если там `npm run bootstrap` отклоняет origin из-за правила `url.insteadOf` в настройках Git, запустите `GIT_CONFIG_GLOBAL=/dev/null npm run bootstrap`. Так отключаются все глобальные настройки Git, включая прокси и сертификаты; если без них GitHub недоступен, уберите на время само правило `url.insteadOf`.

1. Создайте fork. В GitHub нажмите **Fork** и снимите флажок **Copy the main branch only**; в GitLab — **New project → Import project → Repository by URL** (импорт по адресу копирует все ветки). В терминале fork не создаётся: этот шаг делается только в интерфейсе. Увидите свою копию репозитория; адрес на странице копии — адрес вашего fork.
2. Скопируйте адрес своего fork кнопкой **Code** (GitHub) или **Code → Clone with HTTPS** (GitLab) и клонируйте его. Адрес — ваш fork или проект в GitLab, не репозиторий организации `apolenkov`:

   ```bash
   git clone https://github.com/your_login/ai-pdlc-learning-stage-4-requirements.git
   cd ai-pdlc-learning-stage-4-requirements
   git remote get-url origin
   ```

   Замените `your_login` своим логином; в GitLab подставьте адрес вашего проекта. Последняя команда должна показать адрес вашего fork, не `apolenkov`.
3. Получите опубликованный пример и покажите его полный SHA:

   ```bash
   git fetch origin course/example/stage-4-import-base-openspec-230-r2
   git rev-parse FETCH_HEAD
   ```

   Если fetch отвечает, что такой ветки нет, в вашем fork только `main` или fork создан до публикации этой ветки. Пересоздавать его не нужно: получите ветку прямо из исходного репозитория (`git fetch https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements.git refs/heads/course/example/stage-4-import-base-openspec-230-r2`) и снова выполните `git rev-parse FETCH_HEAD`: этот SHA сверяйте на шаге 4. Ветка окажется в вашем локальном клоне, в fork вы опубликуете уже личную базу. Не подставляйте `main`.
4. Сверьте SHA с исходным репозиторием курса, а не со своим fork: копия ветки в fork могла устареть.

   ```bash
   git ls-remote https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements.git refs/heads/course/example/stage-4-import-base-openspec-230-r2
   ```

   Первая колонка вывода — SHA опубликованного примера. Сравните его с выводом `git rev-parse FETCH_HEAD` из шага 3. Совпал — это ваш `IMPORT_BASE_SHA`. Не совпал — копия в fork устарела: получите ветку прямо из исходного репозитория (`git fetch https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements.git refs/heads/course/example/stage-4-import-base-openspec-230-r2`) и повторите сверку с новым `FETCH_HEAD`. Вывод `ls-remote` пустой — пример в исходном репозитории не опубликован: остановитесь, базу не создавайте и сообщите автору курса адрес fork.
5. Создайте из него личную базу и опубликуйте её в своём fork:

   ```bash
   git switch -c course/your_login/stage-4-import-base FETCH_HEAD
   git push -u origin course/your_login/stage-4-import-base
   git status --short --branch
   ```

   Увидите `## course/your_login/stage-4-import-base...origin/course/your_login/stage-4-import-base` без `ahead`/`behind`. Личная рабочая ветка создаётся позже, в разделе 4, от этой базы.
6. Возьмите остальные значения из файлов базы. Им можно доверять: SHA базы сверен с исходным репозиторием в шаге 4.

   ```bash
   grep '"commit"' docs/course/planning-provenance.json
   grep 'commit:' services.lock.yaml
   ```

   Первая команда покажет `PLANNING_SHA`, вторая — `SERVICE_SHA`. `REVIEW_REFERENCE` — ссылки на review исходной версии из `docs/course/stage-3-transfer.md`; если review там «ожидается» или `pending`, пишите `pending`.
7. В разделе 2 вставьте договор после основного сообщения агенту:

   ```text
   Учусь без организатора, договор собран по README.
   META_REPOSITORY_URL=https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements.git
   IMPORT_BASE_BRANCH=course/your_login/stage-4-import-base
   IMPORT_BASE_SHA=<SHA из шага 4>
   PLANNING_SHA=<SHA из planning-provenance.json>
   SERVICE_SHA=<SHA из services.lock.yaml>
   REVIEW_REFERENCE=<ссылки из stage-3-transfer.md или pending>
   ```

   `META_REPOSITORY_URL` — исходный репозиторий курса, из которого вы сделали fork, а не адрес fork. Дальше везде, где в тексте стоит `<LOGIN>`, читайте `your_login`; целью PR анализа (раздел 8) выберите личную базу `course/your_login/stage-4-import-base`, а не `main` и не ветку в upstream.

Force push, запись в чужой репозиторий и `main` в этих шагах не нужны.

### С организатором

Организатор передаёт единый договор: `<META_REPOSITORY_URL>`,
`<IMPORT_BASE_BRANCH>` (`course/<LOGIN>/stage-4-import-base`),
`<IMPORT_BASE_SHA>`, исходный `<PLANNING_SHA>`, независимый `<SERVICE_SHA>` и
`<REVIEW_REFERENCE>`. Базовую ветку создаёт организатор, ученик её не создаёт.

Откройте `<META_REPOSITORY_URL>` на GitHub, нажмите **Fork** и выберите своё
личное пространство. Учебная база — не `main`, поэтому снимите флажок
**Copy the main branch only**, чтобы ветки скопировались в fork. Затем
клонируйте свой fork; после clone `origin` — ваш fork:

```bash
set -eu
git clone --branch course/<LOGIN>/stage-4-import-base --single-branch \
  <FORK_REPOSITORY_URL> \
  ai-pdlc-learning-stage-4-requirements
cd ai-pdlc-learning-stage-4-requirements
git remote get-url origin
test "$(git rev-parse HEAD)" = "<IMPORT_BASE_SHA>"
git status --short --branch
```

Если ветка есть в upstream на переданном SHA, но не скопировалась в fork
(флажок не сняли), получите её из upstream командой `git fetch`: разрешён один fail-closed fallback. Он сначала доказывает отсутствие одноимённой
ветки в fork, затем читает только upstream и публикует проверенный SHA в `origin`:

```bash
set -eu
git clone --no-checkout <FORK_REPOSITORY_URL> \
  ai-pdlc-learning-stage-4-requirements
cd ai-pdlc-learning-stage-4-requirements
git remote add upstream <META_REPOSITORY_URL>
existing_base=$(git ls-remote --heads origin refs/heads/course/<LOGIN>/stage-4-import-base)
test -z "$existing_base"
git fetch --no-tags upstream refs/heads/course/<LOGIN>/stage-4-import-base
test "$(git rev-parse FETCH_HEAD)" = "<IMPORT_BASE_SHA>"
git switch -c course/<LOGIN>/stage-4-import-base FETCH_HEAD
git push -u origin course/<LOGIN>/stage-4-import-base
remote_ref=$(git ls-remote --heads origin refs/heads/course/<LOGIN>/stage-4-import-base)
test -n "$remote_ref"
remote_head=${remote_ref%%[[:space:]]*}
test "$remote_head" = "<IMPORT_BASE_SHA>"
```

Если ветка отсутствует в upstream, SHA расходится или одноимённая ветка уже есть
в fork, остановитесь и передайте организатору URL, ветку, ожидаемый и фактический
SHA. Не используйте `main`, force push и запись в `upstream`; не удаляйте
существующую папку и не смешивайте две копии.

## 2. Подготовьте весь комплект через project skill

Откройте папку клона в VS Code и в чате агента Kilo отправьте одно сообщение:

```text
Нужна полная подготовка окружения этапа 4 после clone, без анализа требований.
Сначала выполни git rev-parse --show-toplevel и покажи абсолютный Git root.
Подставь этот абсолютный путь и прочитай целиком только
<ABSOLUTE-GIT-ROOT>/.agents/skills/setup-analysis-workspace/SKILL.md.
Покажи выбранный абсолютный путь к SKILL.md и выполни этот project skill
целиком в режиме полной подготовки. Одноимённый глобальный skill не используй.
```


Project skill проверяет базовую ветку и `IMPORT_BASE_SHA`, выполняет requirements
`npm ci` и `npm run setup`, безопасно создаёт либо проверяет соседний
`ai-pdlc-learning-stage-4-code` на точном service pin, запускает его
`check:code`, связывает локальный Store, выполняет `store doctor`, два реальных
bootstrap и `check:store`. Новый code checkout остаётся detached; ветка реализации
не создаётся.

Если Store ID отсутствует, явный полный запрос разрешает регистрацию текущего
requirements root. Совпадающий root переиспользуется. При другом root skill
показывает старый и новый пути и останавливается за подтверждением; до него
unregister запрещён, а перед разрешённым переключением состояние проверяется
повторно. Существующий code-путь skill не заменяет и не переключает.

Успех означает `root.source = declared`, Store ID
`sdd-credit-calculator-product-meta`, realpath текущего requirements root,
совпадение независимых planning/service pins, два `bootstrap: PASS` и чистые
requirements, snapshots и code checkout. `.workspace/planning/stage-3` и
`.workspace/services/credit-calculator` доступны только для чтения. Skill не
создаёт Change, не запускает Apply и не выполняет commit/push.

Bootstrap сверяет точный Git-tree inventory, blob OID, SHA-256 исходных файлов и
каноническое Git-содержимое импорта; он не исправляет расхождения автоматически.

[Далее — планирование](planning-workflow.md)
