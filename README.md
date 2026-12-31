<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/banner-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/banner-light.svg" />
  <img alt="Qyberon — API Contract, Breaking-Change Detection & Compatibility Platform" src="./docs/banner-dark.svg" width="100%" />
</picture>

<br /><br />

[![CI](https://github.com/Sharaf-Ahmed-Dev/Qyberon/actions/workflows/ci.yml/badge.svg)](https://github.com/Sharaf-Ahmed-Dev/Qyberon/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live_Demo-qyberon--frontend.vercel.app-0F172A?style=flat-square&logo=vercel&logoColor=white&labelColor=1E293B)](https://qyberon-frontend.vercel.app)
![Next.js](https://img.shields.io/badge/Next.js-15.5-0F172A?style=flat-square&logo=nextdotjs&logoColor=white&labelColor=1E293B)
![TypeScript](https://img.shields.io/badge/TypeScript-Full_Stack-0F172A?style=flat-square&logo=typescript&logoColor=3B82F6&labelColor=1E293B)
![Node.js](https://img.shields.io/badge/Node.js-22-0F172A?style=flat-square&logo=nodedotjs&logoColor=white&labelColor=1E293B)
![Prisma](https://img.shields.io/badge/Prisma-PostgreSQL-0F172A?style=flat-square&logo=prisma&logoColor=white&labelColor=1E293B)
![Redis](https://img.shields.io/badge/Redis-BullMQ-0F172A?style=flat-square&logo=redis&logoColor=white&labelColor=1E293B)
![Docker](https://img.shields.io/badge/Docker-5_Services-0F172A?style=flat-square&logo=docker&logoColor=3B82F6&labelColor=1E293B)

<p>
  <a href="#live-deployment">Live Demo</a> ·
  <a href="#overview">Overview</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#async-job-lifecycle">Job Lifecycle</a> ·
  <a href="#api-reference">API Reference</a> ·
  <a href="#quick-start-docker-compose">Quick Start</a> ·
  <a href="#testing--ci">Testing &amp; CI</a>
</p>

</div>

---

## Live Deployment

| Service | Host | Live URL |
| --- | --- | --- |
| **Frontend (Next.js)** | Vercel | [qyberon-frontend.vercel.app](https://qyberon-frontend.vercel.app) |
| **Backend API (Express)** | Vercel | [qyberon-backend.vercel.app/api/v1/health](https://qyberon-backend.vercel.app/api/v1/health) |
| **Database Health** | Neon PostgreSQL | [qyberon-backend.vercel.app/api/v1/health/db](https://qyberon-backend.vercel.app/api/v1/health/db) |

> **Note:** The cloud deployment runs the web app, REST API, and Neon PostgreSQL database. Background BullMQ workers run in the Docker Compose / self-hosted stack.

## Overview

Qyberon is a multi-container full-stack platform for managing OpenAPI specification versions, detecting breaking API changes with `oasdiff`, assessing impact on registered consumer services, and running contract compatibility checks.

Heavy diff and compatibility workloads can be offloaded to asynchronous BullMQ background workers backed by Redis, while PostgreSQL stores version history, job states, and findings. All five services run as isolated Docker containers, with the frontend, backend, and worker built on `node:22-alpine` and executed as non-root users (`nextjs` and `node`). The backend, frontend, and Docker Compose configuration are verified automatically on every push and pull request to `main` via GitHub Actions.

<!--
## Screenshots

Capture 2–3 screenshots from http://localhost:3000 into `docs/screenshots/`, then remove these comment tags:

| Projects & API Registry | OpenAPI Diff & Impact Findings |
| :---: | :---: |
| ![Projects Dashboard](./docs/screenshots/dashboard.png) | ![Diff Report](./docs/screenshots/diff-report.png) |
-->

## Architecture

<div align="center">
  <img src="./docs/architecture.svg" alt="Qyberon 5-Container Architecture Diagram" width="100%" />
</div>

<br />

| Service | Container | Port | Runtime | Responsibility |
| --- | --- | --- | --- | --- |
| **Frontend** | `qyberon-frontend` | `3000` | Next.js 15.5 (`nextjs`) | Web workbench using standalone production output |
| **Backend API** | `qyberon-backend` | `4000` | Node.js 22 (`node`) | REST API, JWT auth, Prisma ORM, job enqueueing |
| **Worker** | `qyberon-worker` | Internal | Node.js 22 (`node`) | Consumes BullMQ jobs, executes `oasdiff` and suite checks |
| **Database** | `qyberon-postgres` | `5432` | PostgreSQL | Persists users, projects, specs, diffs, and runs |
| **Queue** | `qyberon-redis` | `6379` | Redis | Backs BullMQ queues with retry and backoff scheduling |

## Core Capabilities

- **Authentication & Access Control:** User registration, login, session verification, and logout under `/api/v1/auth` with password hashing and JWT bearer tokens.
- **Project, API & Spec Versioning:** Organizes projects, API services, and OpenAPI YAML/JSON specifications with SHA-256 content hashing.
- **Breaking-Change Detection:** Runs `oasdiff` across base and target spec versions to classify `BREAKING`, warning, and informational findings alongside consumer impact analysis.
- **Consumer & Compatibility Suites:** Registers consumer services and evaluates contract rules (such as failing on breaking changes or verifying required HTTP methods, paths, and expected status codes).
- **Asynchronous Job Processing:** Supports `redis://` and `rediss://` (TLS) connections via BullMQ with exponential backoff retries, returning `202 Accepted` when queued and `503 WORKERS_DISABLED` when background workers are disabled.
- **Operational Modules:** Includes dedicated modules and unit tests for CI/CD integration, monitoring, notifications, strict environment validation, and health endpoints.

## Async Job Lifecycle

Requests issued with `?async=true` persist a `PENDING` record before enqueueing work to Redis. Workers update records as execution progresses:

```text
Diff Comparison Job
[PENDING] ──▶ [RUNNING] ──▶ [COMPLETED] | [FAILED]

Compatibility Run Job
[PENDING] ──▶ [RUNNING] ──▶ [PASSED] | [FAILED] | [ERROR]
```

| Job Type | State Flow | Trigger Endpoint |
| --- | --- | --- |
| **Diff Comparison** | `PENDING` → `RUNNING` → `COMPLETED` / `FAILED` | `POST .../changes?async=true` |
| **Compatibility Run** | `PENDING` → `RUNNING` → `PASSED` / `FAILED` / `ERROR` | `POST .../compatibility/suites/:suiteId/runs?async=true` |

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js `15.5.29` · React · TypeScript · Tailwind CSS |
| **Backend** | Node.js `22` · Express `4` · TypeScript `5.7` · Prisma `6` · Zod · JWT · bcryptjs · Helmet · `oasdiff` |
| **Workers** | Node.js `22` · TypeScript · BullMQ `5` · `yaml` · `oasdiff` |
| **Data & Queue** | PostgreSQL · Redis |
| **Testing & CI** | Vitest `3` · Supertest `7` · GitHub Actions |
| **Infrastructure** | Docker · Docker Compose (`node:22-alpine`) |

## Project Structure

```text
Qyberon/
├── backend/            # REST API, Prisma ORM, Vitest suite & Dockerfile
├── frontend/           # Next.js 15 web app & Dockerfile
├── workers/            # BullMQ background processors & Dockerfile
├── docs/               # Banner SVGs & architecture diagram
├── .github/workflows/
│   └── ci.yml          # Automated Backend, Frontend & Compose CI
├── docker-compose.yml  # 5-service stack orchestration
└── README.md
```

## API Reference

| Method | Endpoint | Status Codes | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/health` | `200` | Service health check |
| `POST` | `/api/v1/auth/register` | `201`, `409` | Register a new account (omits password hash) |
| `POST` | `/api/v1/auth/login` | `200`, `401` | Authenticate and return a JWT access token |
| `GET` | `/api/v1/auth/me` | `200`, `401` | Retrieve the authenticated user profile |
| `POST` | `/api/v1/auth/logout` | `200`, `401` | Confirm logout for an authenticated session |
| `POST` | `/api/v1/projects/:projectId/apis/:apiId/changes?async=true` | `202`, `503` | Queue an OpenAPI diff comparison job |
| `POST` | `/api/v1/projects/:projectId/apis/:apiId/compatibility/suites/:suiteId/runs?async=true` | `202`, `503` | Queue a compatibility suite execution |

Example response from `GET /api/v1/health`:

```json
{
  "status": "ok",
  "service": "qyberon-backend",
  "timestamp": "2026-12-22T12:32:01.236Z"
}
```

## Quick Start (Docker Compose)

### Prerequisites

- Docker Desktop installed and running

### 1. Clone the repository

```bash
git clone https://github.com/Sharaf-Ahmed-Dev/Qyberon.git
cd Qyberon
```

### 2. Configure the root `.env` file

Docker Compose requires a `JWT_SECRET` of at least 32 characters.

**Windows (PowerShell):**

```powershell
"JWT_SECRET=replace-with-a-strong-random-32-char-secret" | Out-File -FilePath .env -Encoding utf8
```

**macOS / Linux (Bash):**

```bash
echo "JWT_SECRET=replace-with-a-strong-random-32-char-secret" > .env
```

### 3. Build and start the stack

```bash
docker compose up --build
```

To run the containers in the background and keep your terminal free, use detached mode:

```bash
docker compose up -d
```

Once `qyberon-postgres`, `qyberon-redis`, and `qyberon-backend` report healthy, open:

- **Frontend:** `http://localhost:3000`
- **Backend Health:** `http://localhost:4000/api/v1/health`

### 4. Stop and remove containers

```bash
docker compose down
```

## Local Development (Without Docker)

Requires Node.js 22, PostgreSQL, `oasdiff`, and optionally Redis (when `ENABLE_BACKGROUND_WORKERS=true`).

<details>
<summary><strong>Environment Variable Templates</strong></summary>

**`backend/.env`**

```env
NODE_ENV=development
PORT=4000
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/qyberon?schema=public"
JWT_SECRET="replace-with-a-strong-random-32-char-secret"
JWT_EXPIRES_IN="7d"
OASDIFF_PATH="/usr/local/bin/oasdiff"
OASDIFF_TIMEOUT_MS=15000
REDIS_URL="redis://localhost:6379"
ENABLE_BACKGROUND_WORKERS=false
```

On Windows, point `OASDIFF_PATH` to your local binary (for example, `C:\\tools\\oasdiff\\oasdiff.exe`).

**Frontend environment variables**

```env
NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1
NEXT_TELEMETRY_DISABLED="1"
```

</details>

```bash
# Install workers packages first (required for backend tests importing worker processors)
cd workers && npm ci

# Backend API
cd ../backend
npm ci
npx prisma generate
npm run dev

# Frontend (separate terminal)
cd frontend
npm ci
npm run dev
```

## Testing & CI

### Local verification

```bash
cd backend
npm run typecheck
npm run build
npm test
```

The backend Vitest suite executes **16 test files**: **15 passing (83 tests)** covering `auth`, `projects`, `apis`, `specifications`, `versions`, `changes`, `impact`, `consumers`, `compatibility`, `queues`, `cicd`, `monitoring`, `notifications`, `env`, and `health`, plus **1 skipped integration suite** (`e2e.integration.test.ts`, 2 tests) that requires a live database.

### GitHub Actions Pipeline

Every push and pull request targeting `main` runs `.github/workflows/ci.yml`:

| Job | Verification Steps |
| --- | --- |
| **Backend** | Installs `backend/` and `workers/` dependencies, generates Prisma client, runs typecheck, TypeScript build, and Vitest suite |
| **Frontend** | Installs dependencies, runs TypeScript typecheck, and compiles the Next.js production bundle |
| **Docker Compose** | Validates Compose configuration syntax via `docker compose config -q` |

## Engineering Notes

- **Multi-Stage Hardened Builds:** Application services use multi-stage `node:22-alpine` Dockerfiles with non-root runtime users (`node` and `nextjs`) and dependency-aware startup healthchecks (`postgres` and `redis` → `backend` → `frontend`).
- **Deterministic Queue Mocking in Tests:** `backend/vitest.config.ts` aliases `bullmq` to `backend/tests/mocks/bullmq.ts` so both backend queue tests and worker processor tests run without a live Redis instance.
- **Explicit Failure Semantics:** Async endpoints return `503 WORKERS_DISABLED` when workers are turned off rather than leaving jobs stranded in `PENDING`, and `oasdiff` execution failures transition comparisons to `FAILED` with recorded error messages.
- **Secret Hygiene:** Local `.env` files remain untracked; Compose fails fast at interpolation time if `JWT_SECRET` is omitted.

---

<div align="center">

**Built by Sharaf Ahmed**

[![GitHub](https://img.shields.io/badge/GitHub-Sharaf--Ahmed--Dev-0F172A?style=flat-square&logo=github&logoColor=white&labelColor=1E293B)](https://github.com/Sharaf-Ahmed-Dev)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-Sharaf--Ahmed--Dev-0F172A?style=flat-square&logo=linkedin&logoColor=3B82F6&labelColor=1E293B)](https://linkedin.com/in/Sharaf-Ahmed-Dev)

</div>
