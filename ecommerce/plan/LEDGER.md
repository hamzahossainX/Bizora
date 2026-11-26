# LEDGER — one row per card (the agent appends; never edits other rows)

A card with ANY row here is skipped by `RUN-NEXT.md`. To re-run a `BLOCKED` card, the owner deletes its row (and its undone work is already gone). Status: `DONE` or `BLOCKED`.

| Card | Status | Commit | Test file | Red (tail, one line) | Green (tail, one line) | Gates |
|---|---|---|---|---|---|---|
| SF-01 | DONE | 0d17524 | tests/unit/sf-01-setup.test.ts | Tests 3 failed \| 1 passed (4) | Tests 4 passed (4) in 1.92s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-02 | DONE | f017aa4 | tests/unit/sf-02-tokens.test.ts | Tests 2 failed \| 1 passed (3) | Tests 9 passed (9) in 4.01s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-03 | DONE | ce69c1b | tests/unit/sf-03-motion.test.tsx | Failed to resolve import @/lib/motion/tokens (1 failed) | Tests 16 passed (16) in 2.16s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-04 | DONE | 8fb5617 | tests/unit/sf-04-ui.test.tsx | Failed to resolve import @/lib/cn (1 failed) | Tests 31 passed (31) in 8.73s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-05 | DONE | 32fc6bd | tests/unit/sf-05-contract.test.ts | Failed to resolve import @/lib/api/schemas (1 failed) | Tests 59 passed (59) in 6.88s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-06 | DONE | 274c54e | tests/unit/sf-06-fixtures.test.ts | Failed to resolve import @/mocks/fixtures/store.json (1 failed) | Tests 73 passed (73) in 7.41s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-07 | DONE | 22ab627 | tests/unit/sf-07-mock-catalog.test.ts | Failed to resolve import @/mocks/server/db (1 failed) | Tests 90 passed (90) in 4.43s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-08 | DONE | df25f06 | tests/unit/sf-08-mock-stateful.test.ts | Failed to resolve import @/app/api/store/[...path]/route (1 failed) | Tests 109 passed (109) in 4.40s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-09 | DONE | c96dc0b | tests/unit/sf-09-data-layer.test.ts | Failed to resolve import @/lib/api/transport-http (1 failed) | Tests 130 passed (130) in 4.95s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-10 | DONE | c653e27 | tests/unit/sf-10-stores.test.tsx | Failed to resolve import "@/stores/announce-store" (1 failed) | Tests 147 passed (147) in 4.79s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-11 | DONE | ef50433 | tests/unit/sf-11-shell.test.tsx | Failed to resolve import "@/components/layout/Header" (1 failed) | Tests 153 passed (153) in 6.61s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-12 | DONE | d70b958 | tests/unit/sf-12-boundaries.test.tsx | Failed to resolve import "@/app/not-found" (1 failed) | Tests 157 passed (157) in 15.82s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-13 | DONE | e5dfaa1 | tests/unit/sf-13-cart-drawer.test.tsx | fast | Tests 7 passed (7) in 4.70s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-15 | DONE | 18c230f | tests/unit/sf-15-product-card.test.tsx | fast | Tests 5 passed (5) in 2.61s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-16 | DONE | 7fdafd1 | tests/unit/sf-16-home-hero.test.tsx | fast | Tests 3 passed (3) in 1.74s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-17 | DONE | 4f6dffb | tests/unit/sf-17-home-sections.test.tsx | fast | Tests 6 passed (6) in 3.92s | test=pass typecheck=pass lint=pass format=pass build=pass |
| SF-18 | DONE | 3dd617d | tests/unit/sf-18-catalog-query.test.ts | fast | Tests 8 passed (8) in 2.19s | test=pass typecheck=pass |
| SF-19 | DONE | 9a82388 | tests/unit/sf-19-catalog.test.tsx | fast | Tests 7 passed (7) in 3.50s | test=pass typecheck=pass |
| SF-20 | DONE | ea00d8b | tests/unit/sf-20-variants.test.tsx | fast | Tests 7 passed (7) in 1.56s | test=pass typecheck=pass |
| SF-21 | DONE | f9b7e2b | tests/unit/sf-21-pdp.test.tsx | fast | Tests 6 passed (6) in 2.55s | test=pass typecheck=pass |
| SF-22 | DONE | 0c608f2 | tests/unit/sf-22-add-to-cart.test.tsx | fast | Tests 5 passed (5) in 2.41s | test=pass typecheck=pass |
