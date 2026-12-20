# AGENTS.MD

Operating and instruction manual for AI coding agents collaborating on the **control.ts** workspace.

---

## Project Context

- **Name:** control.ts
- **Owner/Organization:** [TELEUZI](https://github.com/TELEUZI)
- **Description:** A lightweight (<1kb) and versatile UI library for building modern web applications with ease, offering simple element/component factories and seamless integration with Preact Signals for reactive state management.
- **Repository:** `https://github.com/TELEUZI/control.ts.git`
- **Architecture:** Monorepo managed using `pnpm` workspaces and Turborepo (`turbo`).

---

## Tech Stack & Project Structure

The project is organized as a monorepo containing packages and applications:

### Workspace Packages (`/packages`)

- **`@control.ts/control`** ([packages/control](./packages/control)): The heart of the library. Contains the base class for abstraction from HTML.
- **`@control.ts/min`** ([packages/min](./packages/min)): Lightweight element and component factories.
- **`@control.ts/signals`** ([packages/signals](./packages/signals)): Reactive state bindings and signals integration utilizing `@preact/signals-core`.
- **`@control.ts/router`** ([packages/router](./packages/router)): Lightweight isomorphic client router, DOM outlet/link helpers, and optional `@control.ts/signals` adapter.
- **`@control.ts/tags-scraper`** ([packages/tags-scraper](./packages/tags-scraper)): Scraping tool using `cheerio` to fetch the latest HTML elements from MDN and generate type/factory definitions.
- **Shared Configs:**
  - `@control.ts/design-system` ([packages/design-system](./packages/design-system))
  - `@control.ts/eslint-config` ([packages/eslint-config](./packages/eslint-config))
  - `@control.ts/prettier-config` ([packages/prettier-config](./packages/prettier-config))
  - `@control.ts/typescript-config` ([packages/typescript-config](./packages/typescript-config))

### Workspace Applications (`/apps`)

- **`storybook`** ([apps/storybook](./apps/storybook)): UI component documentation and playground.
- **`todo-list`** ([apps/todo-list](./apps/todo-list)): Kanban board showcase application demonstrating `syncKeyedList` and attachable DnD.
- **`web`** ([apps/web](./apps/web)): Web-based demonstration and testing application.

---

## Common Development Commands

Open pull requests against `main`. Follow the [release guide](.changeset/README.md)
for changesets, versioning, and npm trusted publishing.

All tasks are managed via `pnpm` and `turbo`.

| Command                     | Action                                                            | Scope                                     |
| :-------------------------- | :---------------------------------------------------------------- | :---------------------------------------- |
| `pnpm i`                    | Install dependencies                                              | Workspace Root                            |
| `pnpm run build`            | Build all apps and packages                                       | Workspace Root                            |
| `pnpm run dev`              | Run dev mode with watch                                           | Workspace Root                            |
| `pnpm run type-check`       | Run TypeScript type checks and `dist` type-tests                  | Workspace Root                            |
| `pnpm run lint`             | Run ESLint across workspace                                       | Workspace Root                            |
| `pnpm run lint:fix`         | Automatically fix ESLint warnings                                 | Workspace Root                            |
| `pnpm run format`           | Run Prettier formatter                                            | Workspace Root                            |
| `pnpm run test`             | Run tests with watch                                              | Workspace Root                            |
| `pnpm run test:run`         | Run tests once in CI mode                                         | Workspace Root                            |
| `pnpm run coverage`         | Run Vitest tests and generate coverage reports                    | Workspace Root                            |
| `pnpm run bench`            | Run Vitest microbenchmarks sequentially                           | Workspace Root                            |
| `pnpm run check:pack`       | Verify packed tarball `exports` for all packages                  | Workspace Root                            |
| `pnpm run check:size`       | Enforce consumer bundle-size budgets and tree-shaking             | Workspace Root                            |
| `pnpm run check:examples`   | Compile all TypeScript code blocks in documentation               | Workspace Root                            |
| `pnpm run report:metrics`   | Print environment metadata, bundle sizes, and optional benchmarks | Workspace Root                            |
| `pnpm run add-changeset`    | Add a release changeset                                           | Workspace Root                            |
| `pnpm run version-packages` | Bump package versions based on changesets                         | Workspace Root                            |
| `pnpm run release`          | Build packages and publish to NPM registry                        | Workspace Root                            |
| `pnpm run update-html-tags` | Scrape MDN and regenerate HTML tag files                          | `@control.ts/min` / `@control.ts/signals` |

---

## Coding Rules & Conventions

To maintain codebase sanity, always adhere to the following rules:

1. **Package Manager:** Use `pnpm` exclusively. Never run `npm` or `yarn` commands.
2. **TypeScript Strict Mode:** All code must be strictly typed, matching DOM standards where applicable. Avoid `any` types.
3. **No Code Duplication:**
   - Eliminate duplicated code between packages (e.g. `min` vs `signals` factories).
   - Reuse base component abstractions from `@control.ts/control` where possible.
4. **HTML abstraction naming:** Element/component factories correspond directly to standard HTML tags. Avoid custom tag names unless subclassing.
5. **No placeholders:** Fully implement functions and features. Do not use temporary placeholders or unfinished TODOs in pull requests.
6. **Linting and Formatting:** All files must pass `pnpm run lint` and `pnpm run format` before they can be committed.

---

## Agent skills

### Issue tracker

Issues and PRDs for this repository live as GitHub issues. Use the `gh` CLI for all operations. See `docs/agents/issue-tracker.md`.

### Triage labels

The triage workflow uses the five canonical label strings matching the default values. See `docs/agents/triage-labels.md`.

### Domain docs

The domain documentation utilizes a multi-context layout where a `CONTEXT-MAP.md` at the root points to context-specific `CONTEXT.md` files. See `docs/agents/domain.md`.
