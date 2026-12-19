# FairSplit — Product & System Architecture

> Status: **v2 — approved** (2026-12-18); updated with product-owner decisions on payer, collector and email
> Scope: Phase 1 deliverable. No application code has been written yet.
> Branding: "FairSplit" is a working name; it lives in one config file (`src/app/brand.ts`) and the `platform_settings` table.
>
> **Guiding principle:** financial correctness → security → usability → visual excellence, in that order.

---

## Changes in v2 (response to review)

| Review item | Resolution | Section |
|---|---|---|
| 1.1 Global identity | **Accepted.** One Supabase Auth identity per person, many memberships (`UNIQUE (group_id, user_id)`). A person can moderate one group and be a member of another. Each membership has its own role, status, display name and preferences. The PIN belongs to the person, not the membership. | §3.2, §3.3, §4.3 |
| 1.2 Server-authoritative allocation | **Accepted.** The browser engine is only for previews. The `save-expense` Edge Function re-runs the canonical engine from the submitted *spec* and then calls one transactional RPC, which only `service_role` may execute. The RPC independently checks the invariants, that the spec and the lines agree, and the rounding bound. | §2.2, §6.5 |
| 1.3 Monotonicity claim | **Corrected.** The cross-change "monotonicity" guarantee is removed: the Alabama and population paradoxes are now documented as non-guarantees. One narrower property that *is* provable is kept and stated precisely: within one allocation, a strictly higher weight never gets a smaller amount (proof sketch in §6.4). | §6.4 |
| 1.4 Composite foreign keys | **Accepted.** Parent tables expose `UNIQUE (id, group_id)`, and every same-group child reference uses a composite FK. | §3.0, §3.4–3.7 |
| 1.5 Financial ledger | **Accepted, and it changes the core model.** Added the append-only `financial_events` and `ledger_entries` tables (zero-sum per event, idempotency keys, reversal references). Balances are sums over the ledger. Edits are reversal + repost. Closed periods are corrected by adjustment events. | §1.3, §3.5 |
| 2.1 PIN hardening | **Accepted.** Argon2id only (parameters fixed). Login attempts are reserved atomically under a row lock *before* the hash is verified, so parallel requests can't get around the lockout. Login monitoring added. | §4.3 |
| 2.2 Privileged code conventions | **Accepted.** Hard rules for `SECURITY DEFINER` functions and Edge Functions, enforced by a CI lint and Supabase advisors. | §4.5 |
| 2.3 Privacy modes | **Accepted.** Three-value `share_visibility`: `full`, `expenses_and_own_share`, `own_only`. | §4.4 |
| 3.1 Settlement accounting | **Accepted.** Precise rules for opening balances, partial payments, voids, corrections, closure snapshots (with checksum) and carry-forward. | §6.6, §6.7 |
| 3.2 Historical records | **Accepted.** `expense_versions` snapshots and immutable `statements` (each with a revision and hash). Reopening needs a reason, and only the most recent closed period can be reopened. | §3.4, §3.6, §6.7 |
| 3.3 Multiple payers | **Deferred, but the model allows it.** A ledger event can already credit any number of payers. The `paid_by` column is the only single-payer part, and an `expense_payers` table can replace it later. The "outside / group fund" payer is dropped from the MVP. | §3.4 |
| 4.1 Sheets reliability | **Accepted.** Sync IDs and ledger watermarks, a consistent snapshot read, manual retry, alerts on failure, stale-sync warnings, and a "reporting copy" banner. | §7 |
| 4.2 UPI | **Kept as designed.** The UTR is never treated as proof. Behaviour on real devices is documented before any claim is made. | §9 |
| 4.3 Offline | **Accepted.** No queued financial writes. Cached data is clearly marked with its age. | §8.3 |
| 5 Product recommendations | QR invites and the activity timeline move into Release 1, since both are cheap with the ledger. The rest go to Release 2. | §11 |
| 6 Stack | **Accepted.** Sentry and GitHub Actions added. GSAP stays for the landing page only (Release 3). | §8.2 |
| 7 Roadmap | **Accepted.** Restructured as Release 1 (financial MVP) → Release 2 → Release 3. | §11 |
| 8 Decisions | Defaults adopted for items 1–5 and 7–8; only infrastructure is still open. | §12 |

---

## 0. Requirements Analysis (from v1, updated)

| # | Issue | Decision |
|---|---|---|
| G1 | Settlement model undefined | Per-group `settlement_mode`: `peer_to_peer` (default) or `collector`. |
| G2 | Meaning of "monthly" | Monthly **billing periods** that moderators close. Balances are cumulative over the ledger, so carry-forward is automatic (§6.7). |
| G3 | Four allocation methods | One engine; the four methods are UI presets. |
| G4 | Ratios vs weights | Remainder pool in `percent` (exactly 100.00%) or `shares` mode. |
| G5 | Member login | Short group code + member code identify the membership; a **PIN** (Argon2id, rate-limited) authenticates the person. |
| G6 | Moderator routes lacked a group | `/manage/:groupId/...` plus a group switcher. |
| G7 | Scanner vs no member expenses | Bill **submissions** go to the moderator's inbox. |
| G8 | Redundant participants table | Participants = allocation lines; exclusions are recorded in the stored spec. |
| G9 | Member email change | Contact email only, verified by code, never used for login. |
| G10 | Multiple payers | Single member payer in MVP; the ledger already supports more (§3.4). |
| G11 | Superadmin bootstrap | One-off SQL/CLI seed; MFA (AAL2) required. |
| G12 | Sheets duplicates | Read-only mirror with a deterministic full rewrite. |
| G13 | UPI reliability | Deep link + copy ID + QR + manual confirmation. |
| G14 | 3D cost | Landing-only lazy chunk with fallbacks; Release 3. |
| G15 | Server state | TanStack Query + Zustand. |
| G16 | Share privacy | Three modes (§4.4). |
| G17 | **New:** member departure | Can't deactivate a member with a non-zero balance unless it's settled or redistributed by a write-off event (§6.7). |
| G18 | **New:** moderator continuity | Several moderators allowed; every active group must keep at least one (enforced in the DB). Moderators are assigned and revoked by the superadmin only. |

---

## 1. Product Architecture

### 1.1 Actors

| Actor | Identity | Core job |
|---|---|---|
| **Visitor** | anonymous | Understand the product, request a group |
| **Superadmin** | Auth user (email + password + **mandatory TOTP**) + `platform_roles` row | Platform: groups, moderators, requests, defaults. **Read-only** on group finances. |
| **Moderator** | Auth user (email + password, invited) + membership with `role = moderator` | Run one or more groups' finances |
| **Member** | Auth user (PIN-based, created when the invite is accepted) + membership with `role = member` | See what they owe, pay, dispute |

*Moderator* and *member* are **properties of a membership, not of a person**. One identity can hold several memberships with different roles. A moderator also has a normal membership in their group, so they can take part in expenses. Participation is decided per expense, never by role.

### 1.2 Domain model

```
Person (auth.users + profiles)                 ← one per human
 └── Memberships (group_members)               ← role, status, display name, prefs per group

Group
 ├── Billing Periods (open | closed, closing snapshots)
 ├── Expenses (current projection) ─┬─ Expense Versions (immutable snapshots)
 │                                  └─ Allocations (current version lines)
 ├── Payments (pending → submitted → confirmed | rejected; confirmed → voided)
 ├── Financial Events ── Ledger Entries        ← append-only, zero-sum: THE source of balances
 ├── Settlement plans (advisory) · Statements (immutable, hashed)
 ├── Bill Submissions · Reports / Disputes
 ├── Payment Details (UPI, QR)
 ├── Theme · Dashboard layout · Bill templates
 └── Integrations (Google Sheet) → Sync logs
```

### 1.3 Financial rules (normative)

1. **Money is integer paise** (`bigint`) in the DB, the engine and the API. Conversion to ₹ happens only in the UI (`Intl.NumberFormat('en-IN')`).
2. **The ledger is the source of truth for balances.** Every financial fact is a `financial_event` with `ledger_entries` (one line per affected member, signed paise). **Each event's lines sum to zero**, which a deferred constraint trigger enforces.
   - Sign convention: **positive = the group owes this member**, negative = this member owes the group.
   - *Expense posted* (payer P, total T, shares aᵢ): P gets +T, and every participant i gets −aᵢ. Lines for the same member are combined.
   - *Payment confirmed* (F pays X to R): F gets +X, R gets −X.
3. **Append-only.** Events, ledger entries, expense versions, statements and closing snapshots are never updated or deleted. Grants are revoked, and a trigger raises an error on `UPDATE`/`DELETE` even for definer functions.
4. **Corrections are reversals.** Editing an expense posts a *reversal* of its previous event (exact negated lines, `reverses_event_id` set) followed by a new posting. Deleting posts the reversal only. Voiding a confirmed payment posts its reversal.
5. **Idempotency.** Every mutation carries an `idempotency_key` (a client UUID per user intent), and `UNIQUE (group_id, idempotency_key)` on events means a retry returns the original result.
6. **Closed periods are frozen.** No event may reference a closed period. Corrections go into the current open period as `adjustment` events that reference the original expense. Reopening is exceptional (§6.7).
7. **Pending and submitted payments have no ledger effect.** Only confirmation posts to the ledger. Opening a UPI app or entering a UTR never changes state.
8. **Issued statements are immutable.** Each one records the ledger watermark and a SHA-256 hash of its payload. A later correction produces a *new revision* and leaves the old one in place.
9. **Profile changes never rewrite history.** Statements and expense versions snapshot display names.

---

## 2. System Architecture

```mermaid
flowchart LR
  subgraph Client["Client — React + Vite PWA"]
    LP["Landing (lazy chunk)<br/>static R1 · 3D R3"]
    APP["App shell<br/>Router · TanStack Query · Zustand"]
    PRE["Allocation engine<br/>(preview only)"]
    EXP["Statement renderers<br/>text · PNG · print/PDF · share"]
    SW["Service worker<br/>read-only cache"]
  end

  subgraph Supabase
    AUTH["Auth"]
    PG[("Postgres<br/>RLS · RPCs · ledger · invariants")]
    AUD[("audit schema<br/>append-only")]
    ST["Storage"]
    RT["Realtime"]
    subgraph EF["Edge Functions (Deno)"]
      SE["save-expense<br/>(canonical engine)"]
      ML["member-login · member-invite"]
      ADM["admin-invite-moderator"]
      MAIL["send-email"]
      SYNC["sheets-sync-worker (R2)"]
    end
    CRON["pg_cron + pg_net"]
  end

  SEN["Sentry"]
  GS["Google Sheets"]
  GAS["Google Apps Script<br/>mail relay (MailApp)"]
  UPI["UPI apps"]

  APP --> AUTH
  APP -- "reads (RLS) · simple RPCs" --> PG
  APP -- "expense create/edit" --> SE
  APP --> ML
  PRE -. "same source module" .- SE
  SE -- "service_role → api.post_expense()" --> PG
  EF -- service role --> PG
  PG --> AUD
  RT --> APP
  CRON --> SYNC --> GS
  MAIL -- "HMAC-signed POST" --> GAS
  AUTH -- "Send Email Hook" --> MAIL
  APP -- "upi:// · copy · QR" --> UPI
  APP --> SEN
  EF --> SEN
```

### 2.1 Responsibilities by layer

| Layer | Owns | Never does |
|---|---|---|
| **Browser** | Rendering, Zod form validation, allocation **preview**, statement rendering, share intents | Holding secrets; authoritative money computation; queuing financial writes offline |
| **Edge Functions** | Canonical allocation computation, PIN login, invites, email, Sheets | Trusting user or group IDs from the request body |
| **Postgres** | RLS for every read; transactional writes; ledger invariants; append-only enforcement; audit triggers | Calling third-party APIs |

### 2.2 Financial trust boundary

There are two kinds of financial write:

**A. Writes that need computation (expense create/edit), which go through `save-expense`:**

```mermaid
sequenceDiagram
  participant B as Browser (moderator)
  participant E as Edge: save-expense
  participant DB as Postgres api.post_expense (service_role only)
  B->>E: {groupId, expenseId?, expectedVersion?, idempotencyKey, fields, spec}  + JWT
  E->>E: verify JWT (getClaims) → actorUserId   [body never supplies the actor]
  E->>DB: load participants + sort order (service role, scoped by groupId)
  E->>E: Zod-validate spec → run canonical engine → lines | errors
  E->>DB: post_expense(actor, group, key, expectedVersion, fields, spec, lines)
  Note over DB: ONE transaction:<br/>1 assert actor is active moderator of group<br/>2 idempotency: key seen → return prior result<br/>3 lock expense row, check version, period open<br/>4 re-check invariants & spec↔lines & rounding bound<br/>5 write expense, expense_version, allocations<br/>6 post reversal (if edit) + new event + ledger lines<br/>7 audit row · deferred Σ=0 checks at COMMIT
  DB-->>E: {expenseId, version, eventId}
  E-->>B: result (or field-addressable errors)
```

