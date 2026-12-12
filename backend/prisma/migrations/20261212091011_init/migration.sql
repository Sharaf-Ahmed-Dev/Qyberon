-- CreateEnum
CREATE TYPE "SpecFormat" AS ENUM ('YAML', 'JSON');

-- CreateEnum
CREATE TYPE "DiffStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "FindingSeverity" AS ENUM ('BREAKING', 'WARNING', 'INFO');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_services" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "base_path" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "api_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_versions" (
    "id" UUID NOT NULL,
    "api_service_id" UUID NOT NULL,
    "version_tag" TEXT NOT NULL,
    "spec_format" "SpecFormat" NOT NULL,
    "raw_spec_content" TEXT NOT NULL,
    "spec_hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diff_comparisons" (
    "id" UUID NOT NULL,
    "api_service_id" UUID NOT NULL,
    "base_version_id" UUID NOT NULL,
    "target_version_id" UUID NOT NULL,
    "status" "DiffStatus" NOT NULL DEFAULT 'PENDING',
    "summary_json" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "diff_comparisons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "impact_findings" (
    "id" UUID NOT NULL,
    "comparison_id" UUID NOT NULL,
    "severity" "FindingSeverity" NOT NULL,
    "change_type" TEXT NOT NULL,
    "endpoint_path" TEXT NOT NULL,
    "http_method" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "impact_findings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "projects_owner_id_idx" ON "projects"("owner_id");

-- CreateIndex
CREATE UNIQUE INDEX "projects_owner_id_name_key" ON "projects"("owner_id", "name");

-- CreateIndex
CREATE INDEX "api_services_project_id_idx" ON "api_services"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_services_project_id_name_key" ON "api_services"("project_id", "name");

-- CreateIndex
CREATE INDEX "api_versions_api_service_id_idx" ON "api_versions"("api_service_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_versions_api_service_id_version_tag_key" ON "api_versions"("api_service_id", "version_tag");

-- CreateIndex
CREATE INDEX "diff_comparisons_api_service_id_idx" ON "diff_comparisons"("api_service_id");

-- CreateIndex
CREATE INDEX "diff_comparisons_base_version_id_target_version_id_idx" ON "diff_comparisons"("base_version_id", "target_version_id");

-- CreateIndex
CREATE INDEX "impact_findings_comparison_id_idx" ON "impact_findings"("comparison_id");

-- CreateIndex
CREATE INDEX "impact_findings_severity_idx" ON "impact_findings"("severity");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_services" ADD CONSTRAINT "api_services_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_versions" ADD CONSTRAINT "api_versions_api_service_id_fkey" FOREIGN KEY ("api_service_id") REFERENCES "api_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diff_comparisons" ADD CONSTRAINT "diff_comparisons_api_service_id_fkey" FOREIGN KEY ("api_service_id") REFERENCES "api_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diff_comparisons" ADD CONSTRAINT "diff_comparisons_base_version_id_fkey" FOREIGN KEY ("base_version_id") REFERENCES "api_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diff_comparisons" ADD CONSTRAINT "diff_comparisons_target_version_id_fkey" FOREIGN KEY ("target_version_id") REFERENCES "api_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "impact_findings" ADD CONSTRAINT "impact_findings_comparison_id_fkey" FOREIGN KEY ("comparison_id") REFERENCES "diff_comparisons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
