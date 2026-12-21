# Benchmarks and Bundle Size

This document records reproducible bundle-size budgets and microbenchmark measurements for **control.ts**, along with the commands used to generate them locally.

## Reproducible Measurement Commands

| Command                              | Purpose                                                                                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm run check:size`                | Builds virtual consumer entrypoints with Vite (ES2020, minified + gzipped) and enforces gzip budgets and tree-shaking delta (`<= +32 B`) |
| `pnpm run bench`                     | Builds dependencies and runs all Vitest benchmarks (`turbo bench --concurrency=1`, cache disabled)                                       |
| `pnpm run report:metrics`            | Prints environment metadata + full bundle-size table                                                                                     |
| `pnpm run report:metrics -- --bench` | Prints environment metadata, bundle-size table, and runs `pnpm run bench`                                                                |

## Measurement Environment

- **Node.js**: `v26.11.0` (`win32 x64`)
- **Bundler / Test Runner**: Vite `8.4.4`, Vitest `4.1.8` (`jsdom`)

## Consumer Bundle Sizes & Budgets

Measured via `pnpm run check:size` (`scripts/check-bundle-size.mjs`, Vite production build, `target: 'es2020'`, minified + Node `gzipSync`):

| Scenario                                             | Minified (B) | Gzipped (B) | Budget (B) | Status |
| ---------------------------------------------------- | -----------: | ----------: | ---------: | ------ |
| `div` (`@control.ts/min`)                            |        1,088 |         538 |        700 | PASS   |
| `div` (`@control.ts/min/element-tags`)               |        1,088 |         538 |        700 | PASS   |
| `menu + mount` (`@control.ts/min`)                   |        2,006 |         951 |      1,700 | PASS   |
| `div$` (`@control.ts/min`)                           |        6,100 |       2,218 |      2,400 | PASS   |
| `button$ + Signal` (`@control.ts/signals`)           |       12,644 |       4,335 |      5,000 | PASS   |
| `matchRoute` (`@control.ts/router/matcher`)          |          645 |         397 |        600 | PASS   |
| `createRouter + defineRoute` (`@control.ts/router`)  |        4,490 |       1,946 |      2,100 | PASS   |
| `hydrate` (`@control.ts/ssr/client`)                 |       11,680 |       4,578 |      4,600 | PASS   |
| `hydrateIslands` (`@control.ts/ssr/client`)          |       14,441 |       5,563 |      5,600 | PASS   |
| `hydrate + replay` (`@control.ts/ssr/client`)        |       15,867 |       5,990 |      6,200 | PASS   |
| `hydrateIslands + replay` (`@control.ts/ssr/client`) |       18,628 |       6,904 |      7,200 | PASS   |

- **Tree-shaking check**: `div (@control.ts/min)` vs `div (@control.ts/min/element-tags)` delta is `+0 B` (limit `+32 B`).

## Vitest Benchmarks (`pnpm run bench`)

### 1. Element Instantiation (`packages/min/src/tests/instantiation.bench.ts`)

Measures single-element creation (`id`, `className`, `txt`) against raw `document.createElement`:

| Benchmark                        | Ops/sec (`hz`) | Mean (ms) | Min (ms) | Max (ms) | p75 (ms) | p99 (ms) |    RME | Samples |
| -------------------------------- | -------------: | --------: | -------: | -------: | -------: | -------: | -----: | ------: |
| `vanilla document.createElement` |     287,954.62 |    0.0035 |   0.0030 |   0.2174 |   0.0034 |   0.0064 | ±0.34% | 143,978 |
| `createElementFactory (raw)`     |     241,466.84 |    0.0041 |   0.0034 |   0.3150 |   0.0039 |   0.0080 | ±0.61% | 120,734 |
| `element-tags (div)`             |     229,945.86 |    0.0043 |   0.0036 |   0.4944 |   0.0041 |   0.0086 | ±0.58% | 114,973 |

### 2. `js-framework-benchmark` Operations (`packages/signals/src/tests/js-framework.bench.ts`)

Measures 1,000-row table operations in `jsdom` (10 warmup iterations, 30 timed samples per case, setup/teardown isolated via `beforeEach`/`afterEach` hooks):

| Operation                         | Ops/sec (`hz`) | Mean (ms) | Min (ms) | Max (ms) | p75 (ms) | p99 (ms) |     RME | Samples |
| --------------------------------- | -------------: | --------: | -------: | -------: | -------: | -------: | ------: | ------: |
| `create 1000 rows`                |          14.58 |   68.6082 |  51.1453 |  85.7715 |  79.8635 |  85.7715 |  ±6.62% |      30 |
| `replace all rows`                |          11.29 |   88.5961 |  63.6359 | 115.8200 |  95.9675 | 115.8200 |  ±5.48% |      30 |
| `partial update (every 10th row)` |       1,308.45 |    0.7643 |   0.4857 |   1.0512 |   0.8852 |   1.0512 |  ±7.57% |      30 |
| `select row`                      |       7,509.20 |    0.1332 |   0.0488 |   0.3678 |   0.1886 |   0.3678 | ±23.33% |      30 |
| `swap rows (1 and 998)`           |       7,679.51 |    0.1302 |   0.0625 |   0.3193 |   0.1480 |   0.3193 | ±16.22% |      30 |
| `remove row`                      |      13,484.36 |    0.0742 |   0.0449 |   0.1147 |   0.0871 |   0.1147 |  ±9.90% |      30 |
| `clear rows`                      |         126.75 |    7.8898 |   3.8110 |  13.4193 |   8.9737 |  13.4193 | ±10.43% |      30 |

## Methodology & Comparing Against a Baseline

1. **Isolated fixture lifecycle**: `js-framework-benchmark` cases allocate rows in `beforeEach` and call `component.destroy()` in `afterEach`, keeping setup and teardown outside the timed loop.
2. **Cache-free benchmark runs**: `turbo.json` disables caching for `bench` and runs with `--concurrency=1` so packages do not contend for CPU during measurement.
3. **Comparing against a baseline branch**: Because raw throughput depends on host CPU, power state, and Node version, always compare branches on the **same machine** under quiet load:

```bash
git checkout main
pnpm install --frozen-lockfile && pnpm run build && pnpm run report:metrics -- --bench

git checkout <feature-branch>
pnpm install --frozen-lockfile && pnpm run build && pnpm run report:metrics -- --bench
```