`api.post_expense` has `EXECUTE` revoked from `anon` and `authenticated`, so the browser can't call it and skip the engine. Even so, the RPC trusts nothing about the lines. It re-derives what it can cheaply prove (§6.5), so a bug in the edge function still can't break the ledger.

> *Alternative considered:* writing the engine in PL/pgSQL, so it runs in the same transaction with no extra hop. Rejected for v1 because it means two implementations (TS for the preview, SQL for the server) that can drift apart. If we ever need it, a shared fixture suite (§6.4) would run against both.

**B. Writes that need no computation** (confirm/reject/void payment, submit payment, close period, post write-off): `SECURITY DEFINER` RPCs that authenticated users can call. They derive the actor from `auth.uid()` and follow the rules in §4.5.

---

## 3. Database Schema

### 3.0 Conventions

- UUID v4 PKs. `created_at`/`updated_at timestamptz` (with an `updated_at` trigger on mutable tables). `created_by uuid`.
- Money is `bigint` paise. Signed only in `ledger_entries.amount_paise`; everywhere else `>= 0` or `> 0`.
- **Same-group integrity:** every group-scoped parent table declares `UNIQUE (id, group_id)`. Children reference it with a **composite FK** `(x_id, group_id) REFERENCES parent (id, group_id)`, so a row can't point at another group's period, member, expense or payment. Nullable references use `MATCH SIMPLE`: they are checked when they are set.
- Schemas: `public` (exposed, RLS on, mostly read), `api` (RPCs; definer functions), `private` (helpers, credentials, throttling; not exposed), `audit` (append-only; not exposed).
- Every FK column is indexed.

### 3.1 Enums

```sql
create type group_role        as enum ('moderator', 'member');
create type group_status      as enum ('active', 'suspended', 'archived');
create type member_status     as enum ('invited', 'active', 'inactive');
create type period_status     as enum ('open', 'closed');
create type allocation_method as enum ('equal', 'ratio', 'fixed', 'hybrid');   -- UI preset label
create type settlement_mode   as enum ('peer_to_peer', 'collector');
create type share_visibility  as enum ('full', 'expenses_and_own_share', 'own_only');
create type payment_status    as enum ('pending', 'submitted', 'confirmed', 'rejected', 'voided');
create type payment_method    as enum ('upi', 'cash', 'bank_transfer', 'other');
create type event_type        as enum ('expense_posted', 'expense_reversed', 'payment_confirmed',
                                       'payment_reversed', 'adjustment', 'write_off');
create type report_type       as enum ('incorrect_expense', 'incorrect_allocation', 'missing_expense',
                                       'settlement_discrepancy', 'other');
create type report_status     as enum ('open', 'in_review', 'resolved', 'rejected');
create type request_status    as enum ('pending', 'needs_info', 'approved', 'rejected', 'fulfilled');
create type submission_status as enum ('pending', 'converted', 'dismissed');
create type sync_status       as enum ('queued', 'running', 'succeeded', 'failed');
```

### 3.2 Identity

```sql
create table profiles (                         -- one per person (auth user)
  id                 uuid primary key references auth.users on delete cascade,
  avatar_path        text,
  contact_email      text,                      -- set only after code verification
  contact_email_verified_at timestamptz,
  login_method       text not null check (login_method in ('password', 'pin')),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table platform_roles (
  user_id    uuid primary key references auth.users on delete cascade,
  role       text not null check (role = 'superadmin'),
  granted_by uuid references auth.users,
  granted_at timestamptz not null default now()
);

create table platform_settings (key text primary key, value jsonb not null,
  updated_by uuid references auth.users, updated_at timestamptz not null default now());

-- PIN credential belongs to the PERSON (any of their memberships can be used to locate it).
create table private.pin_credentials (
  user_id          uuid primary key references auth.users on delete cascade,
  pin_hash         text not null,               -- argon2id PHC string (§4.3 parameters)
  failed_attempts  int  not null default 0,
  lockout_level    int  not null default 0,     -- drives progressive lockout
  locked_until     timestamptz,
  pin_set_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table private.login_attempts (           -- throttling + monitoring
  id          bigint generated always as identity primary key,
  ip          inet not null,
  group_code  text, member_code text,
  user_id     uuid,                             -- resolved target (null if codes unknown)
  outcome     text not null check (outcome in ('success','bad_pin','unknown','locked','throttled','inactive')),
  created_at  timestamptz not null default now()
);
create index on private.login_attempts (ip, created_at desc);
create index on private.login_attempts (user_id, created_at desc);
```

### 3.3 Groups & memberships

```sql
create table groups (
  id                   uuid primary key default gen_random_uuid(),
  code                 text not null unique check (code ~ '^FS-[A-HJ-NP-Z2-9]{6}$'),
  name                 text not null check (length(name) between 2 and 60),
  status               group_status not null default 'active',
  currency             char(3) not null default 'INR',
  timezone             text not null default 'Asia/Kolkata',
  settlement_mode      settlement_mode not null default 'peer_to_peer',
  collector_member_id  uuid,                    -- composite FK below; required iff mode = collector
  share_visibility     share_visibility not null default 'full',
  monthly_budget_paise bigint check (monthly_budget_paise >= 0),
  request_id           uuid,
  created_by           uuid references auth.users,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (settlement_mode <> 'collector' or collector_member_id is not null)
);

create table group_members (                    -- a MEMBERSHIP, not a person
  id              uuid primary key default gen_random_uuid(),
  group_id        uuid not null references groups on delete restrict,
  user_id         uuid references auth.users,   -- null until the invite is accepted
  member_code     text not null check (member_code ~ '^[A-Z0-9-]{3,16}$'),
  display_name    text not null check (length(display_name) between 1 and 40),
  role            group_role not null default 'member',
  status          member_status not null default 'invited',
  default_weight  numeric(10,4) not null default 1 check (default_weight > 0),
  sort_order      int not null default 0,       -- deterministic rounding tie-break
  preferences     jsonb not null default '{}',  -- per-group notification prefs etc.
  joined_at       timestamptz,
  deactivated_at  timestamptz,
  created_by      uuid references auth.users,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (group_id, member_code),
  unique (group_id, user_id),                   -- one membership per person per group (NULLs allowed)
  unique (id, group_id)                         -- composite-FK target
);
create index on group_members (user_id);

alter table groups add constraint groups_collector_fk
  foreign key (collector_member_id, id) references group_members (id, group_id)
  deferrable initially deferred;

-- Invariant trigger: an active group always has ≥ 1 active moderator.

create table moderator_assignments (            -- history; the role itself lives on the membership
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null,
  member_id   uuid not null,
  assigned_by uuid not null references auth.users,
  assigned_at timestamptz not null default now(),
  revoked_by  uuid references auth.users,
  revoked_at  timestamptz,
  foreign key (member_id, group_id) references group_members (id, group_id)
);

create table private.member_invites (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid not null references public.group_members on delete cascade,
  token_hash  bytea not null unique,            -- sha256(32 random bytes); raw token only in the link/QR
  purpose     text not null check (purpose in ('activate', 'reset_pin')),
  expires_at  timestamptz not null,             -- 72 h
  used_at     timestamptz,                      -- single use: consumed by UPDATE … WHERE used_at IS NULL
  created_by  uuid references auth.users,
  created_at  timestamptz not null default now()
);
```

### 3.4 Periods, expenses, versions, allocations

```sql
create table billing_periods (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references groups,
  month       date not null check (extract(day from month) = 1),
  status      period_status not null default 'open',
  current_closing_id uuid,                      -- latest period_closings row (if closed)
  created_at  timestamptz not null default now(),
  unique (group_id, month),
  unique (id, group_id)
);

create table expense_categories (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references groups,              -- null = platform default
  name text not null, icon text not null, color text not null,
  archived boolean not null default false
);

create table expenses (                         -- CURRENT-STATE projection of the latest version
  id                 uuid primary key default gen_random_uuid(),
  group_id           uuid not null references groups,
  period_id          uuid not null,
  title              text not null check (length(title) between 1 and 80),
  category_id        uuid references expense_categories,
  description        text check (length(description) <= 1000),
  amount_paise       bigint not null check (amount_paise > 0),
  currency           char(3) not null default 'INR',
  paid_by_member_id  uuid not null,             -- single member payer (MVP); see note
  expense_date       date not null,
  allocation_method  allocation_method not null,
  allocation_spec    jsonb not null,            -- engine INPUT (§6.2)
  attachment_path    text,
  source_submission_id uuid,
  version            int not null default 1,
  current_event_id   uuid,                      -- latest expense_posted event (null when deleted)
  created_by         uuid not null references auth.users,
  updated_by         uuid references auth.users,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  deleted_by         uuid references auth.users,
  unique (id, group_id),
  foreign key (period_id, group_id)         references billing_periods (id, group_id),
  foreign key (paid_by_member_id, group_id) references group_members (id, group_id)
);
create index on expenses (group_id, period_id) where deleted_at is null;
create index on expenses (group_id, expense_date desc);

create table expense_versions (                 -- immutable; one row per saved version
  expense_id   uuid not null,
  group_id     uuid not null,
  version      int  not null,
  snapshot     jsonb not null,                  -- fields + spec + lines + payer/member display names
  event_id     uuid,                            -- posting event for this version (null for a delete tombstone)
  change_reason text,
  created_by   uuid not null references auth.users,
  created_at   timestamptz not null default now(),
  primary key (expense_id, version),
  foreign key (expense_id, group_id) references expenses (id, group_id)
);

create table expense_allocations (              -- lines of the CURRENT version (query convenience)
  expense_id    uuid not null,
  group_id      uuid not null,
  member_id     uuid not null,
  version       int  not null,
  amount_paise  bigint not null check (amount_paise >= 0),
  share_kind    text not null check (share_kind in ('fixed', 'weighted')),
  weight        numeric(10,4),
  primary key (expense_id, member_id),
  foreign key (expense_id, group_id) references expenses (id, group_id) on delete cascade,
  foreign key (member_id,  group_id) references group_members (id, group_id)
);
create index on expense_allocations (group_id, member_id);
-- Deferred trigger: for non-deleted expenses, Σ amount_paise = expenses.amount_paise.
```

> **Multiple payers later:** add `expense_payers (expense_id, group_id, member_id, amount_paise)` with Σ = total, and turn `paid_by_member_id` into a derived "primary payer" column. The ledger and balance logic don't change, because an `expense_posted` event already supports any number of positive lines.

### 3.5 Ledger, payments, settlements, closings

