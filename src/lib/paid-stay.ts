import { getOccupiedDates } from "@/lib/calendar";
import { listAcceptedDayKeys } from "@/lib/accepted-stays-store";
import {
  computeStayPricing,
  expandRulesToPricesByGuests,
  parseGuestCount,
  pickPricesForGuestCount,
  type GuestCount,
} from "@/lib/night-pricing";
import { readNightPricingStore } from "@/lib/night-pricing-store";
import { validatePromoForStay } from "@/lib/promo-validate";
import {
  findPrivateBookingInvite,
  inviteCoversStay,
  privateStayOffer,
} from "@/lib/private-booking-access";
import {
  addDays,
  enumerateNights,
  isPastCalendarDate,
  isValidReservationRange,
  meetsMinimumStay,
} from "@/lib/typeform-prefill";

function privateOfferPercent(offer: {
  listPriceChf: number;
  payPriceChf: number;
}): number {
  if (offer.listPriceChf <= 0 || offer.payPriceChf >= offer.listPriceChf) return 0;
  return Math.round(
    ((offer.listPriceChf - offer.payPriceChf) / offer.listPriceChf) * 100,
  );
}

export type CheckoutQuote = {
  checkIn: string;
  checkOut: string;
  guestCount: GuestCount;
  nights: string[];
  subtotal: number;
  discount: number;
  total: number;
  percentOff: number;
  promoCode: string | null;
};

export async function quotePaidStay(input: {
  checkIn: string;
  checkOut: string;
  guests: unknown;
  promoCode?: string | null;
  access?: string | null;
}): Promise<{ ok: true; quote: CheckoutQuote } | { ok: false; error: string; status: number }> {
  const checkIn = String(input.checkIn ?? "").slice(0, 10);
  const checkOut = String(input.checkOut ?? "").slice(0, 10);
  const guestCount = parseGuestCount(input.guests, 2);

  if (
    !isValidReservationRange({ checkIn, checkOut }) ||
    !meetsMinimumStay(checkIn, checkOut) ||
    isPastCalendarDate(checkIn)
  ) {
    return { ok: false, error: "invalid_dates", status: 400 };
  }

  let percentOff = 0;
  let promoCode: string | null = null;
  const rawPromo = input.promoCode?.trim();
  if (rawPromo) {
    const promo = await validatePromoForStay({
      code: rawPromo,
      checkIn,
      checkOut,
    });
    if (!promo.ok) {
      return { ok: false, error: promo.message, status: 400 };
    }
    percentOff = promo.percentOff;
    promoCode = promo.code;
  }

  const lastNight = addDays(checkOut, -1);
  const store = await readNightPricingStore();
  const expanded = expandRulesToPricesByGuests(
    store.rules,
    checkIn,
    lastNight >= checkIn ? lastNight : checkIn,
  );
  const nightly = pickPricesForGuestCount(expanded, guestCount);
  const pricing = computeStayPricing(checkIn, checkOut, nightly, percentOff);
  const offer = privateStayOffer(input.access, checkIn, checkOut, guestCount);
  const subtotal = offer?.listPriceChf ?? pricing.subtotal;
  const total = offer?.payPriceChf ?? pricing.total;
  const discount = offer ? Math.max(0, subtotal - total) : pricing.discount;

  if (!pricing.complete || total <= 0) {
    return { ok: false, error: "incomplete_pricing", status: 400 };
  }

  return {
    ok: true,
    quote: {
      checkIn,
      checkOut,
      guestCount,
      nights: pricing.nights,
      subtotal,
      discount,
      total,
      percentOff: offer ? privateOfferPercent(offer) : percentOff,
      promoCode: offer ? null : promoCode,
    },
  };
}

export async function stayOverlapsBooked(
  checkIn: string,
  checkOut: string,
  accessToken?: string | null,
): Promise<boolean> {
  const nights = enumerateNights(checkIn, checkOut);
  const [{ occupied }, accepted] = await Promise.all([
    getOccupiedDates(accessToken),
    listAcceptedDayKeys(),
  ]);
  const invite = findPrivateBookingInvite(accessToken);
  const invited =
    invite && inviteCoversStay(invite, checkIn, checkOut)
      ? new Set(enumerateNights(invite.checkIn, invite.checkOut))
      : null;
  const blocked = new Set([...occupied, ...accepted]);
  return nights.some(
    (night) => blocked.has(night) && !(invited?.has(night) && !accepted.includes(night)),
  );
}
