"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  ArrivalChannel,
  ConfirmedArrival,
} from "@/lib/confirmed-arrivals-types";
import type { SiteContent } from "@/lib/content";

type RecapResponse = {
  asOf?: string;
  groups?: Record<ArrivalChannel, ConfirmedArrival[]>;
  source?: "blob" | "dev-file" | "missing";
  mainFilePresent?: boolean;
  error?: string;
};

const CHANNELS: ArrivalChannel[] = ["airbnb", "booking", "direct"];

function formatDay(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("fr-CH", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatAmount(amount: number | null): string {
  if (amount == null) return "—";
  return new Intl.NumberFormat("fr-CH", {
    style: "currency",
    currency: "CHF",
  }).format(amount);
}

function channelTitle(
  channel: ArrivalChannel,
  content: SiteContent["admin"],
): string {
  if (channel === "airbnb") return content.arrivalsChannelAirbnb;
  if (channel === "booking") return content.arrivalsChannelBooking;
  return content.arrivalsChannelDirect;
}

export default function AdminConfirmedArrivals({
  content,
}: {
  content: SiteContent["admin"];
}) {
  const [data, setData] = useState<RecapResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/confirmed-arrivals", {
      cache: "no-store",
    });
    const json = (await res.json()) as RecapResponse;
    if (!res.ok) {
      setError(json.error ?? content.arrivalsLoadError);
      setData(null);
    } else {
      setError(null);
      setData(json);
    }
    setLoading(false);
  }, [content.arrivalsLoadError]);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/admin/confirmed-arrivals", { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json()) as RecapResponse;
        if (cancelled) return;
        if (!res.ok) {
          setError(json.error ?? content.arrivalsLoadError);
          setData(null);
        } else {
          setError(null);
          setData(json);
        }
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError(content.arrivalsLoadError);
        setData(null);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [content.arrivalsLoadError]);

  async function upload(kind: "main" | "direct", file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setNotice(null);
    setError(null);
    const body = new FormData();
    body.set("kind", kind);
    body.set("file", file);
    const res = await fetch("/api/admin/confirmed-arrivals", {
      method: "POST",
      body,
    });
    const json = (await res.json()) as RecapResponse;
    setUploading(false);
    if (!res.ok) {
      setError(json.error ?? content.arrivalsUploadError);
      return;
    }
    setData(json);
    setNotice(content.arrivalsUploadSuccess);
  }

  return (
    <section className="mb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-neutral-900">
            {content.arrivalsTitle}
          </h2>
          <p className="mt-1 text-sm text-neutral-600">{content.arrivalsHint}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void load();
          }}
          disabled={loading}
          className="rounded-full border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-50 disabled:opacity-50"
        >
          {content.requestsRefresh}
        </button>
      </div>

      {loading ? (
        <p className="mt-4 text-neutral-600">{content.arrivalsLoading}</p>
      ) : null}
      {error ? <p className="mt-4 text-sm text-rose-600">{error}</p> : null}
      {notice ? (
        <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">
          {notice}
        </p>
      ) : null}

      {!loading && data && !data.mainFilePresent ? (
        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          {content.arrivalsMissingFile}
        </p>
      ) : null}

      {!loading && data?.groups
        ? CHANNELS.map((channel) => {
            const rows = data.groups?.[channel] ?? [];
            return (
              <div key={channel} className="mt-6">
                <h3 className="text-lg font-semibold text-neutral-900">
                  {channelTitle(channel, content)}
                  <span className="ml-2 text-sm font-normal text-neutral-500">
                    {rows.length}
                  </span>
                </h3>
                {rows.length === 0 ? (
                  <p className="mt-2 text-sm text-neutral-600">
                    {content.arrivalsEmptyChannel}
                  </p>
                ) : (
                  <div className="mt-3 overflow-x-auto rounded-xl border border-neutral-200">
                    <table className="min-w-full text-left text-sm">
                      <thead className="bg-neutral-50 text-neutral-600">
                        <tr>
                          <th className="px-3 py-2 font-medium">
                            {content.arrivalsColName}
                          </th>
                          <th className="px-3 py-2 font-medium">
                            {content.arrivalsColCheckIn}
                          </th>
                          <th className="px-3 py-2 font-medium">
                            {content.arrivalsColCheckOut}
                          </th>
                          <th className="px-3 py-2 font-medium">
                            {content.arrivalsColGuests}
                          </th>
                          <th className="px-3 py-2 font-medium">
                            {content.arrivalsColAmount}
                          </th>
                          <th className="px-3 py-2 font-medium">
                            {content.arrivalsColChannel}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr
                            key={`${row.channel}-${row.name}-${row.checkIn}-${row.checkOut}`}
                            className="border-t border-neutral-200"
                          >
                            <td className="px-3 py-2 font-medium text-neutral-900">
                              {row.name}
                            </td>
                            <td className="px-3 py-2">{formatDay(row.checkIn)}</td>
                            <td className="px-3 py-2">{formatDay(row.checkOut)}</td>
                            <td className="px-3 py-2">
                              {row.guests ?? "—"}
                            </td>
                            <td className="px-3 py-2">
                              {formatAmount(row.amountChf)}
                            </td>
                            <td className="px-3 py-2">
                              {channelTitle(row.channel, content)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })
        : null}

      <div className="mt-6 grid gap-4 rounded-xl border border-neutral-200 bg-white p-4 sm:grid-cols-2">
        <label className="block text-sm text-neutral-700">
          <span className="font-medium">{content.arrivalsUploadMain}</span>
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={uploading}
            className="mt-2 block w-full text-sm"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void upload("main", file);
            }}
          />
        </label>
        <label className="block text-sm text-neutral-700">
          <span className="font-medium">{content.arrivalsUploadDirect}</span>
          <input
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            disabled={uploading}
            className="mt-2 block w-full text-sm"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void upload("direct", file);
            }}
          />
        </label>
      </div>
    </section>
  );
}
