-- CreateTable
CREATE TABLE "consumer_services" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "owner_team" TEXT NOT NULL,
    "contact_email" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consumer_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "endpoint_dependencies" (
    "id" UUID NOT NULL,
    "consumer_service_id" UUID NOT NULL,
    "api_service_id" UUID NOT NULL,
    "http_method" TEXT NOT NULL,
    "endpoint_path" TEXT NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "endpoint_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "consumer_services_project_id_idx" ON "consumer_services"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "consumer_services_project_id_name_key" ON "consumer_services"("project_id", "name");

-- CreateIndex
CREATE INDEX "endpoint_dependencies_consumer_service_id_idx" ON "endpoint_dependencies"("consumer_service_id");

-- CreateIndex
CREATE INDEX "endpoint_dependencies_api_service_id_idx" ON "endpoint_dependencies"("api_service_id");

-- CreateIndex
CREATE UNIQUE INDEX "endpoint_dependencies_consumer_service_id_api_service_id_ht_key" ON "endpoint_dependencies"("consumer_service_id", "api_service_id", "http_method", "endpoint_path");

-- AddForeignKey
ALTER TABLE "consumer_services" ADD CONSTRAINT "consumer_services_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "endpoint_dependencies" ADD CONSTRAINT "endpoint_dependencies_consumer_service_id_fkey" FOREIGN KEY ("consumer_service_id") REFERENCES "consumer_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "endpoint_dependencies" ADD CONSTRAINT "endpoint_dependencies_api_service_id_fkey" FOREIGN KEY ("api_service_id") REFERENCES "api_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;
