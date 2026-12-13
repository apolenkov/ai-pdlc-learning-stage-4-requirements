# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- Learners without an organizer now start from
  `course/example/stage-4-import-base-openspec-230-r2`: the same example data
  with the 2.0.0 scripts, so `bootstrap` accepts a correct checkout on a machine
  that rewrites GitHub URLs with `url.insteadOf`. The earlier branch is
  deprecated and kept unchanged for checking the SHA of existing bases.
- README says where the history before 2026-11-23 comes from.

## [2.0.0] - 2026-12-08

Tagged commit: `8f30f911ad7d8ef5c75e8ae71e82a1d205847395`.

### Added

- Import of a learner's planning work into the OpenSpec Store:
  `prepare-course-import` (`stage`, `verify`) with a manifest that records the Git
  blob ID and SHA-256 of every file.
- CI jobs that bootstrap the published example base against the pinned service and
  scan the history for secrets with gitleaks.
- A pre-push hook that runs gitleaks, when installed, and `npm run check`.
- MIT license, security policy, review guidelines, architecture overview and an
  English overview.

### Changed

- Node.js 26 or newer is required.
- OpenSpec is pinned to 2.3.0.
- `bootstrap` also prepares a planning snapshot and moves both snapshots into place
  only after the imported course context has been checked.
- `npm run setup` runs `doctor` and `check`.

### Removed

- The npm scripts `start`, `acceptance:http`, `validate:structure` and
  `skills:install`. The repository no longer runs the service.

### Fixed

- A correct pinned checkout is accepted on machines that rewrite HTTPS remotes
  with `url.insteadOf`.
- The privacy scan reports symbolic links and reads UTF-16 files that have a byte
  order mark.

## [1.1.0] - 2026-09-04

Tagged commit: `b325ced94ae342eb277de53484c90445d0bbeb72`.

- Reproducible setup of the analysis workspace.

## [1.0.0] - 2026-09-01

Tagged commit: `564d66e7117b8b83e76f9ce42b558a8af8079c69`.

- First tagged version.

[Unreleased]: https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements/compare/v2.0.0...main
[2.0.0]: https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements/compare/v1.1.0...v2.0.0
[1.1.0]: https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/apolenkov/ai-pdlc-learning-stage-4-requirements/releases/tag/v1.0.0
