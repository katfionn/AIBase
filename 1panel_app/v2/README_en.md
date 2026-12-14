# AIbase (1Panel v2 App Package)

AIbase is an enterprise AI capability orchestration and operations platform uniting Open API gateway & business-line authorization, multi-pattern app orchestration (Simple / DAG Workflow / Pipeline / Chat), AI capability & guardrail governance, RAG knowledge bases & datasets, and Linux GPU model lifecycle operations.

## Pluggable Storage Architecture

- **Per-Domain Engine Selection**: Independently configure Business DB (`sqlite` / `postgres` / `mysql` / `mongodb`), Audit & Task Log DB (`follow_biz` or standalone), Vector Store (`local` / `pgvector` / `qdrant` / `milvus`), and Session Cache (`local` / `redis`).
- **Zero-Config Local Default or External DB**: Starts out-of-the-box with built-in SQLite + local vector index, or connects directly to existing 1Panel database containers on `1panel-network` or external cloud RDS / Qdrant Cloud / Zilliz / Redis.
- **Automatic Idempotent Schema Migration**: Automatically creates normalized tables and indexes on boot (`AIBASE_DB_AUTO_MIGRATE=true`), or supports manual DBA initialization via `deploy/sql/*.sql`.

## First-Run Setup

1. Open `http://<server-ip>:<port>` after installation completes.
2. Complete the one-time initial Super Admin setup form to claim the instance and set your password.
3. Visit **System Settings → Data & Storage** to inspect active storage health and test external database connectivity.
