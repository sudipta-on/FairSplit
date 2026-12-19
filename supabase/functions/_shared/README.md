# Shared domain logic

Pure TypeScript with no dependencies and no I/O. It runs in two places:

- **Browser** (through the `@shared/*` alias): live previews only.
- **Edge Functions** (Deno, relative imports): the **canonical** computation before anything is written.

Rules: integer paise as `bigint` everywhere, no floating-point numbers near money, explicit `.ts` import
extensions (Deno needs them), and results returned as values (`{ ok, ... }`) rather than thrown for user errors.
