# Architecture overview

This repository is the product meta repository for steps 4 and 5 of the
[AI PDLC Learning](https://apolenkov.github.io/ai-pdlc-learning-site/) course. A
learner works on requirements in an OpenSpec Store; the service code is a
read-only snapshot beside it. The TypeScript in [`scripts/`](../../scripts)
has one job. It hands the learner a base that is provably the planning work and
service code the course names. When the base is not that, it stops.

## The chain of trust

```text
 organizer, once                          learner, on every `npm run bootstrap`

 planning repo @ full SHA                 learner fork, branch course/<login>/stage-4-import-base
   openspec/specs, openspec/changes         docs/course/planning-provenance.json   (path, Git blob, SHA-256 per file)
        |                                   services.lock.yaml                     (service repository + full SHA)
        | prepare-course-import stage            |
        v                                        |-- the meta checkout is clean
 openspec/ + planning-provenance.json            |-- the Store registered under the expected ID points here
        |                                        v
        | prepare-course-import verify    clone planning and service at the pinned SHAs
        v                                 into a staging folder next to the target
 import-base branch, published                   |
                                                 |-- HEAD equals the SHA, tree is clean, origin equals the pinned URL
                                                 |-- imported files equal the planning tree: nothing missing, nothing
                                                 |   extra, blob ID and SHA-256 per file, every task still open
                                                 v
                                          rename into .workspace/   (only after every check passed)
```

Every step that can fail stops with a message that says what did not match,
usually with the path or the SHA. No step repairs anything: an existing
registration, a dirty snapshot or a moved pin is reported and left as it is.

## Modules

| File                                                                                                               | Job                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`bootstrap.ts`](../../scripts/bootstrap.ts)                                                                       | Learner entry point. Checks the meta checkout and the Store registration, stages both snapshots, verifies them, then publishes them.                                     |
| [`course-context.ts`](../../scripts/course/course-context.ts)                                                      | The contract between the course documents and the data: planning manifest reader, traceability table, transfer record, file-by-file comparison with the planning commit. |
| [`prepare-course-import.ts`](../../scripts/course/prepare-course-import.ts)                                        | Organizer commands `stage` and `verify`: build the manifest from a planning commit and re-check a prepared base against it.                                              |
| [`planning-tree.ts`](../../scripts/course/planning-tree.ts)                                                        | The one list of planning files, shared by stage and verify, and the one rule that an imported Change keeps its tasks open. Accepts regular files only.                   |
| [`workspace.ts`](../../scripts/workspace.ts)                                                                       | Checks one snapshot: pinned HEAD, clean tree, stored origin URL.                                                                                                         |
| [`config.ts`](../../scripts/config.ts), [`repository-url.ts`](../../scripts/repository-url.ts)                     | Reads `services.lock.yaml`; accepts only credential-free HTTPS URLs.                                                                                                     |
| [`hashes.ts`](../../scripts/hashes.ts)                                                                             | The one definition of a full Git SHA (40 hex digits) and of a SHA-256 digest (64).                                                                                       |
| [`install-hooks.ts`](../../scripts/install-hooks.ts)                                                               | The npm `prepare` step: points the checkout at `.githooks` only when no hooks path is set, and skips with one line outside a Git work tree.                              |
| [`sync-mtp-skills.ts`](../../scripts/sync-mtp-skills.ts)                                                           | Installs and verifies the third-party agent skills against a lock with a SHA-256 per file.                                                                               |
| [`privacy-scan.ts`](../../scripts/privacy-scan.ts)                                                                 | Pattern scan of the working tree for the course host name, symbolic links and key files.                                                                                 |
| [`entry.ts`](../../scripts/entry.ts), [`order.ts`](../../scripts/order.ts), [`doctor.ts`](../../scripts/doctor.ts) | Entry-point test that survives symlinked paths, locale-independent ordering, tool check.                                                                                 |

## Design decisions

