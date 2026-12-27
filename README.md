# LWS conformance runs

This branch has no server code. It runs [Touchstone](https://github.com/ebremer/touchstone), the Linked Web Storage
conformance suite, against the server commit named in `versions.env`, and records the results.

- To start a run, change `versions.env` and push.
- `results/latest.md` has the last result, `results/latest.json` the reason for every failure,
  and `results/history.csv` one line for each run.

The server code is in [pull request 126](https://github.com/jeswr/CommunitySolidServer/pull/126).
