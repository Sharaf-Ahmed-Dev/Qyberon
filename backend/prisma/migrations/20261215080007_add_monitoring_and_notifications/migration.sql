-- CreateEnum
CREATE TYPE "MonitorCheckStatus" AS ENUM ('UP', 'DOWN', 'TIMEOUT', 'ERROR');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('SENT', 'FAILED');

-- CreateTable
CREATE TABLE "monitor_targets" (
    "id" UUID NOT NULL,
    "api_service_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "environment" "EnvironmentType" NOT NULL,
    "endpoint_path" TEXT NOT NULL DEFAULT '/health',
    "http_method" TEXT NOT NULL DEFAULT 'GET',
    "expected_status_code" INTEGER NOT NULL DEFAULT 200,
    "timeout_ms" INTEGER NOT NULL DEFAULT 5000,
    "interval_seconds" INTEGER NOT NULL DEFAULT 300,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "monitor_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "monitor_check_results" (
    "id" UUID NOT NULL,
    "target_id" UUID NOT NULL,
    "api_service_id" UUID NOT NULL,
    "status" "MonitorCheckStatus" NOT NULL,
    "http_status_code" INTEGER,
    "response_time_ms" INTEGER NOT NULL,
    "error_message" TEXT,
    "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "monitor_check_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_channels" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "webhook_url" TEXT NOT NULL,
    "event_types" TEXT[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_channels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "channel_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "event_type" TEXT NOT NULL,
    "payload_json" JSONB NOT NULL,
    "status" "NotificationStatus" NOT NULL,
    "http_status_code" INTEGER,
    "error_message" TEXT,
    "sent_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "monitor_targets_api_service_id_idx" ON "monitor_targets"("api_service_id");

-- CreateIndex
CREATE UNIQUE INDEX "monitor_targets_api_service_id_name_key" ON "monitor_targets"("api_service_id", "name");

-- CreateIndex
CREATE INDEX "monitor_check_results_target_id_idx" ON "monitor_check_results"("target_id");

-- CreateIndex
CREATE INDEX "monitor_check_results_api_service_id_idx" ON "monitor_check_results"("api_service_id");

-- CreateIndex
CREATE INDEX "notification_channels_project_id_idx" ON "notification_channels"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_channels_project_id_name_key" ON "notification_channels"("project_id", "name");

-- CreateIndex
CREATE INDEX "notification_deliveries_channel_id_idx" ON "notification_deliveries"("channel_id");

-- CreateIndex
CREATE INDEX "notification_deliveries_project_id_idx" ON "notification_deliveries"("project_id");

-- AddForeignKey
ALTER TABLE "monitor_targets" ADD CONSTRAINT "monitor_targets_api_service_id_fkey" FOREIGN KEY ("api_service_id") REFERENCES "api_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitor_check_results" ADD CONSTRAINT "monitor_check_results_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "monitor_targets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitor_check_results" ADD CONSTRAINT "monitor_check_results_api_service_id_fkey" FOREIGN KEY ("api_service_id") REFERENCES "api_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_channels" ADD CONSTRAINT "notification_channels_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "notification_channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