```sql
create table financial_events (                 -- append-only
  id                uuid primary key default gen_random_uuid(),
  seq               bigint generated always as identity unique,   -- insertion order / watermark
  group_id          uuid not null references groups,
  period_id         uuid not null,              -- must be OPEN at insert (trigger)
  type              event_type not null,
  expense_id        uuid,
  expense_version   int,
  payment_id        uuid,
  reverses_event_id uuid unique references financial_events,      -- an event can be reversed once
  related_expense_id uuid,                       -- for adjustments correcting a closed-period expense
  idempotency_key   uuid not null,
  reason            text,                       -- required for adjustment, write_off, reversal of confirmed payment
  actor_user_id     uuid not null references auth.users,
  created_at        timestamptz not null default now(),
  unique (group_id, idempotency_key),
  unique (id, group_id),
  foreign key (period_id, group_id)  references billing_periods (id, group_id),
  foreign key (expense_id, group_id) references expenses (id, group_id),
  foreign key (payment_id, group_id) references payments (id, group_id),   -- (created after payments)
  foreign key (related_expense_id, group_id) references expenses (id, group_id)
);

create table ledger_entries (                   -- append-only
  event_id      uuid not null,
  group_id      uuid not null,
  member_id     uuid not null,
  amount_paise  bigint not null check (amount_paise <> 0),   -- signed; + = group owes member
  primary key (event_id, member_id),
  foreign key (event_id,  group_id) references financial_events (id, group_id),
  foreign key (member_id, group_id) references group_members (id, group_id)
);
create index on ledger_entries (group_id, member_id);
-- Deferred constraint trigger: Σ amount_paise per event_id = 0.
-- Trigger on financial_events + ledger_entries: RAISE on UPDATE or DELETE.

create table payment_details (
  id             uuid primary key default gen_random_uuid(),
  group_id       uuid not null,
  member_id      uuid not null,                 -- recipient
  upi_id         text check (upi_id ~ '^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$'),
  payee_name     text not null,
  preferred_app  text check (preferred_app in ('gpay', 'phonepe', 'paytm', 'any')),
  qr_path        text,
  bank_info      jsonb,                         -- moderators only (exposed through a definer function)
  is_default     boolean not null default false,
  updated_at     timestamptz not null default now(),
  foreign key (member_id, group_id) references group_members (id, group_id)
);

create table payments (
  id                  uuid primary key default gen_random_uuid(),
  group_id            uuid not null references groups,
  period_id           uuid not null,            -- period of paid_on; must be open to confirm
  from_member_id      uuid not null,
  to_member_id        uuid not null,
  amount_paise        bigint not null check (amount_paise > 0),
  paid_on             date not null,
  method              payment_method not null default 'upi',
  status              payment_status not null default 'pending',
  utr_reference       text,                     -- payer-supplied, UNVERIFIED, display only
  note                text,
  settlement_id       uuid,                     -- optional link to a suggested transfer
  submitted_at        timestamptz,
  decided_by          uuid references auth.users,
  decided_at          timestamptz,
  confirm_event_id    uuid,                     -- set on confirmation
  corrects_payment_id uuid,                     -- the voided payment this one replaces
  idempotency_key     uuid not null,
  created_by          uuid not null references auth.users,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (group_id, idempotency_key),
  unique (id, group_id),
  check (from_member_id <> to_member_id),
  foreign key (period_id, group_id)      references billing_periods (id, group_id),
  foreign key (from_member_id, group_id) references group_members (id, group_id),
  foreign key (to_member_id, group_id)   references group_members (id, group_id),
  foreign key (corrects_payment_id, group_id) references payments (id, group_id)
);
-- Status transitions are enforced by trigger: pending→submitted|confirmed|rejected, submitted→confirmed|rejected,
-- confirmed→voided. Amount and parties are immutable once confirmed.

create table settlements (                      -- ADVISORY suggested transfers (snapshot); never affects balances
  id             uuid primary key default gen_random_uuid(),
  group_id       uuid not null,
  period_id      uuid not null,
  plan_revision  int  not null,
  from_member_id uuid not null,
  to_member_id   uuid not null,
  amount_paise   bigint not null check (amount_paise > 0),
  generated_at   timestamptz not null default now(),
  unique (id, group_id),
  foreign key (period_id, group_id)      references billing_periods (id, group_id),
  foreign key (from_member_id, group_id) references group_members (id, group_id),
  foreign key (to_member_id, group_id)   references group_members (id, group_id)
);
-- Settled amount is DERIVED: Σ confirmed payments with settlement_id = s.id (view settlement_progress).

create table period_closings (                  -- append-only reproducible snapshot
  id               uuid primary key default gen_random_uuid(),
  group_id         uuid not null,
  period_id        uuid not null,
  revision         int not null,                -- 1 on first close; +1 after each reopen→close
  closing_balances jsonb not null,              -- {member_id: paise}, cumulative through this period
  period_activity  jsonb not null,              -- per member: paid, share, sent, received
  settlement_plan  jsonb not null,
  last_event_seq   bigint not null,             -- watermark
  checksum         bytea not null,              -- sha256 of canonical JSON of the three payloads
  closed_by        uuid not null references auth.users,
  closed_at        timestamptz not null default now(),
  reopened_by      uuid references auth.users,
  reopened_at      timestamptz,
  reopen_reason    text,                         -- required when reopened (stored on the closing being superseded)
  unique (period_id, revision),
  foreign key (period_id, group_id) references billing_periods (id, group_id)
);
```

Read models are views with `security_invoker = true`, so RLS applies to them:
- `member_balances (group_id, member_id, balance_paise)`: Σ ledger over all events.
- `member_period_activity (group_id, period_id, member_id, opening, paid, share, sent, received, adjustments, closing)`.
- `settlement_progress (settlement_id, settled_paise, status)`.
- `group_activity_feed`: events + payments + report updates, for the activity timeline.

### 3.6 Member workflows & statements

```sql
create table bill_submissions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null, member_id uuid not null,
  image_path text not null, ocr_result jsonb, note text,
  status submission_status not null default 'pending',
  expense_id uuid, reviewed_by uuid references auth.users,
  created_at timestamptz not null default now(),
  foreign key (member_id, group_id)  references group_members (id, group_id),
  foreign key (expense_id, group_id) references expenses (id, group_id)
);

create table member_reports (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null, member_id uuid not null,
  type report_type not null,
  expense_id uuid, payment_id uuid,
  description text not null check (length(description) between 5 and 2000),
  attachment_path text,
  status report_status not null default 'open',
  moderator_response text, responded_by uuid references auth.users, responded_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (member_id, group_id)  references group_members (id, group_id),
  foreign key (expense_id, group_id) references expenses (id, group_id),
  foreign key (payment_id, group_id) references payments (id, group_id)
);

create table profile_history (                  -- written by triggers on group_members and profiles
  id          bigint generated always as identity primary key,
  user_id     uuid,                             -- set for person-level fields (avatar, contact email)
  member_id   uuid,                             -- set for membership-level fields (display name, prefs)
  group_id    uuid,                             -- set with member_id
  field       text not null,
  old_value   text,
  new_value   text,
  changed_by  uuid references auth.users,
  changed_at  timestamptz not null default now(),
  check (user_id is not null or member_id is not null),
  foreign key (member_id, group_id) references group_members (id, group_id)
);
-- Moderators see: membership rows of their group + person-level rows of people who are members of their group.

create table statements (                       -- immutable issued statements
  id               uuid primary key default gen_random_uuid(),
  group_id         uuid not null,
  period_id        uuid not null,
  member_id        uuid,                        -- null = group statement
  revision         int not null,
  payload          jsonb not null,              -- fully rendered data (names snapshotted)
  payload_sha256   bytea not null,
  last_event_seq   bigint not null,
  superseded_by    uuid references statements,
  issued_by        uuid not null references auth.users,
  issued_at        timestamptz not null default now(),
  foreign key (period_id, group_id) references billing_periods (id, group_id),
  foreign key (member_id, group_id) references group_members (id, group_id)
);
create unique index on statements (period_id, coalesce(member_id, '00000000-0000-0000-0000-000000000000'), revision);
```

### 3.7 Customisation, integrations, requests, notifications, audit

```sql
create table group_themes (group_id uuid primary key references groups, schema_version int not null default 1,
  config jsonb not null, updated_by uuid references auth.users, updated_at timestamptz not null default now());

create table bill_templates (id uuid primary key default gen_random_uuid(), group_id uuid not null references groups,
  name text not null, schema_version int not null default 1, config jsonb not null,
  is_default boolean not null default false, updated_by uuid references auth.users,
  updated_at timestamptz not null default now());
create unique index on bill_templates (group_id) where is_default;

create table group_integrations (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups,
  provider text not null check (provider = 'google_sheets'),
  spreadsheet_id text not null,                 -- not a secret
  enabled boolean not null default true,
  last_success_at timestamptz, last_success_sync_id uuid, last_success_event_seq bigint,
  last_status sync_status, last_error text, consecutive_failures int not null default 0,
  unique (group_id, provider)
);

create table google_sync_logs (                 -- job queue + history; id = sync snapshot ID
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups,
  trigger text not null check (trigger in ('schedule', 'manual', 'retry')),
  status sync_status not null default 'queued',
  attempt int not null default 0, max_attempts int not null default 5,
  run_after timestamptz not null default now(),
  started_at timestamptz, finished_at timestamptz, heartbeat_at timestamptz,
  event_seq_watermark bigint,                   -- ledger watermark of the snapshot written
  stats jsonb, error text,
  requested_by uuid references auth.users,
  created_at timestamptz not null default now()
);
create unique index one_active_sync_per_group on google_sync_logs (group_id) where status in ('queued', 'running');

create table group_creation_requests (
  id uuid primary key default gen_random_uuid(),
  full_name text not null, email text not null, phone text,
  group_name text not null,
  expected_members int not null check (expected_members between 2 and 50),
  purpose text not null, message text,
  status request_status not null default 'pending', admin_note text,
  group_id uuid references groups, reviewed_by uuid references auth.users, reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users,
  group_id uuid references groups, type text not null, payload jsonb not null, read_at timestamptz,
  created_at timestamptz not null default now());

create table email_outbox (                     -- delivery queue for the Apps Script relay (§9.1)
  id               uuid primary key default gen_random_uuid(),
  group_id         uuid references groups,
  to_email         text not null,
  template         text not null,               -- 'moderator_invite' | 'password_reset' | 'statement' | ...
  data             jsonb not null,              -- template inputs; rendered server-side at send time
  priority         smallint not null default 3, -- 1 auth, 2 moderator send, 3 member request
  status           text not null default 'queued' check (status in ('queued','sending','sent','failed','deferred')),
  attempts         int not null default 0,
  run_after        timestamptz not null default now(),
  last_error       text,
  idempotency_key  text not null unique,
  sent_at          timestamptz,
  created_at       timestamptz not null default now()
);
create index on email_outbox (status, priority, run_after);

create table push_subscriptions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users,
  endpoint text not null unique, keys jsonb not null, created_at timestamptz not null default now());

create table audit.logs (                       -- every privileged/admin/config action (financial facts live in the ledger)
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_user_id uuid, actor_role text, group_id uuid,
  action text not null, entity_type text not null, entity_id uuid,
  before jsonb, after jsonb, reason text, request_id text
);
```

**Ledger vs audit log:** the ledger records *financial truth* and is used to compute balances. The audit log records *who changed what*, covering configuration, membership, role changes, reopenings and reads of sensitive data such as bank info. Both are append-only.

### 3.8 Storage buckets

| Bucket | Path | Read | Write |
|---|---|---|---|
| `avatars` | `{user_id}/{uuid}.webp` | people sharing a group (signed URL) | owner |
| `bills` | `{group_id}/expenses/{expense_id}/…`, `{group_id}/submissions/{id}/…` | group members (subject to visibility mode) | moderators; members only under `submissions/` |
| `group-assets` | `{group_id}/logo.*`, `{group_id}/qr/*` | group members | moderators |
| `reports` | `{group_id}/{report_id}/…` | reporter + moderators | reporter |

The upload limit is 5 MB, and only jpeg, png, webp and pdf are accepted (SVG is not). Images are re-encoded to WebP on the client. Signed URLs live for 10 minutes.

---

## 4. Authentication & Authorisation

### 4.1 Role-permission matrix

✅ allowed · 🔒 own records only · 👁 read-only · ❌ denied. "Server" names where the rule is enforced.

| Capability | Superadmin | Moderator (own groups) | Member (own group) | Server |
|---|:-:|:-:|:-:|---|
| Create group / generate code | ✅ | ❌ | ❌ | `api.admin_create_group` (AAL2) |
| Suspend / archive group | ✅ | ❌ | ❌ | RPC (AAL2) |
| Assign / revoke moderators (≥1 must remain) | ✅ | ❌ | ❌ | Edge `admin-invite-moderator`, RPC, trigger |
| Review group requests | ✅ | ❌ | ❌ | RLS |
| Platform settings | ✅ | ❌ | ❌ | RPC (AAL2) |
| View group finances | 👁 (audited) | ✅ | 👁 per `share_visibility` | RLS |
| Create / edit / delete expense (open period) | ❌ | ✅ | ❌ | Edge `save-expense` → `api.post_expense` |
| Post adjustment for a closed period | ❌ | ✅ (reason) | ❌ | RPC |
| Close period | ❌ | ✅ | ❌ | RPC |
| Reopen latest closed period | ❌ | ✅ (reason) | ❌ | RPC |
| Upload bill attachment | ❌ | ✅ | ❌ | Storage RLS |
| Submit scanned bill | ❌ | ✅ | ✅ | RLS insert |
| Convert submission → expense | ❌ | ✅ | ❌ | Edge `save-expense` |
| Invite / deactivate members, reissue PIN invite | ❌ | ✅ | ❌ | Edge + RPC |
| Deactivate member with non-zero balance | ❌ | only via write-off (reason) | ❌ | RPC |
| Edit membership details (name, code, weight) | ❌ | ✅ | 🔒 display name | RPC |
| Edit own profile (avatar, contact email*, prefs) | ✅ | ✅ | ✅ | RPC `update_my_profile` (*after code verification) |
| View profile history | ✅ | ✅ (own group) | 🔒 | RLS |
| Submit payment ("I paid") | ❌ | ✅ | 🔒 as payer | RPC `submit_payment` |
| Record & confirm payment | ❌ | ✅ | ❌ | RPC `record_payment` / `confirm_payment` |
| Reject submitted / void confirmed payment | ❌ | ✅ (reason for void) | ❌ | RPC |
| Payment details (UPI/QR) | ❌ | ✅ | 🔒 own (peer-to-peer mode) | RPC |
| Raise report | ❌ | ✅ | ✅ | RLS insert |
| Respond to report | ❌ | ✅ | ❌ | RPC |
| Issue statement | ❌ | ✅ | 🔒 request own | RPC |
| Export / share statement | ❌ | ✅ | 🔒 own | Client (data already authorised) |
| Theme / dashboard / bill template | ❌ | ✅ | ❌ | RLS |
| Configure Sheets / Sync now / Retry | ❌ | ✅ | ❌ | RPC (R2) |
| Read integration secrets | ❌ | ❌ | ❌ | Not stored in DB |
| Modify ledger, versions, statements, audit | ❌ | ❌ | ❌ | No grants + raising trigger |
| Preview "member view" | — | ✅ (UI only) | — | No privilege change |

