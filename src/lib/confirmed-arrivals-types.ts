export type ArrivalChannel = "airbnb" | "booking" | "direct";

export type ConfirmedArrival = {
  name: string;
  checkIn: string;
  checkOut: string;
  guests: number | null;
  amountChf: number | null;
  channel: ArrivalChannel;
};

export type ConfirmedArrivalsRecap = {
  asOf: string;
  arrivals: ConfirmedArrival[];
  groups: Record<ArrivalChannel, ConfirmedArrival[]>;
};
