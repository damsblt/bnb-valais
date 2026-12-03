import {
  isAcceptedStorageConfigured,
  listAcceptedDayKeys,
} from "@/lib/accepted-stays-store";
import { getOccupiedDates } from "@/lib/calendar";
import type { PricesByNightAndGuests } from "@/lib/night-pricing";
import { readPublicPricesByNight } from "@/lib/night-pricing-store";
import {
  privateStayOffer,
  type PrivateStayOffer,
} from "@/lib/private-booking-access";
import { enumerateNights } from "@/lib/typeform-prefill";

function withNegotiatedNightlyRate(
  pricesByNight: PricesByNightAndGuests,
  offer: PrivateStayOffer | null,
): PricesByNightAndGuests {
  if (!offer || offer.listPriceChf !== offer.payPriceChf) return pricesByNight;
  const nights = enumerateNights(offer.checkIn, offer.checkOut);
  if (nights.length === 0) return pricesByNight;
  const perNight = offer.payPriceChf / nights.length;
  const next: PricesByNightAndGuests = { ...pricesByNight };
  for (const night of nights) {
    const current = next[night] ?? { 1: 0, 2: 0, 3: 0, 4: 0 };
    next[night] = { ...current, [offer.guests]: perNight };
  }
  return next;
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const access = new URL(request.url).searchParams.get("access");
  const offer = privateStayOffer(access);
  const [{ occupied, sources, feeds }, accepted, pricing] = await Promise.all([
    getOccupiedDates(access),
    listAcceptedDayKeys(),
    readPublicPricesByNight(),
  ]);

  return Response.json(
    {
      occupied,
      accepted,
      acceptedStorageConfigured: isAcceptedStorageConfigured(),
      currency: pricing.currency,
      pricesByNight: withNegotiatedNightlyRate(pricing.pricesByNight, offer),
      sources,
      feeds,
      privateOffer: offer,
      syncedAt: new Date().toISOString(),
      configured: sources.length > 0,
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    },
  );
}
