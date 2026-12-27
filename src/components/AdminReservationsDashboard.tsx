"use client";

import AdminConfirmedArrivals from "@/components/AdminConfirmedArrivals";
import type { SiteContent } from "@/lib/content";

type AdminReservationsDashboardProps = {
  content: SiteContent["admin"];
  typeformConfigured: boolean;
  emailConfigured: boolean;
  calendarStorageConfigured: boolean;
};

export default function AdminReservationsDashboard({
  content,
}: AdminReservationsDashboardProps) {
  return <AdminConfirmedArrivals content={content} />;
}
