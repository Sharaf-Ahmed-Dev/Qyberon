-- CreateEnum
CREATE TYPE "CiCheckDecision" AS ENUM ('PASS', 'WARN', 'FAIL');

-- CreateTable
CREATE TABLE "project_api_keys" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "key_prefix" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "last_used_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_api_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ci_check_runs" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "api_service_id" UUID NOT NULL,
    "api_key_id" UUID,
    "base_version_tag" TEXT NOT NULL,
    "decision" "CiCheckDecision" NOT NULL,
    "branch" TEXT,
    "commit_sha" TEXT,
    "pull_request_number" INTEGER,
    "summary_json" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ci_check_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "project_api_keys_key_hash_key" ON "project_api_keys"("key_hash");

-- CreateIndex
CREATE INDEX "project_api_keys_project_id_idx" ON "project_api_keys"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_api_keys_project_id_name_key" ON "project_api_keys"("project_id", "name");

-- CreateIndex
CREATE INDEX "ci_check_runs_project_id_idx" ON "ci_check_runs"("project_id");

-- CreateIndex
CREATE INDEX "ci_check_runs_api_service_id_idx" ON "ci_check_runs"("api_service_id");

-- CreateIndex
CREATE INDEX "ci_check_runs_api_key_id_idx" ON "ci_check_runs"("api_key_id");

-- AddForeignKey
ALTER TABLE "project_api_keys" ADD CONSTRAINT "project_api_keys_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ci_check_runs" ADD CONSTRAINT "ci_check_runs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ci_check_runs" ADD CONSTRAINT "ci_check_runs_api_service_id_fkey" FOREIGN KEY ("api_service_id") REFERENCES "api_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ci_check_runs" ADD CONSTRAINT "ci_check_runs_api_key_id_fkey" FOREIGN KEY ("api_key_id") REFERENCES "project_api_keys"("id") ON DELETE SET NULL ON UPDATE CASCADE;
