-- CreateEnum
CREATE TYPE "CompatibilityRunStatus" AS ENUM ('PASSED', 'FAILED', 'ERROR');

-- CreateTable
CREATE TABLE "compatibility_suites" (
    "id" UUID NOT NULL,
    "api_service_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "consumer_service_id" UUID,
    "rules_json" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "compatibility_suites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compatibility_runs" (
    "id" UUID NOT NULL,
    "suite_id" UUID NOT NULL,
    "api_service_id" UUID NOT NULL,
    "api_version_id" UUID NOT NULL,
    "comparison_id" UUID,
    "status" "CompatibilityRunStatus" NOT NULL,
    "summary_json" JSONB NOT NULL,
    "results_json" JSONB NOT NULL,
    "executed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compatibility_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "compatibility_suites_api_service_id_idx" ON "compatibility_suites"("api_service_id");

-- CreateIndex
CREATE INDEX "compatibility_suites_consumer_service_id_idx" ON "compatibility_suites"("consumer_service_id");

-- CreateIndex
CREATE UNIQUE INDEX "compatibility_suites_api_service_id_name_key" ON "compatibility_suites"("api_service_id", "name");

-- CreateIndex
CREATE INDEX "compatibility_runs_suite_id_idx" ON "compatibility_runs"("suite_id");

-- CreateIndex
CREATE INDEX "compatibility_runs_api_service_id_idx" ON "compatibility_runs"("api_service_id");

-- CreateIndex
CREATE INDEX "compatibility_runs_api_version_id_idx" ON "compatibility_runs"("api_version_id");

-- CreateIndex
CREATE INDEX "compatibility_runs_comparison_id_idx" ON "compatibility_runs"("comparison_id");

-- AddForeignKey
ALTER TABLE "compatibility_suites" ADD CONSTRAINT "compatibility_suites_api_service_id_fkey" FOREIGN KEY ("api_service_id") REFERENCES "api_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compatibility_suites" ADD CONSTRAINT "compatibility_suites_consumer_service_id_fkey" FOREIGN KEY ("consumer_service_id") REFERENCES "consumer_services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compatibility_runs" ADD CONSTRAINT "compatibility_runs_suite_id_fkey" FOREIGN KEY ("suite_id") REFERENCES "compatibility_suites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compatibility_runs" ADD CONSTRAINT "compatibility_runs_api_service_id_fkey" FOREIGN KEY ("api_service_id") REFERENCES "api_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compatibility_runs" ADD CONSTRAINT "compatibility_runs_api_version_id_fkey" FOREIGN KEY ("api_version_id") REFERENCES "api_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "compatibility_runs" ADD CONSTRAINT "compatibility_runs_comparison_id_fkey" FOREIGN KEY ("comparison_id") REFERENCES "diff_comparisons"("id") ON DELETE SET NULL ON UPDATE CASCADE;