- **Full SHAs only.** Pins are 40-character commit IDs in `services.lock.yaml`
  and the manifest. A branch or tag can move; a SHA names one tree.
- **Stop, do not repair.** Each mismatch is an error that says what differs.
  Silent repair would hide the moved pin or the local edit the learner needs to
  know about.
- **Stage, check, rename.** Each snapshot is cloned into a staging folder made
  with `mkdtemp` beside its target and renamed into place only after all checks
  pass. A failure removes the staging folder, so no half-built snapshot sits at
  the target path. A process that is killed can leave a staging folder behind;
  the next run ignores it. A snapshot that is already in place is re-verified,
  not replaced.
- **Regular files only.** `planning-tree.ts` accepts Git mode `100644` and
  refuses symlinks, executables and submodules in the planning source. The same
  list serves `stage` and `verify`. The imported copy is compared with that
  list by content. Inside the imported folders the walk fails on a link or any
  other file that is not regular. It does not read the mode of the files and
  does not check the folder roots themselves.
- **Two hashes per file.** The Git blob ID ties a file to the planning commit's
  tree. It is compared with the imported file through `git hash-object --path`,
  which also accepts a checkout normalised by `core.autocrlf`. The SHA-256 is
  computed over the source blob's bytes and does not depend on Git's object
  hash.
- **Stored origin URL.** Origin is read with `git config --get remote.origin.url`.
  `git remote get-url` applies the user's `url.<base>.insteadOf` rules, so a
  machine that rewrites HTTPS to SSH would reject a correct checkout.
- **Environment.** `bootstrap` passes its environment to
  its own Git and `openspec` calls (the clean check, `store list`, clone, fetch,
  `cat-file -e`, checkout) and to the `workspace.ts` checks. That is how the
  tests point a run at local repositories. The file-level reads of the planning
  comparison (`ls-tree`, `cat-file blob`, and `hash-object` on the imported
  files) use the process environment.
- **Tests use real Git.** Fixtures are throwaway repositories. The fork fallback
  in `docs/workspace-setup.md` is extracted and executed by
  [`fork-fallback.test.ts`](../../tests/course/fork-fallback.test.ts) with the machine's
  Git config switched off: a right SHA, a wrong SHA and a branch that already
  exists.
- **Part of the route text is pinned.** The learner and the agent follow README
  and `AGENTS.md` literally. Tests fix key phrases of `AGENTS.md`, commands of
  the setup skill and parts of the organizer guide. Across README,
  `docs/workspace-setup.md` and `docs/planning-workflow.md`, tests require at
  least one `git push` and reject forced pushes, pushes to upstream or main,
  and personal home paths. The manually dispatched CI checks the example
  branch in README. Most
  commands and branch names still need review. The full list is in
  [`CONTRIBUTING.md`](../../CONTRIBUTING.md).

## Known limits

- `.workspace/` is read-only by convention. A local edit is caught at the next
  `bootstrap`, not prevented.
- The imported working files are compared by Git blob ID; only the source blob
  is hashed with SHA-256.
- `privacy:scan` matches the course host name, symbolic links and key file names
  in the working tree. Secrets in commits are the job of gitleaks: the
  `history-scan` job in manual CI (pinned and verified by digest) and, before
  a push, the pre-push hook when gitleaks 8.19 or newer is installed. UTF-16 is read only with a byte order mark.
- The manifest is validated by hand in `readPlanningProvenance`, with a test
  for each rejection. A schema library would shorten it at the cost of a
  dependency.
- The traceability table is parsed from a Markdown table whose header is in
  Russian, because that is the document the learner edits.

## Where to start reading

1. [`scripts/bootstrap.ts`](../../scripts/bootstrap.ts): the whole flow in one file.
2. [`scripts/course/course-context.ts`](../../scripts/course/course-context.ts): what "prepared" means.
3. [`tests/course/fork-fallback.test.ts`](../../tests/course/fork-fallback.test.ts): a document block run as a test.
