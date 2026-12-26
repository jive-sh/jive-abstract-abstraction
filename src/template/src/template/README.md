# example-widget

A widget package. [`jive-abstract-widget`](https://www.npmjs.com/package/jive-abstract-widget) builds and deploys it:
each `jive:cicd:*` script in `package.json` runs that abstract's `jive-widget` CLI.

`bun run jive:cicd:audit` type-checks, tests, lints and format-checks the package's code. There is none yet:
`tsconfig.json` and `@types/bun` are here for the first file.
