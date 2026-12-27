# LWS conformance runs

This branch has no server code. It runs [Touchstone](https://github.com/ebremer/touchstone), the Linked Web Storage
conformance suite, against the server commit named in `versions.env`, and records the results.
The server code is in [pull request 126](https://github.com/jeswr/CommunitySolidServer/pull/126),
branch `feat/lws-next-major`.

- `results/latest.md`: the last result.
- `results/latest.json`: the reason for every failure.
- `results/history.csv`: one line for each run.

## Start a run

`./run.sh <full commit> "<label>"` changes `versions.env` and pushes it. The commit has to be on GitHub.
Add `latest` as a third argument to use the newest Touchstone. A run takes about five minutes,
after which the workflow commits the results to this branch.

## Work on a failure

1. Read the failure in `results/latest.json`. The test is in Touchstone, in `definitions/lws10/`,
   with the specification text it is based on. Check that text in
   [w3c/lws-protocol](https://github.com/w3c/lws-protocol): the specification decides, not the test.
2. Change the server on the branch `lws/work`, which starts from `feat/lws-next-major`.
3. Update or add unit tests (the coverage has to stay at 100%) and `test/integration/LinkedWebStorage.test.ts`.
   Run `npm run build` before the integration tests, as they use `dist/`.
4. Commit with a message such as `fix: Do this` (check it first: `npx commitlint < message.txt`).
   The commit hook builds, lints, and runs all unit and integration tests, which takes 10 to 20 minutes,
   so run it in the background. Do not skip it.
5. Push `lws/work` and start a run for that commit.
6. Move `feat/lws-next-major` forward to it, without force, when the commit hook passed
   and no test in Touchstone that passed before now fails.

Media types of earlier drafts stay supported for clients that ask for them.
Other projects build on `feat/lws-next-major`, so its history is never rewritten.
