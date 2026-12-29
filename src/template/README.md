# jive-abstract-widget

A [Jive](https://github.com/jive-sh/jive) abstract for widget packages. A widget package extends it by pointing its six
`jive:cicd:*` scripts at this abstract's CLI, `jive-widget` (`"jive:cicd:build": "jive-widget cicd build"`), and
`jive create widget` makes a new one from the sample widget package in [`src/template/`](src/template).

The `audit` hook runs [jive-abstract-library's audit](https://github.com/jive-sh/jive-abstract-library#the-six-hooks) on
the widget package: the type check, its tests, the lint that bans `null` and `undefined`, and the format check. Put checks
of what a widget's build writes after it. A widget package's `tsconfig.json` extends this package's
[`tsconfig.json`](tsconfig.json), which `jive.library.copy` publishes.

The other hooks are stubs: `build-plan` validates `package.json` and plans a single `base` task, `deploy-plan` prints
`{"tasks":[],"ordering":"sequential"}`, and the rest do nothing and exit zero, so a widget package's pipeline runs
green and deploys nothing. Fill in what building and deploying a widget means in
[`src/entrypoints/jive-widget.ts`](src/entrypoints/jive-widget.ts), and what a widget package's manifest holds in
[`src/index.ts`](src/index.ts).

This abstract is itself built with [`jive-abstract-abstraction`](https://github.com/jive-sh/jive-abstract-abstraction):
its build is jive-abstract-library's plus the template step, which turns `src/template/` into the `.ejs` files
`jive create widget` renders, replacing each literal `jive.abstract.replacements` names with the input that takes its
place. `bun run jive:cicd:audit` runs jive-abstract-library's audit on this package, `src/template/` included.
