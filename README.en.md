# Steps 4–5: product meta repository and OpenSpec Store

This repository covers steps 4 and 5 of a course on requirements work with AI
agents ([course site](https://apolenkov.github.io/ai-pdlc-learning-site/) with a
language switch: English, Russian, Hebrew). The exercise and the learner
instructions in this repository are in Russian ([README.md](README.md)); this
page is an English overview.

## What a learner does

```text
import base: planning work from step 3, published as a branch
        |
        v
learner's fork  --->  .workspace/ (planning and service snapshots, read-only)
        |
        v
new OpenSpec Change in openspec/ on a personal branch
        |
        v
pull request in the fork, approved by the product owner; no code is written
```

The request of these steps is a credit amount limit taken from a bank system. An
organizer prepares the personal base. Without one, the learner starts from the
published example branch `course/example/stage-4-import-base-openspec-230-r2`.
The earlier `course/example/stage-4-import-base-openspec-230` branch is deprecated: do not
use it for new forks. It is kept so that the SHA of bases made from it can still
be checked.

## What is checked

`npm ci && npm run check` (Node.js 26) runs, in order: type checks (`tsc`), lint
(ESLint, ls-lint and the folder file counter), Prettier formatting check,
dependency layers, unused code, duplicates, tests, pinned MTP skills,
`openspec validate --strict` and a privacy scan. [CI](.github/workflows/ci.yml) on manual dispatch (`gh workflow run ci.yml`)
also bootstraps the published example base against the pinned service and scans the history for secrets.

How the scripts decide that a base is genuine, what they do not cover and where
to start reading: [architecture overview](docs/architecture/overview.md).

History before 2026-11-23, when this repository was created, was transferred from the author's earlier private repository.

## License and security

[MIT](LICENSE). Changes by version: [CHANGELOG.md](CHANGELOG.md). To report a
vulnerability, see [SECURITY.md](SECURITY.md).
