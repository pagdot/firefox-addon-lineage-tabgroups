// Build-time packaging config, auto-discovered by `web-ext lint|build|run`
// (web-ext's "config discovery" looks for web-ext-config.{mjs,cjs,js} in the
// working directory). It feeds the `--ignore-files` option, so the list below
// applies to the local build, the docker build and CI without repeating the
// patterns in every command line.
//
// Patterns are resolved against this directory and matched with minimatch, so
// they are globs (not gitignore paths) and `*` never crosses `/`. A leading
// `!` re-includes a previously ignored path. web-ext already skips hidden
// files (`**/.*`), `node_modules`, `*.zip` and `*.xpi` on its own.
//
// NOTE: `.web-ext-ignore` is NOT a web-ext feature — nothing reads it. That is
// why the README/docs claim it trimmed the xpi was false and the packaged
// extension shipped the knowledge base, the README, the screenshots and the
// compose file. This file replaces it.
export default {
  ignoreFiles: [
    // Repository-only documentation.
    'README.md',
    'LICENSE.txt',
    'docs',
    'docs/**',
    // Build tooling: never part of the running extension.
    'docker-compose.yml',
    'web-ext-config.mjs',
    // Behavioural tests (run by CI via `node test/background.sim.mjs`).
    'test',
    'test/**',
    // Screenshots used by the README; only the manifest icon is needed.
    'images/*',
    '!images/lineage-tabgroups-128.png',
    // Stray logs.
    '**/*.log',
  ],
};
