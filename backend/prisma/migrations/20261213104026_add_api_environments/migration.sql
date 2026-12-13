-- CreateEnum
CREATE TYPE "EnvironmentType" AS ENUM ('DEV', 'STAGING', 'PROD');

-- CreateTable
CREATE TABLE "api_environments" (
    "id" UUID NOT NULL,
    "api_service_id" UUID NOT NULL,
    "name" "EnvironmentType" NOT NULL,
    "base_url" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "api_environments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "api_environments_api_service_id_idx" ON "api_environments"("api_service_id");

-- CreateIndex
CREATE UNIQUE INDEX "api_environments_api_service_id_name_key" ON "api_environments"("api_service_id", "name");

-- AddForeignKey
ALTER TABLE "api_environments" ADD CONSTRAINT "api_environments_api_service_id_fkey" FOREIGN KEY ("api_service_id") REFERENCES "api_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;