A person's permissions are **the union of their memberships, evaluated per group**. Being a moderator in group A grants nothing in group B.

### 4.2 Staff flows (superadmin / moderator)

- **Moderator invite:** the superadmin assigns `email → group`. The Edge Function verifies the caller is a superadmin at AAL2.
  - If the email is new: `auth.admin.inviteUserByEmail` → the person sets a password at `/auth/set-password`.
  - If the email already belongs to an account: no new identity is created. A membership with `role = moderator` is created (or the existing one promoted) and a notification email is sent.
- **Password:** at least 10 characters with a breach check (Supabase setting). A change requires a re-login within the last 10 minutes.
- **MFA:** superadmins must enrol TOTP, and every superadmin RPC checks `auth.jwt()->>'aal' = 'aal2'`. MFA is optional for moderators in R1 and planned as encouraged in R2.
- **Revocation:** demoting or deactivating a membership takes effect at once, because RLS and RPCs read membership tables on every request rather than JWT claims.
- **Auth emails** (invites, password reset) do not use SMTP. Supabase Auth's **Send Email Hook** calls our `send-email` Edge Function, which relays them through Google Apps Script (§9.1). The built-in Supabase mailer is rate-limited and not for production use.

### 4.3 Member flow (PIN, server-verified)

> **Deviation, as built (2026-12-18, migration `20261218000006`):** members sign in with **email (or username) and password**, not group code + member code + PIN. A moderator adds a member with a name and an optional email. With an email, the `group-actions` Edge Function creates (or finds) their account and queues a `member_invite` email carrying a temporary password that is set at send time and must be changed at first sign-in, exactly like moderator invites. Without an email the member is tracked by the moderator and has no sign-in. Reasons: one credential model for every role, no PIN brute-force surface, and the forced-change flow already exists. The PIN design below is kept for reference and is not implemented.
>
> **Usernames (migration `20261218000007`):** anyone can choose a username in Account settings (`update_my_username`; 3–24 chars, unique, can't equal a staff ID). Sign-in with a username goes to the `sign-in` Edge Function (`verify_jwt` off), which resolves the email on the server (`service_email_for_login`, service role only, so no email is ever revealed), counts wrong passwords per username (`service_login_allowed` / `service_login_result`: 8 in 15 minutes locks it) and returns the session. Identifiers that aren't usernames are tried as staff IDs, so `admin314` keeps working. Unknown usernames and wrong passwords get the same answer.

> **Username + MPIN for members (migrations `20261218000008`–`10`), superseding the email-and-password deviation above for members:** a moderator adds a member with a name, a role (member, collector or moderator), a default split ratio (0.01–100) and an optional email. The `group-actions` function creates the account and a generated username (`private.new_username`). Members without an email get a hidden, non-routable address (`m-<hex>@member.fairsplit.internal`) that is never shown. A temporary 6-digit MPIN is generated on the server (rejection sampling, never a guessable pattern). With an email it is generated at send time inside the mail worker, so plaintext is never stored. Without one it is returned once to the moderator to copy or share on WhatsApp. MPINs are bcrypt hashes in `private.pins`. `private.check_pin` locks the account after every 5th consecutive wrong attempt (15 min, doubling, at most 24 h), and the per-username throttle of the password path still applies. The Auth password of an MPIN account is random and unknown. `sign-in` checks the MPIN in the database, then mints the session with `admin.generateLink` + `verifyOtp`, and no email is sent. `must_change` forces "Choose your own MPIN" (`set_my_pin`, which checks the current MPIN and rejects repeats, patterns and runs) before any group data is served (`require_member`, `my_groups`). An MPIN account's username can be changed but not removed.
>
> **Resets and deletion are two-step:** moderators (`reset_login`, not for other moderators or themselves) and the administrator (`admin-actions reset_login`) must re-enter their own password or MPIN, which `_auth/accounts.ts verifyCaller` checks on the server (throttled per caller). The target's sign-in is replaced: a new temporary MPIN, or for password accounts an emailed temporary password. Group deletion (`admin_delete_group`) needs the exact group name and the administrator's password. It is a soft delete (`deleted_at`, archived) that hides the group everywhere and revokes its bill links. The audit log is kept.
>
> **Roles, collector and bills:** moderators can change any member's role (at least one moderator always remains). "Collector" sets `groups.collector_member_id` and switches settlement to collector mode. Group settings store the collector's UPI ID (validated) and payee name. `member_bill` (moderator or the member) returns previous balance, this month's share and paid amounts, and the amount due. The bill shows a UPI QR (`upi://pay` with the amount) only when something is due and a UPI ID is set. Opening or scanning it never marks anything paid. "Share on WhatsApp" creates a bill link (`create_bill_link`: 32-char random token, 60 days, reused while more than 30 days remain), draws the bill as a PNG and shares image + message (or downloads the image and opens wa.me). `/bill/:token` calls `public_bill` (anon) and shows only that member's bill for that month, with a link to sign in for details. Expense categories are no longer shown. New expenses start split by each active member's default ratio and can be changed per expense.
>
> **Keep me signed in:** off by default. Off: the session is kept in `sessionStorage` (ends with the browser) and the 5-minute inactivity sign-out applies. On: `localStorage`, no inactivity sign-out, except in `/admin`, which always signs out when idle.

**Identity creation happens when the invite is accepted, not when the member is added.** That way people who never join don't leave orphan accounts, and someone who already has an account gets linked instead of duplicated.

```mermaid
sequenceDiagram
  participant Mod as Moderator
  participant EF1 as Edge: member-invite
  participant P as Person (phone)
  participant EF2 as Edge: member-login
  participant AU as Supabase Auth
  Mod->>EF1: add member (display name, member code)
  EF1->>EF1: insert group_members(status=invited, user_id=null) + invite(token_hash, 72h)
  EF1-->>Mod: link /join/{token} + QR  (share via WhatsApp / copy / show QR)
  P->>EF1: open /join/{token}
  alt person is already signed in (any login method)
    EF1->>EF1: consume token (UPDATE … WHERE used_at IS NULL) → link membership.user_id = caller
  else new person
    P->>EF1: choose PIN (6 digits, not trivial/sequential)
    EF1->>AU: admin.createUser(m_{random}@members.<domain>, random 64-byte password, app_metadata={login:'pin'})
    EF1->>EF1: consume token · store argon2id(PIN) · link membership · status=active
  else "I already use FairSplit"
    P->>P: sign in first (existing codes + PIN, or email + password) → back to /join/{token}
  end
  Note over P,AU: Later logins
  P->>EF2: group code + member code + PIN
  EF2->>EF2: per-IP throttle check (login_attempts)
  EF2->>EF2: resolve membership (must be active, group active) → user_id
  EF2->>EF2: private.reserve_pin_attempt(user_id) — row lock; refuse if locked; failed_attempts += 1 (pessimistic)
  EF2->>EF2: argon2id verify (constant time)
  EF2->>EF2: success → reset counters | failure → maybe lock (progressive)
  EF2->>AU: admin.generateLink(type=magiclink, synthetic email) → hashed_token
  EF2-->>P: { token_hash }   — or generic "Incorrect code or PIN"
  P->>AU: auth.verifyOtp({ type: 'magiclink', token_hash }) → session
```

**PIN credential specification**

| Item | Value |
|---|---|
| Hash | **Argon2id only**: m = 19 MiB, t = 2, p = 1 (OWASP minimum), 16-byte random salt, PHC string format. Implemented in Edge Functions with WASM (`hash-wasm`). Parameters are stored in the hash so they can be upgraded on the next successful login. |
| Format | 6 digits. Rejected: all-same, ascending/descending runs, and the 20 most common PINs. A longer passcode is optional. |
| Concurrency | `reserve_pin_attempt` runs `SELECT … FOR UPDATE` on `pin_credentials`, checks the lock, and **increments the counter before verification** in its own committed transaction. N parallel requests therefore consume N attempts, and none can get past the threshold. A successful verification resets the counter. |
| Progressive lockout | 5 failures → 15 min; the next 5 → 1 h; then 24 h. The moderator is notified at the 24 h level. A moderator-issued `reset_pin` invite clears the lock. |
| Per-IP throttle | More than 20 attempts in 10 min from one IP → `throttled` (Cloudflare Turnstile required after 3 failures from that IP). |
| Errors | One generic message and similar timing for unknown codes, a wrong PIN, a locked account or an inactive membership (a dummy Argon2 verify runs on unknown codes). |
| Monitoring | Every attempt is written to `private.login_attempts`. A pg_cron job flags spikes (per IP, per group, overall) to Sentry and the superadmin dashboard. |
| Invite tokens | 32 bytes from `crypto.getRandomValues`, stored as SHA-256, valid 72 h, single-use through a conditional `UPDATE`, and invalidated when a new invite is issued for the same membership. |
| Session | 30-day refresh-token rotation. Deactivated memberships lose data access immediately through RLS. |
| Future | A verified email or passkey can be linked to the same identity (R2+). |

**Duplicate identities:** if someone sets up a new PIN instead of signing in, they end up with two identities. The UI tries hard to prevent this (on the join screen, "Already use FairSplit?" is the first choice when the device has a previous session). A superadmin "merge identities" tool, which moves memberships between identities with an audit record, is planned for R2.

### 4.4 RLS model & privacy modes

Helpers are `private.*`, `SECURITY DEFINER STABLE`, with `set search_path = ''`. Policies call them as `(select private.fn(...))` so they are evaluated once per statement:

```sql
private.is_superadmin()                      -- platform_roles row for auth.uid()
private.my_member_id(p_group uuid)           -- active membership id of auth.uid() in an active group, else null
private.is_group_member(p_group uuid)        -- my_member_id(p_group) is not null
private.is_group_moderator(p_group uuid)     -- … and role = 'moderator'
private.group_visibility(p_group uuid)       -- share_visibility
```

**Share visibility** (per group; moderators always see everything):

| Data | `full` | `expenses_and_own_share` | `own_only` |
|---|---|---|---|
| Expense list (title, total, payer, date) | all | all | only expenses where they are a participant or the payer |
| Allocation lines | all members | own line only | own line only |
| Other members' balances | all | ❌ | ❌ |
| Settlement plan | all transfers | transfers involving them | transfers involving them |
| Payments | all | involving them | involving them |
| Ledger entries | all | own | own |
| Bill attachments | all | all | expenses they can see |

Policy sketch:

```sql
create policy alloc_select on expense_allocations for select to authenticated using (
  (select private.is_group_moderator(group_id))
  or (select private.is_superadmin())
  or ( (select private.is_group_member(group_id))
       and ( member_id = (select private.my_member_id(group_id))
             or (select private.group_visibility(group_id)) = 'full' ) )
);
```

Write policies are **absent** on financial tables, and `INSERT/UPDATE/DELETE` is revoked from `anon` and `authenticated`.

### 4.5 Rules for privileged code (enforced in CI)

Every `SECURITY DEFINER` function **must**:
1. live in the `api` or `private` schema, with `SET search_path = ''` and fully qualified names;
2. have `REVOKE EXECUTE … FROM public`, plus explicit `GRANT` to exactly the roles that need it;
3. derive the actor from `auth.uid()` (or, for `service_role`-only functions, take `p_actor`, which **only** Edge Functions supply after verifying the JWT);
4. **assert** the actor's authority over every `group_id`, `member_id`, `expense_id` and `payment_id` it touches. Ownership is never inferred from a client-supplied ID; composite FKs are a second line of defence;
5. write an audit or ledger record for every state change.

Every **Edge Function** using the service role must verify the JWT with `supabase.auth.getClaims()`, ignore any actor identity in the body, scope every query by the verified group, and return sanitised errors (details go to Sentry).

CI checks: a SQL lint script fails on any `security definer` function missing `search_path` or a `REVOKE`. `supabase db lint` and Supabase security advisors must come back clean. A bundle scan fails if `service_role` or private-key patterns show up in `dist/`. pgTAP tests hit RLS directly as each role, independently of the frontend.

---

## 5. Routes

| Area | Routes | UX guard (RLS is the real guard) |
|---|---|---|
| Public | `/`, `/features`, `/how-it-works`, `/about`, `/contact`, `/request-group`, `/login/moderator`, `/login/member`, `/join/:token`, `/auth/set-password`, `/auth/reset` | — |
| Hub | `/me` (my groups, with a role badge each), `/me/profile` | signed in |
| Superadmin | `/admin`, `/admin/groups`, `/admin/groups/:groupId`, `/admin/requests`, `/admin/moderators`, `/admin/activity`, `/admin/security` (login monitoring), `/admin/settings` | superadmin + AAL2 |
| Moderator | `/manage/:groupId` + `/expenses`, `/expenses/new`, `/expenses/:id`, `/inbox`, `/members`, `/members/:id`, `/settlements`, `/periods`, `/reports`, `/activity`, `/analytics` (R2), `/design` (R2), `/integrations` (R2), `/settings` | moderator of `:groupId` |
| Member | `/group/:groupId` + `/expenses`, `/expenses/:id`, `/settle`, `/scan` (R2), `/reports`, `/activity`, `/profile` | member of `:groupId` |
| Shared | `/statement/:statementId` (printable) | can read that statement |

After login, a person with one membership goes straight to it, and a person with several lands on `/me`.

**As built (2026-12-18):** `/moderator/g/:groupId` (dashboard, `?month=YYYY-MM-01`, `?add=expense` opens the add form), `/moderator/g/:groupId/members`, `/history`, `/settings`, `/moderator/account`; members get the same screens read-only under `/me/g/:groupId/…` and `/me/account`. `homeFor()` sends superadmins to `/admin`, moderators to `/moderator`, members to `/me`. `/admin` shows the ordinary "page doesn't exist" screen to signed-out visitors and redirects signed-in non-admins to their own home; the public sign-in has only Member and Moderator tabs (the administrator signs in on the Moderator tab).

---

## 6. Allocation, Ledger & Settlement Logic

Location: `supabase/functions/_shared/` (pure TypeScript, no dependencies). The browser imports it through the `@shared/*` alias **for previews only**; `save-expense` uses it **canonically**.

### 6.1 One model, four presets

`total = Σ fixed + remainder`; the remainder is split across the pool by weight.

| Preset | fixed | pool | mode |
|---|---|---|---|
| Equal | — | all participants | shares, all weights = 1 |
| Ratio | — | all participants | percent or shares |
| Custom fixed | some | the rest | shares (default 1) |
| Hybrid | some | the rest | percent or shares |

### 6.2 Types

```ts
type Paise = bigint;
interface AllocationSpec {
  specVersion: 1;
  totalPaise: Paise;
  participants: MemberId[];                       // server re-resolves sortOrder & active status itself
  excluded: MemberId[];
  fixed: Record<MemberId, Paise>;
  pool: { mode: 'shares' | 'percent'; weights: Record<MemberId, string> }; // decimal strings: no float parsing
}
type AllocationLine = { memberId: MemberId; amountPaise: Paise; kind: 'fixed' | 'weighted'; weight?: string };
type AllocationResult =
  | { ok: true; lines: AllocationLine[]; warnings: AllocationWarning[] }
  | { ok: false; errors: AllocationError[] };      // all errors, field-addressable
```

Weights travel as decimal strings and are scaled to integers (`shares` ×10⁴, `percent` as basis points), so no IEEE-754 float is ever involved in money.

### 6.3 Validation

1. `0 < total ≤ cap` (default ₹10,00,000, configurable).
2. Participants are distinct, **active**, and belong to the group (the server resolves this; client values are ignored).
3. `fixed ∪ pool ∪ excluded` partitions the group's candidate set for this expense, with no overlaps (`UNASSIGNED_PARTICIPANT`, `DUPLICATE_ASSIGNMENT`).
4. Fixed amounts are ≥ 0, and `Σ fixed ≤ total` (`FIXED_EXCEEDS_TOTAL`), so the remainder is never negative.
5. `remainder > 0` requires a non-empty pool whose total weight is > 0 (`NO_POOL_FOR_REMAINDER`).
6. `remainder = 0` with a non-empty pool gives a **warning**; pool members get 0.
7. `percent` mode: integer basis points summing to exactly 10,000 (`PERCENT_NOT_100`). `shares` mode: each weight is > 0 with at most 4 decimal places.

### 6.4 Rounding policy: largest remainder (Hamilton), integers only

```
R = total − Σ fixed;   W = Σ wᵢ   (integer-scaled weights)
qᵢ = ⌊R·wᵢ / W⌋,   rᵢ = (R·wᵢ) mod W           -- exact integer numerator of the fractional part
leftover = R − Σ qᵢ                              -- 0 ≤ leftover < |pool|
order pool by: rᵢ desc, then sort_order asc, then member_id asc (byte order)
the first `leftover` members get qᵢ + 1; the rest get qᵢ
```

**Guarantees** (each one is a fast-check property test, run over 10⁵ random specs per CI run):

| Property | Statement |
|---|---|
| Exactness | Σ lines = total |
| Non-negativity | every line ≥ 0 |
| Quota | every pool amount ∈ {⌊R·wᵢ/W⌋, ⌈R·wᵢ/W⌉}; equivalently \|aᵢ·W − R·wᵢ\| < W |
| Determinism | the same spec gives the same lines regardless of key or array order |
| Exclusion | excluded and non-participants have no line |
| Fixed fidelity | every fixed member receives exactly their fixed amount |
| Order preservation (within one allocation) | wᵢ > wⱼ ⇒ aᵢ ≥ aⱼ. *Proof:* wᵢ > wⱼ ⇒ R·wᵢ/W > R·wⱼ/W. If the floors differ, ⌊·⌋ᵢ ≥ ⌊·⌋ⱼ + 1 ≥ aⱼ. If they are equal, then rᵢ > rⱼ strictly, so i is ranked ahead of j for the leftover paise. |
| Equal-weight fairness | equal weights ⇒ amounts differ by at most 1 paisa |

**Explicit non-guarantees.** These are documented in the code and the UI help text, and tests assert that they *can* happen, so nobody "fixes" them by accident:
- **Alabama paradox:** raising the total can lower one member's amount by 1 paisa.
- **Population paradox:** changing weights between two edits can move a member's amount against the direction of their own weight change, by 1 paisa.
- **Stability across edits:** two versions of an expense are allocated independently; the rounding of version n has no influence on version n + 1.

The amounts involved are at most 1 paisa per member per expense. They are acceptable because the stored lines, not a recomputation, are what the ledger records.

**Fixtures** (shared JSON in `_shared/allocation/fixtures.json`, so any future second implementation must pass the same file):

| Case | Input | Output (₹) |
|---|---|---|
| Equal | 1000 · A,B,C,D | 250 / 250 / 250 / 250 |
| Rounding | 1000 · A,B,C | 333.34 / 333.33 / 333.33 (tie → lowest sort_order) |
| Ratio | 1000 · 40/30/20/10 % | 400 / 300 / 200 / 100 |
| Fixed + equal | 1000 · A=300, B=200, pool C,D | 300 / 200 / 250 / 250 |
| Hybrid | 2000 · A=500, B=300, C 60 % D 40 % | 500 / 300 / 720 / 480 |
| Moderator excluded | 900 · Mod excluded, A,B,C | 300 / 300 / 300 |
| Fixed = total | 500 · A=500, pool B | 500 / 0 + warning |
| Error | 500 · A=400, B=200 | `FIXED_EXCEEDS_TOTAL` |

### 6.5 Server-side checks in `api.post_expense` (independent of the engine)

1. Actor is an active moderator of the group; group is active; period is open; version matches (`expectedVersion`), else `STALE_VERSION`.
2. Every member in the spec or lines is an active membership of *this* group (composite FKs + an explicit check).
3. Lines ↔ spec: fixed members' lines equal their spec amounts; the pool member set equals the spec pool; excluded members are absent.
4. Σ lines = total; every line ≥ 0.
5. **Rounding bound:** for each weighted line, `|aᵢ·W − R·wᵢ| < W` (cheap integer SQL), so any allocation the database accepts is a valid Hamilton-style rounding even if the edge function had a bug.
6. Writes the expense projection, `expense_versions` row, allocations, the reversal event (on edit) and the posting event, all in **one transaction**. Deferred triggers re-check Σ = 0 per event and Σ allocations = total at commit.

### 6.6 Payments & settlement accounting

**Balances.** `balance(m)` = Σ ledger entries of m. `opening(m, p)` = Σ entries in periods before p. `closing(m, p)` = opening + Σ entries in p. Carry-forward needs no extra entries, because balances are cumulative by construction.

**Who paid (product-owner rule).** The expense form has a required **"Paid by"** picker listing every active member, defaulting to the moderator entering it. The payer is credited the full amount and each participant is debited their share (§1.3 rule 2). The payer can be excluded from the split, for example when they bought something only for others. Changing the payer on an edit is a reversal plus a repost, so the credit moves to the new payer.

**Collector: default with manual override (product-owner rule).**
- Each group in `collector` mode has a **default collector** (`groups.collector_member_id`). The moderator can change it at any time. A change affects only *future suggestions*, never balances or past payments.
- When a payment is recorded or submitted, **"Paid to" is pre-filled with the default collector**. In peer-to-peer mode it is pre-filled with the member the payer owes most (`suggestPayment`). The amount is pre-filled with what the payer owes.
- The recipient can be **changed manually to any active member**. Whoever receives it, the ledger posts payer +X and recipient −X, so balances settle accordingly. The confirmation sheet shows the before/after balances (`previewPayment`). If someone pays a non-collector directly, the remaining suggestions recalculate from the new balances.
- Implemented and tested in `_shared/settlement` and `_shared/ledger` (see `scenarios.test.ts`).

**Payment lifecycle**

```
pending ──submit──► submitted ──confirm──► confirmed ──void(reason)──► voided
   │                    │                     (posts payment_confirmed)  (posts payment_reversed)
   └──────reject────────┴──► rejected
```

- A member creates a payment in `submitted` (they say they paid), with an optional, unverified UTR.
- A moderator can record and confirm in one step (cash, or a payment they witnessed).
- `confirm_payment(payment_id, idempotency_key)`: a repeat call returns the existing `confirm_event_id`. The state machine and `UNIQUE (group_id, idempotency_key)` make double confirmation impossible.
- **Correction** of a confirmed payment: void it with a reason (posting a reversal), then create a new payment with `corrects_payment_id` pointing at the original.
- **Partial payments:** any amount > 0 is allowed. A suggested transfer's progress is Σ confirmed payments linked to it: `open` → `partially_settled` → `settled`. Overpaying simply leaves the recipient owing the difference back; the ledger handles it with no special case.
- **Period of a payment:** `paid_on` decides the period, which must be open when the payment is confirmed. If that month is already closed, it posts to the current open period, and the original date is kept in the note.

**Suggested settlements** are always *advisory*. Before closing, they are generated live from current balances. At close they are snapshotted into `settlements` (with `plan_revision`) and into `period_closings.settlement_plan`.
- *Peer-to-peer:* repeatedly match the largest creditor with the largest debtor. That gives at most n − 1 transfers, and ties are broken by `sort_order` so the result is deterministic.
- *Collector:* each debtor pays the collector, and the collector pays each creditor.

### 6.7 Period lifecycle

```
open ──close──► closed(rev 1) ──reopen(reason; latest closed period only)──► open ──close──► closed(rev 2)
```

- **Close:** blocked while there are `submitted` payments or `open` reports linked to the period (the moderator can override with a reason). It writes a `period_closings` row with closing balances, period activity, the settlement plan, `last_event_seq` and a SHA-256 checksum of the canonical JSON. *Reproducibility:* recomputing from the ledger (events in periods ≤ p) always gives the same payload, and a nightly job checks the checksums and alerts on any mismatch.
- **Corrections after close (the preferred route):** post an `adjustment` event in the current open period, with `related_expense_id` and a reason. Closed statements stay exactly as issued, and the next statement shows the adjustment line.
- **Reopen (exceptional):** only the most recent closed period can be reopened, and a reason is required. The old closing row keeps its data and gets `reopened_*` set; the reopen is audited, and members are notified. Statements issued earlier remain readable and are marked "superseded" once a new revision is issued.
- **Member departure:** a membership can be deactivated only when its balance is 0. Otherwise the moderator either records the settling payments or posts a `write_off` (reason required). A write-off redistributes the departing member's balance across the remaining active members using the same allocation engine (equal by default), and the event still sums to zero. History, versions and statements keep the departed member's snapshotted name. A deactivated member loses app access, and the moderator can send their final statement by share or email.

---

## 7. Google Sheets Integration (Release 2)

**Credentials:** one platform service account. Its key lives in the Edge Function secret `GOOGLE_SA_JSON`. The moderator shares the spreadsheet with the service-account email and pastes the URL, and the server runs a test write before saving. No per-user OAuth tokens. If OAuth is ever added, the tokens go in Supabase Vault.

**Source of truth:** Postgres only. The sheet is a **reporting copy**. Each sync writes a banner row ("Reporting copy, generated by FairSplit. Edits here are overwritten. Sync <id> as of <time>, ledger #<seq>"), and the tabs are protected with warning-only protection.

```mermaid
flowchart TB
  C["pg_cron 'sheets_sync'<br/>default Mon & Thu 02:30 IST<br/>(cron text in platform_settings; superadmin RPC calls cron.alter_job)"] --> E["enqueue_sync_jobs()<br/>one per enabled group<br/>unique partial index blocks duplicates"]
  M["Moderator: Sync now / Retry"] --> R["api.request_sync(group)<br/>authz + 1 per 5 min"]
  E --> N["pg_net → sheets-sync-worker"]
  R --> N
  N --> W["claim: UPDATE … WHERE status='queued' AND run_after<=now()<br/>FOR UPDATE SKIP LOCKED → running, attempt++, heartbeat"]
  W --> D["dataset in ONE REPEATABLE READ snapshot<br/>+ ledger watermark (max seq)"]
  D --> G["Sheets v4: ensure tabs → batchClear → batchUpdate"]
  G -->|ok| S["succeeded · stats · last_success_* · consecutive_failures=0"]
  G -->|error| F["failed · error · backoff run_after = now + 2^attempt min"]
  F -->|attempt < max| N
  F -->|attempt = max| A["notify moderators + Sentry alert<br/>manual Retry button"]
  H["pg_cron every 10 min: running with stale heartbeat (>10 min) → failed (retryable)"] --> F
```

| Tab | Key | Contents |
|---|---|---|
| Group Info | — | name, code, mode, visibility, sync id, generated at, ledger watermark |
| Members | member_id | code, name, role, status, joined |
| Expenses | expense_id | period, date, title, category, amount, payer, method, version, deleted? |
| Allocations | expense_id + member_id | amount, kind, weight |
| Payments | payment_id | from, to, amount, paid on, method, status, UTR (unverified) |
| Ledger | event seq + member | event type, amount, reason, reverses |
| Settlements | settlement_id | period, revision, from, to, amount, settled, status |
| Monthly Summary | period + member | opening, paid, share, sent, received, adjustments, closing |
| Activity Log | audit id | last 2,000 entries |

The rewrite is deterministic and ordered by stable IDs, so two syncs at the same watermark produce identical sheets. That makes it idempotent and duplicate-free. The UI shows the last success time, the status, and a **stale warning** when the last success is more than 7 days old. The cost is about 3 API calls per group per sync. Upgrade path beyond about 50k rows: a keyed upsert.

---

## 8. Frontend Architecture

### 8.1 Folder structure

```
src/
  app/          router.tsx, providers.tsx, brand.ts, query-client.ts, error-boundary.tsx, sentry.ts
  components/
    ui/         Button, IconButton, Card, Sheet, Dialog, Input, MoneyInput, PinInput, Select, Segmented,
                Tabs, Avatar, Badge, Skeleton, EmptyState, Toast, DataList, StaleDataBanner
    layout/     AppShell, BottomNav, SideRail, TopBar, SafeArea, PageTransition, GroupSwitcher
    charts/     (R2) Recharts wrappers
  features/
    landing/    static hero + sections (R1); Hero3D, ScrollStory (R3)
    auth/       staff login, member login, join, guards, useSession, useMemberships
    hub/        /me
    superadmin/ groups, requests, moderators, security, settings
    members/    list, detail, invite + QR, profile history, deactivate/write-off
    expenses/   list, filters, ExpenseForm, AllocationEditor, AllocationPreview, version history
    periods/    close / reopen / adjustments
    settlements/ balances, plan, payments, UPI pay sheet
    reports/    member report sheet, moderator queue
    activity/   timeline (from group_activity_feed)
    statements/ StatementDocument (one component → preview, PNG, print/PDF, text), share actions
    submissions/ (R2) scanner, inbox
    design/     (R2) theme, dashboard layout, bill template editors
    integrations/ (R2) Sheets
  hooks/        useMediaQuery, useReducedMotion, useOnline, useShare, useCamera
  lib/          money.ts, dates.ts (IST periods), upi.ts, share.ts, idempotency.ts
  services/     supabase.ts (typed client), api/* (per feature: queries, RPC calls, edge calls)
  types/        database.types.ts (generated), domain.ts
  styles/       tokens.css, globals.css
supabase/
  migrations/   timestamped SQL
  functions/    _shared/{allocation, settlement, auth, cors, errors, google},
                save-expense, member-invite, member-login, admin-invite-moderator, send-email, sheets-sync-worker
  tests/        pgTAP (RLS per role × table, RPC authz, ledger invariants, append-only)
scripts/        lint-definer-functions.ts, scan-bundle-secrets.ts
.github/workflows/  ci.yml (typecheck, lint, unit, pgTAP via supabase start, Playwright, bundle scan)
```

**Components never compute money.** Financial logic lives only in `_shared/` and the database.

### 8.2 Stack

| Area | Choice |
|---|---|
| Frontend | React + Vite + TypeScript (strict) |
| Styling | Tailwind CSS with CSS-variable design tokens |
| Server state | TanStack Query (+ persisted cache, read-only) |
| UI state | Zustand |
| Forms | React Hook Form + Zod |
| Motion | Framer Motion (app); GSAP + ScrollTrigger (landing, R3) |
| 3D | Three.js + React Three Fiber (landing, R3) |
| Charts | Recharts (R2) |
| Backend | Supabase: Postgres, Auth, Storage, Realtime, Edge Functions, pg_cron, pg_net |
| Email | Google Apps Script web app (MailApp) behind the `send-email` Edge Function and an outbox table (§9.1) |
| Testing | Vitest + fast-check, Playwright, pgTAP |
| Monitoring | Sentry (browser + Edge Functions; PII scrubbing on) |
| CI/CD | GitHub Actions; frontend on Vercel or Cloudflare Pages (decision §12) |

A modular monolith on Supabase; no microservices.

### 8.3 Offline & freshness

- **Reads:** the persisted TanStack Query cache (IndexedDB) shows recently viewed months offline. Every financial screen shows a `StaleDataBanner` ("Offline · showing data from 2 h ago") when the data came from the cache or is older than 5 minutes. Balances read from cache are labelled "as of {time}" and are never presented as current.
- **Writes:** every mutation uses `networkMode: 'online'`. Offline, financial actions (pay, submit payment, any moderator write) are disabled with an explanation. **Nothing financial is queued for replay.** The idempotency key protects against double submission on flaky networks while online.
- **Service worker:** caches the app shell and static assets only. API responses are not cached in the SW (TanStack's persister owns data caching, so there is one cache to reason about).

### 8.4 Design-system direction

A single variable sans with tabular figures. A neutral-first palette with one group accent, and semantic `--owe`, `--receive` and `--pending` colours. Glass is used only on floating chrome. A mobile bottom nav with a primary action in the thumb zone and hit targets of at least 44 px. Motion of 150–250 ms that respects reduced-motion. Full detail is a Release 1 milestone (M0).

---

## 9. Sharing, Email, Payments, OCR

- **Statements:** `api.issue_statement(period, member?)` writes an immutable `statements` row (payload + hash + watermark). Text, PNG, print/PDF and email all render from that payload.
- **Copy as text:** a WhatsApp-friendly plain-text summary, truncated at 4,096 characters with a link to the full statement.
- **PNG / PDF:** `html-to-image` at 2–3× pixel ratio with self-hosted fonts. PDF uses a print stylesheet and `window.print()`, with a jsPDF image fallback where printing is unreliable.
- **WhatsApp:** the Web Share API with files (`navigator.canShare({ files })`) shares the PNG through the native sheet. The fallback is `https://wa.me/?text=` with text and a link. Images are never promised through the URL.
- **Email (R1: invites and statements):** queued in `email_outbox` and delivered by the `send-email` Edge Function through Google Apps Script (§9.1). Recipients are limited to verified contact emails in the same group. Rate limits: members get 3 statement requests a day; moderators get 1 send per member per period per hour.
- **UPI:** `upi://pay?pa=…&pn=…&am=250.00&cu=INR&tn=…` (URL-encoded), app-specific buttons where they are verified to work, **plus** copy UPI ID, **plus** the payee's QR code, **plus** "I've paid" (→ `submitted`). A UTR is display-only and is never treated as proof. A per-app, per-OS compatibility table is filled in from real-device tests before R1 ships, and the UI only offers buttons that tested OK.
- **OCR (R2, modular):** R2 starts with capture and upload to submissions. An `ocr` Edge Function interface is defined, and the provider is decided later.

### 9.1 Email through Google Apps Script (product-owner decision)

```mermaid
sequenceDiagram
  participant App as RPC / Auth hook
  participant OB as email_outbox (Postgres)
  participant EF as Edge: send-email
  participant GAS as Apps Script web app
  participant G as Gmail (MailApp)
  App->>OB: insert {id, to, template, data, idempotency_key}
  OB-->>EF: pg_net trigger + pg_cron sweep every 5 min
  EF->>EF: render HTML from template (server-side)
  EF->>GAS: POST {payload, ts, sig = HMAC-SHA256(secret, ts + '.' + payload)} (Apps Script can't read request headers, so the signature travels in the body)
  GAS->>GAS: verify signature (constant time), reject if ts older than 5 min, skip ids already sent (CacheService)
  GAS->>G: MailApp.sendEmail({to, subject, htmlBody, name: 'FairSplit'})
  GAS-->>EF: {ok, remainingQuota}
  EF->>OB: mark sent | failed (retry with backoff) | deferred (quota exhausted → next day)
```

- **Deployment:** the Apps Script is deployed as a web app that runs as the owner's Google account. Its access setting is "Anyone", which is needed for server-to-server calls, so **the HMAC signature is the authentication**. The shared secret lives in Apps Script *Script Properties* and in Supabase Edge Function secrets, never in the frontend or the repo. The script source will live in `integrations/apps-script/` so it is versioned.
- **Auth emails:** Supabase Auth's *Send Email Hook* (HTTP) points at `send-email`. The function verifies the hook's signature, then renders and queues the invite or reset email, so moderator invites and password resets go through the same relay.
- **Quota (important):** MailApp allows about **100 recipients a day on a personal Gmail account** and about 1,500 on Google Workspace. The outbox enforces a daily budget that sends auth emails first, then moderator sends, then member-requested statements. Anything over the budget is deferred to the next day and shown as "Queued" in the UI, never silently dropped. If groups outgrow this, only `send-email`'s transport changes (e.g. to Resend); templates and the outbox stay.
- **Sender:** mail comes from the owner's Gmail address with the display name "FairSplit", and replies go to that inbox. A custom domain sender requires Workspace or a transactional provider later.
- **Built so far (2026-12-18):** the relay script is in `integrations/apps-script/` (with set-up steps), and the `request-group` Edge Function uses it to email new group requests to the script owner's own inbox (`to: 'owner'`), so the owner's address is stored nowhere else. Until the owner deploys the script and sets `APPS_SCRIPT_URL` and `APPS_SCRIPT_SECRET`, requests are saved and the email waits in `email_outbox` as `queued`.
- **Mail worker (migration `20261218000003`):** database functions only queue rows in `email_outbox` (`private.enqueue_email`). The shared worker `supabase/functions/_mail/mail.ts` claims rows with `service_claim_emails` (`FOR UPDATE SKIP LOCKED`), renders the template, posts it to the relay and records the result with `service_finish_email`. Failures back off (1, 4, 9, 16 min) and stop after 5 attempts. `request-group` and `admin-actions` flush after each action, and the admin console's Email page can flush on demand, so mail queued before the relay was connected goes out once it is.
- **Templates:** `group_request` (to the owner, Reply-To the requester), `request_update` (needs info or declined, with the admin's note), `request_approved` (only when the requester isn't the moderator), `moderator_invite`, and `member_invite` (migration `20261218000006`). Wording and design live in `supabase/functions/_mail/templates.ts`: pure, table-based HTML with inline styles (plus a plain-text part), unit-tested, and previewed locally with `npm run email:preview` (writes `email-previews/`). The worker signs an ASCII-only payload (non-ASCII is `\uXXXX`-escaped) so the relay's HMAC matches regardless of charset. Older unsent invites for a group are superseded by a newer one (migration `20261218000005`).
- **Moderator accounts:** `admin-actions` (`verify_jwt` on, re-checks `my_staff_status` with the caller's token) creates the group through `admin_create_group`, then creates or finds the moderator's auth account (unusable random password) and links it with `service_link_moderator`. The invite's temporary password is generated **at send time**, set with the Admin API, recorded as the initial hash (`service_mark_temporary_password`) and written only into the email, never stored. Resending an invite issues a new one. Superadmin accounts never get one. `complete_password_change` marks the moderator `active`. `moderator_overview()` returns only the moderator's own groups and never the admin note, the original request or the audit log.
- **Staff routing:** one sign-in form for moderators and admins. After sign-in, superadmins go to `/admin` and moderators to `/moderator`. An account that is both can switch workspace, and "Switch account" signs out and reopens the staff sign-in.
- **Staff inactivity timeout:** after 5 minutes without input (pointer, key, wheel or touch), a 1-minute countdown dialog offers "Stay signed in" or "Sign out now", and at zero the session is signed out (`IdleSignOut`, mounted app-wide). The last-activity time is kept in localStorage, so all tabs share one clock and a tab reopened after more than 6 minutes signs out at once. Leaving a staff page doesn't sign anyone out: the home page offers "Go to dashboard" while a session exists.
- **Mail outcomes (migration `20261218000004`):** `not_configured` from the relay (script secret missing) doesn't use up a retry, and mail about a deleted request stops at once.
- **Bonus for R2:** the same Apps Script project can own the Google Sheets sync (writing to sheets in the owner's Drive), which avoids a separate service account. This will be decided when R2 starts.

---

## 10. Security Considerations

| Threat | Mitigation |
|---|---|
| Cross-group access through guessed or leaked IDs | RLS membership checks; composite FKs; RPCs assert authority over every ID they touch |
| PIN brute force (including parallel requests) | Argon2id; pessimistic attempt reservation under a row lock; progressive lockout; per-IP throttle; Turnstile; generic errors with similar timing; monitoring |
| Privilege escalation | No direct writes to `group_members`, `platform_roles` or financial tables; roles live in tables, not JWT `user_metadata`; `update_my_profile` whitelists fields |
| Browser bypassing the engine | `api.post_expense` is executable by `service_role` only; RPC checks invariants, spec↔lines agreement and the rounding bound |
| Edge Function bugs corrupting money | DB invariants: Σ = 0 per event, Σ allocations = total, open-period check, composite FKs, append-only triggers |
| Replay / double-submit | Idempotency keys + payment state machine + version checks |
| History tampering | Append-only ledger, versions, statements and closings; statement hashes; nightly checksum verification |
| Service-role / Google key exposure | Secrets only in Edge Function secrets; CI bundle scan |
| Definer-function misuse | §4.5 rules, CI lint, advisors, pgTAP |
| Malicious uploads | MIME allow-list, size cap, re-encode, no SVG, short-lived signed URLs |
| XSS via customisation text | Rendered as text only; colours validated as hex; logos only from our bucket; strict CSP |
| Email abuse | Verified same-group recipients only; rate limits |
| Fake "paid" claims | submitted ≠ confirmed; UTR unverified |
| Superadmin takeover | Mandatory TOTP and AAL2 checks; no UI path to grant superadmin; read-only finances; everything audited |
| Duplicate identities | Join-flow design; R2 audited merge tool |
| Data protection (DPDP Act 2023) | Minimal PII; documented export and purge procedure for archived groups; Sentry PII scrubbing |

---

## 11. Roadmap

### Release 1: Functional financial MVP

The aim is a group that can run a real month end to end, from invite to closed period, with balances that provably add up.

| Milestone | Scope | Exit criteria |
|---|---|---|
| **M0 Foundation** | Vite + TS strict + Tailwind, ESLint/Prettier, Vitest, Playwright, Sentry, GitHub Actions CI; lean design system (tokens, core UI, AppShell, bottom sheet, skeleton, empty state, error boundary) | CI green; gallery checked at 360 px and 1440 px, light and dark; no serious axe issues |
| **M1 Engines** | `_shared/allocation`, `_shared/settlement`, `lib/money`, ledger maths helpers; fixtures + property tests | All §6.4 properties pass 10⁵ cases; 100% branch coverage |
| **M2 Schema & security** | Migrations §3; RLS; append-only and invariant triggers; definer lint; pgTAP | pgTAP for every role × table and every invariant; advisors clean |
| **M3 Auth & groups** | Staff auth + superadmin MFA; superadmin creates groups and assigns moderators; member invite (link + QR) → PIN; member login; `/me` hub | E2E: superadmin → moderator → member, one person in two groups with different roles; lockout under parallel attempts |
| **M4 Expenses & periods** | `save-expense` edge function + `api.post_expense`; expense CRUD with live preview, version history; close / reopen / adjustments | E2E: edit and delete keep the ledger at Σ = 0; closing checksum reproducible |
| **M5 Payments & settlements** | Submit / confirm / reject / void / correct; partial payments; settlement plans (both modes); UPI pay sheet; write-off and departure | A month simulation matches a hand-computed spreadsheet to the paisa |
| **M6 Member portal** | Home, expenses, settle, reports, activity, profile (with email verification); visibility modes | Real Android + iPhone pass; UPI compatibility table recorded |
| **M7 Statements, reports, audit** | Issue statements; text / PNG / print / share; dispute workflow; activity timeline; minimal public site (static landing, logins, group request form + email) | Statement hash verification; exports checked on Safari, Chrome and Android Chrome |
| **M8 Hardening & deploy** | Security review, CSP, rate-limit review, RLS query performance check, backups and PITR, runbook, deployment docs | Checklist signed off; production deploy |

### Release 2: Extended experience
Google Sheets sync · bill scanner + OCR · statement and bill template customisation · themes and dashboard layouts · budgets and analytics (Recharts) · push notifications and settlement reminders · PWA install and offline polish · moderator MFA encouragement · identity merge tool · verified email / passkey login for members.

### Release 3: Visual excellence
R3F 3D hero · GSAP scroll storytelling · advanced motion · deeper dashboard personalisation · further integrations.

### Progress tracker
- [x] Architecture Draft v1
- [x] Senior review incorporated → Draft v2
- [x] Product-owner approval of v2 (2026-12-18)
- [x] Supabase project created in Mumbai (§12 item 6); frontend host still open
- [x] Release 1 / M0 Foundation: tooling, CI workflow, lean design system, app shell, gallery (see docs/DESIGN.md)
- [x] Release 1 / M1 Engines: allocation, ledger, settlement (payer credit; collector default + manual override), money parsing. 100% coverage; 100k-case property tests
- [x] First slice of M2/M3 on the Mumbai project (migration `20261218000001_platform_and_requests.sql`): `platform_roles`, `group_creation_requests`, `email_outbox`, `audit.logs`, staff RPCs (`my_staff_status`, `complete_password_change`, `review_group_request`). Public group-request form → `request-group` Edge Function (validation, honeypot, per-IP and global limits). Superadmin `admin314` seeded once by SQL (not in the repo) with a temporary password that the database forces to be changed; `/admin` lists and reviews requests. **Deviation to resolve in M3:** superadmin TOTP/AAL2 (§4.2) is not enforced yet, and these RPCs live in `public` until the `api` schema is exposed.
- [x] Public sample group at `/demo` (amounts from the engines, live equal-split calculator, clearly labelled as a sample)
- [x] Landing page, pulled forward from M7: scroll-driven 3D café scene (lazy-loaded three.js) and a floating sign-in panel. The worked example's amounts come from the M1 engines. Sign-in forms validate; real sign-in is wired in M3
- [x] Expenses, members and profiles (migration `20261218000006_expenses_members_profiles.sql`, `group-actions` Edge Function): `expenses` (+ payers, shares, append-only `expense_versions`), `group_months` (closed = archived, read-only), `profiles` (name, preset avatar `av01`–`av16`), default payer. Splits: equal / shares / percent / exact amounts with the rest shared; the server recomputes every share with the same largest-remainder rule as the engine (`private.write_shares`), the browser only previews. Edits use optimistic versions. Moderator dashboard with month picker, summary, per-person table, categories and suggested transfers; member workspace; shared Account page (profile, avatar, username, password with current-password check). **Deviation:** balances are computed from current expenses (with immutable version snapshots); the append-only ledger (§3.5) arrives with payments in M5. Usernames, username sign-in and "keep me signed in" in migration `20261218000007_usernames.sql` and the `sign-in` Edge Function.
- [x] Roles, collector UPI, bills with UPI QR and public bill links, username + MPIN sign-in, two-step resets and admin group deletion (migrations `20261218000008_roles_bills_mpin.sql`, `…09_fix_upi_pattern.sql`, `…10_keep_pin_username.sql`; `_auth/accounts.ts`). Payments are recorded from migration `20261218000011_settlements.sql` (below).
- [x] Settlements, ledger and payments (migration `20261218000011_settlements.sql`): `public.settlements` records money one member paid another (usually the collector). Only a moderator records one, by hand, with the month it settles, date, method (UPI, cash, bank, other) and an optional reference. Opening a UPI app or scanning a bill's code never records anything. Payments are never edited or deleted, only cancelled with a reason (`void_settlement`), and both actions are audited. `record_settlement` refuses closed months, future dates, the same person twice and people outside the group. Balances (`private.member_balances`, now with `sent`, `received` and a `before_month` opening balance), `my_groups`, the deactivation check, `group_dashboard` (per-member opening, share, paid, sent, received; the month's payments, for members only their own) and bills (previous balance, payments made or received) all include payments. Screens: the dashboard has an Overview (spending-by-day and left-to-pay charts, expenses with edit buttons, a short ledger book with "Settle bills", who pays whom) and a Member view (share, previous due, paid, due per member, with their bill). Moderators also get **Monthly ledger** (every expense against every member: typing a share fixes it and re-splits the rest of that expense among the others in their ratio, `resplitWithFixed`, saved through `save_expense`; bills with QR and "Settle" per member) and **Payments** (expense payments and recorded credits, with cancel). Phones: moderators see Dashboard, Members, +, Payments, More; members see Dashboard, Bills, Profile. On wide screens the sidebar's profile button opens a menu with the profile, theme, switch account and sign out.
- [x] Alerts, member list, account sign-in options and statements (migration `20261218000012_alerts_directory_account.sql`, Edge Function `account-actions`):
  - **Asking to be paid back.** A member asks with `request_reimbursement`: amount, what for, date (within 120 days) and an optional message. The request reaches the group's moderators only as an alert in the bell. A moderator either adds it as an expense paid by that member, which opens the expense form already filled in and then calls `resolve_reimbursement(…,'added')`, or declines it with a reason. The member gets an alert either way.
  - **Alerts.** `my_notifications` returns the latest 15 alerts and the unread count. Older alerts stay stored but are not shown. `mark_notifications_read` marks them read.
  - **Admin activity.** The admin overview shows the latest 15 activities. The audit log keeps everything.
  - **Members tab for members.** `group_directory` returns each person's name, avatar and role. Phone and email come back only when that person turned on sharing with `update_my_contact`.
  - **Account.** Members and moderators can have an MPIN and a password and sign in with either.
    - `account-actions` (`set_pin`, `set_password`, `email_start`, `email_confirm`) identifies the caller from their session and asks for the current password or MPIN first (`verifyCaller`).
    - Password strength is checked on the server.
    - A new email address is confirmed with a 6-digit code sent through the `email_verify` template.
    - `username_status` checks whether a username is taken before the Save button is enabled. `set_username` still enforces uniqueness on its own.
  - **Statements.** Bills are statements with:
    - A header band with the Due amount and period, and four tiles.
    - A pay slip whose UPI QR has the due amount filled in for the collector's UPI ID.
    - A Date / Description / Total bill / Your share table and the month's payments.
    - Corner buttons: copy image, download, share on WhatsApp, copy text, copy link.

    The bill and Settle windows step to the previous or next person. The moderator's "Member view" shows exactly the member's dashboard, worded as that member sees it, with the member's own buttons turned off.
- [x] Generated bills, alert history, email resume and ledger redesign (migration `20261218000013_generated_bills.sql`, `account-actions` v2):
  - **Generated bills.** A moderator presses **Generate bills** (dashboard, ledger and the draft bill) to run `generate_bills(group, month)`.
    - It saves a snapshot per member in `published_bills` and records the run in `bill_runs`.
    - Every other member gets a `bill_ready` alert ("Your bill for December 2026 is ready"; "Updated bill for …" after a re-run).
    - Future months are refused, and each run is audited.
    - Members only read generated bills through `published_bill(member, month)`. It returns `current`, `previous` (the latest earlier generated bill) or `none`. For `none` the app shows a "Bill not generated yet" toast, so nobody pays an unpublished amount.
    - Payments recorded after a run are applied when the bill is read, so the amount due stays correct.
    - `member_bill` (the live draft) is moderator-only. `bill_run_status` tells the moderator when bills were last generated and whether the month's expenses or payments changed since.
    - Share links need a generated bill, and `public_bill` serves only the generated one.
  - **Balance wording.** A negative closing balance is money to get back, not "Settled" (`balanceStatus`, `BalanceFigure`). It appears in the ledger, Settle, the charts and the bill.
  - **Alerts.** `my_notifications` returns every unread alert and read alerts from the last 7 days. The bell opens on unread only; "See all alerts" adds the read ones. Opening the bell no longer marks alerts read: they're marked one by one, all at once, or by "View bill".
  - **Email change.** `my_account` returns the pending email, so the code step comes back after a reload. `email_resend` sends a new code (with a 45 s wait), and `cancel_email_change` drops the request.
  - **Account page.** A summary card, then Profile, Sign-in, Security, Contact and Session sections. Section chips on phones, a sticky section list on wide screens.
  - **Monthly ledger.** Members are a sticky first column and expenses scroll sideways. Tapping a share opens the share editor:
    - Change the split ratio, fix an amount, or leave the member out.
    - A fixed amount is taken off first, and the rest is split by the others' ratios (`resplitWithFixed`). The editor previews the result before saving.
  - **Charts and theme.** The spending chart is an interactive donut (by expense or by person) with the day columns as a third view. The dark theme is a new navy "Midnight" palette, contrast-checked, with categorical chart tokens `--cat-1…7`.
- [x] Group rename, refunds, split editor and sticker avatars (migrations `20261219000014_group_rename_payee.sql`, `…15_sticker_avatars.sql`):
  - **Rename.** `rename_group` lets a group's moderators rename it (2–60 characters, audited). There's a pencil beside the name on the dashboard and in settings.
  - **Payee name.** The UPI payee name is no longer typed in. A trigger keeps `collector_payee_name` set to "<group name> FairSplit".
  - **Refunds.** Settle records either "<member> paid" or "<member> was paid back". A refund is a settlement from the collector (or a moderator) to the member, so it brings a "to get back" balance to zero. The ledger shows "Pay back" for those members.
  - **Split editor.** Tapping a ledger share opens the whole split. Each member is set to a ratio, a fixed amount or out, all at once (`splitFromEntries`): fixed amounts come off first, and the rest is split by ratio. Ratios from the database ("1.0000") are cleaned to "1" when parsed.
  - **Layout.**
    - The dashboard has a glance strip (spent, still due, to pay back, payments recorded) and named sections: Spend Analyzer, Collection Tracker, Expense Log and Ledger Book. "Who pays whom" is gone.
    - Group settings is sectioned like Account.
    - On wide screens the sidebar collapses to an icon rail with tooltips; the choice is remembered on the device.
    - With a mouse, dropdowns are a styled listbox; phones keep the native picker.
  - **Avatars.**
    - 20 sticker characters (`st01`…`st20`) are drawn as SVG.
    - Any image in `src/assets/avatars/` becomes a "Pack" avatar, stored as `pk-<file name>`.
    - `profiles.avatar_id` and `update_my_profile` accept all three kinds.
- [x] Bill alerts once, member dashboard, members and menus (migration `20261219000016_bill_alert_once.sql`):
  - **Bill alerts.** When bills are generated again, a member whose bill alert for that month is still unread keeps that one alert: it is reworded and moved to the top. Someone who already read the last alert gets a new one.
  - **Member dashboard.** A balance card shows the amount, what to do next and a "How it adds up" sum (earlier months + share − paid − payments). Below it: group figures, your expenses and the Spend Analyzer, which lays itself out by the card's width (container query).
  - **Members.**
    - Moderators see summary tiles, filter chips (owe money, to pay back, no sign-in), search, and a card per person with Manage and Bill.
    - Members see people grouped by role, with Call and Email buttons for those who share contact details.
  - **Menus.** The sidebar is grouped into sections (Group, Money, Manage, You); the icon rail separates them with rules. On phones the tab bar floats with every label shown, and "More" opens a grid of tiles.
  - **Footer.** "Created by" appears at the foot of the app, demo, public bill and landing pages (`SiteCredit`). Set `VITE_CREATOR_GITHUB` to link a GitHub profile.
- [x] **Google Sheets backup and restore** (migration `20261219000017_sheet_backup.sql`, Edge Function `sheet-sync`, relay v4)
  - **Linking.** A moderator shares a new, empty Google Sheet with the relay's Google account and pastes its link in Group settings → Backup to Google Sheets. The relay must be able to open it; one sheet per group (unique). The relay writes only into a sheet that is empty or already holds that group's backup (About → Group ID), so nobody can overwrite another sheet the relay account can open.
  - **Tabs.** About, Members, Expenses, Paid by, Shares (Fixed amount or Ratio), Payments (Active/Voided), Closed months, and Totals (read-only). All cells are text; values that start like a formula get a leading apostrophe. Pure build/parse logic: `supabase/functions/_shared/sheetBackup.ts`.
  - **Automatic backups.** The Apps Script `scheduledSync` trigger runs every Sunday and Wednesday at about 3 am IST and posts an HMAC-signed request to `sheet-sync` (verify_jwt off; the signature is checked). It backs up every linked group (25 per run, longest-waiting first) and records the run in `private.sheet_sync_runs`. Those requests also keep the free Supabase project from pausing.
  - **Restore.** `restore_group_backup` (moderator, typed group code) checks every row first and changes nothing if any row is wrong. Expenses are upserted by ID, rebuilding shares through `write_shares` from the Fixed/Ratio rows, with a new `edited` version only when something changed. Live expenses missing from the sheet are soft-deleted with a `deleted` version. Payments are upserted, and those missing from the sheet are voided (never deleted). Closed months follow the sheet; missing members are added as plain members. Roles, sign-ins, contacts, the collector and the UPI ID are never restored. A safety copy (`private.group_restore_snapshots`, last 5 per group) is taken first, and the restore is audited as `group_restored`.
- [x] **Remember me (browser-based)**: the sign-in switch saves only `{kind, username, method}` in localStorage (`src/services/rememberedLogin.ts`). The next visit fills in the username and greets "Welcome back", and "Not you?" forgets it. No password, MPIN or token is ever stored for this. Turning the switch on also skips the 5-minute inactivity sign-out, as before.
- [x] **Animated sign-in**: `SignInEmblem` is a ₹ coin in four coloured quarters. It reacts to typing, signing in (busy), an error (shake) and success (the pieces join and a tick is drawn), and it respects reduced motion. The greeting changes with the time of day, and the PIN and password fields cross-fade.
- [x] **Landing page in light and dark**: the page follows the site theme and has a toggle in the header. The 3D café has a daytime palette with sky, sun and a 4:20 pm receipt. The story is told through named friends: Ananya pays, Rohan only has a cold coffee, and Kabir and Meera share the food.
- [x] **Avatars only from `src/assets/avatars/`**: the built-in people and sticker sets were removed. Older `av-`/`st-` choices now show initials.
- [x] **Landing navbar and sign-in redesign**: the landing header is a floating frosted bar with the coin mark, centred links (How it works, sample group, Request a group), the theme switch and a glossy Sign in button. It firms up with a border and shadow on scroll. The sign-in form is centred. Member/Moderator is a glossy 3D switch (`RoleSwitch`, built on native radios) and the Sign in button is glossy too (`gloss-accent`, `gloss-track` and `press-3d` utilities in `globals.css`). While signing in, the button shows a shimmer and the coin glow swells. Mistakes shake the fields. On success, coins burst out and two rings ripple from the coin.
- [x] **Members don't see who paid** (migration `20261219000018_member_payer_privacy.sql`): `group_dashboard` sends a member only their own payer rows and their own month-activity row. Moderators still get everything. On a member's dashboard each expense shows its cost, the split and their share, plus "You paid ₹…" only where they paid. The member summary shows previous month due (a refund is shown as −), current month share, due or refund (coloured) and people in the group. The Spend Analyzer now shows expenses only; the People and Days views were removed.
- [x] **Moderator-only avatars** (migration `20261219000019_moderator_avatars.sql`): images in `src/assets/avatars/moderators/` become `pm-<name>` ids, offered in the picker only to moderators and the superadmin. `update_my_profile` refuses a `pm-` id for anyone else, and a trigger on `group_members` clears it when someone stops being a moderator in every group. Once chosen, the avatar shows beside the moderator's name for everyone.
- [x] **Members see only their own part** (migration `20261219000020_member_share_privacy.sql`): for a member, `group_dashboard` returns only their own share row per expense (plus `share_count`), only their own balance, and no `split_spec`. The expense sheet shows members "Split equally between N people" and their share. The Members page shows them their own balance only, without the group-wide money tiles or the owe/refund filters.
  - Change history too (migration `20261219000021_member_history_privacy.sql`): `expense_history` gives members each version's title, amount, date, category, notes and split method, plus only their own payer and share lines, with no `split_spec`. In a moderator's Member view, the expense sheet shows the previewed member's view (`viewAs`), with editing off.
- [x] **Landing navbar and footer polish**: the navbar is a three-part grid with the logo, truly centred links and Sign in. Below desktop width the links move into a menu (Escape or a click outside closes it). The footer shares the navbar's width and inset, with Get started, Legal and Appearance columns, and a bottom bar with the copyright on the left and the credit on the right (`SiteCredit inline`).
- [x] **Legal pages and sitemap**: `/privacy`, `/terms` and `/sitemap` (`src/features/legal/`), linked from the landing footer's Legal column. The build writes `robots.txt`, which keeps crawlers out of signed-in areas and bill links, and writes `sitemap.xml` when `VITE_SITE_URL` is set. Public pages are listed once in `src/app/publicPages.ts`.
  - **No Google keys anywhere.** The relay runs as its owner's account. The relay code (`_mail/relay.ts`) is shared by the mail worker and sheet backups.
- [x] **Spinning coin logo**: `CoinMark` (`src/components/ui/CoinMark.tsx`) turns once on hover or focus of its link, in the landing header, the footer and the signed-in shell. On phones and tablets the footer's theme switch shows icons only.
- [x] **Sample group as a moderator workspace** (`/demo`): Dashboard, Expenses, Members and Payments only (no history, account or group settings). State is in memory (`src/features/demo/demoState.ts`, a reducer). Every amount comes from the shared allocation and settlement engines, and the state is shaped into a `Dashboard`, so the real Spend Analyzer, Collection Tracker and expense list draw it. Visitors can add an expense (equal split with a live preview), delete one, add a member, and record or void a payment. `/demo/settle` redirects to Payments. Nothing is saved.
- [x] **Phone overflow fix**: the visually hidden data tables in the charts and the admin traffic chart now sit inside an `sr-only` wrapper. A bare `sr-only` table still takes its full width and made the page about 60 px wider than a 360 px phone.
- [x] **Bill actions redesign** (`src/features/bills/BillWorkspace.tsx`, `BillActions.tsx`):
  - The statement's corner holds only Copy PNG and Download PNG.
  - A panel beside the statement (above it on phones, via a container query) shows the amount and three buttons: **Pay now**, **Share image** (the PNG plus the bill link) and **Copy text** (the text plus the bill link).
  - Pay now opens the bill's UPI link, the same one in the QR code, only for the person the bill is for. It never marks anything paid. For a refund, a settled bill or a collector without a UPI ID, it shows a floating alert instead. Moderators looking at someone else's bill don't get Pay now.
  - The sample group's Members page has View bill. Its bill is built in memory by `demoBill()`, so local changes show up, and Pay now explains instead of paying.
- [x] **Admin console redesign** (`src/features/admin/ui.tsx` holds the shared `AdminHeader`, `Panel`, `KpiStrip`, `ActivityTimeline` and `AttentionRow`):
  - Overview: headline figures, the traffic chart, and a **Needs attention** list built from real data (requests to review, failing email, active groups with no moderator or an unaccepted invite, suspended groups), each linking to the right page. Top pages, devices and referrers are merged into one Audience card. The activity log is a timeline in plain words.
  - Groups: filter chips with counts (All, Active, Needs a moderator, Suspended, Archived), kept in `?filter=` so the Overview can link to them. Desktop shows a table and phones show cards.
  - Group detail: a summary card with moderator, members, settlement mode and creation date, and action buttons sized for phones. On phones, Reset sign-in becomes an icon button, so rows no longer overflow.
  - Requests and Email use the same header, figures and panels.
  - Every action and server check is unchanged.
- [ ] Release 1: M2 … M8
- [ ] Release 2
- [ ] Release 3

---

## 12. Product Decisions

| # | Decision | Status |
|---|---|---|
| 1 | Settlement mode | **Adopted:** per group; default `peer_to_peer`. |
| 2 | Billing periods | **Adopted:** monthly close; cumulative ledger carry-forward; adjustments preferred over reopening. |
| 3 | Share visibility | **Adopted:** three modes per group; default `full`. |
| 4 | Identity | **Adopted:** one global identity, many memberships. |
| 5 | Superadmin access | **Adopted:** read-only finances, audited. |
| 6 | Infrastructure | **Partly decided:** Supabase project **FairSplit** (`whklrgspjvskdxmzfono`, region `ap-south-1` Mumbai, created 2026-12-18; replaces the paused Tokyo project Bill_Splitter). Email via **Google Apps Script** (§9.1). Work stays local, with no commits or GitHub repository for now. Still open: the frontend host. |
| 7 | Moderator management | **Adopted:** multiple moderators allowed, at least one per active group (DB-enforced); superadmin assigns and revokes; transfer = assign new, then revoke old. |
| 8 | Member departure | **Adopted:** zero balance required, or settle via payments, or a reasoned `write_off` redistribution; history preserved; access ends at deactivation. |
