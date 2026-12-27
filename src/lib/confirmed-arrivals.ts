import ExcelJS from "exceljs";
import type {
  ArrivalChannel,
  ConfirmedArrival,
  ConfirmedArrivalsRecap,
} from "@/lib/confirmed-arrivals-types";

export type { ArrivalChannel, ConfirmedArrival, ConfirmedArrivalsRecap };

const CHANNEL_ORDER: ArrivalChannel[] = ["airbnb", "booking", "direct"];

function zurichTodayIso(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Zurich",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function normalizeHeader(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return "";
  if (typeof value === "string" || typeof value === "number") {
    return String(value).trim();
  }
  if (value instanceof Date) return "";
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") return value.text.trim();
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    if ("formula" in value || "sharedFormula" in value) return "";
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join("").trim();
    }
  }
  return String(value).trim();
}

function cellNumber(value: ExcelJS.CellValue): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "object" && value && "result" in value) {
    return cellNumber(value.result as ExcelJS.CellValue);
  }
  const text = cellText(value).replace(",", ".").replace(/[^\d.-]/g, "");
  if (!text) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 20000) return null;
  const utc = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
  const date = new Date(utc);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function cellDateIso(value: ExcelJS.CellValue): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, "0");
    const day = String(value.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  if (typeof value === "number") return excelSerialToIso(value);
  if (typeof value === "object" && value && "result" in value) {
    return cellDateIso(value.result as ExcelJS.CellValue);
  }
  const text = cellText(value);
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const fr = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (fr) {
    return `${fr[3]}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}`;
  }
  return null;
}

function channelFromSheetName(name: string): ArrivalChannel | null {
  const normalized = normalizeHeader(name);
  if (normalized.includes("airbnb")) return "airbnb";
  if (normalized.includes("booking")) return "booking";
  if (normalized === "direct" || normalized.includes("stripe")) return "direct";
  return null;
}

function findHeaderRow(sheet: ExcelJS.Worksheet): {
  rowNumber: number;
  columns: Record<string, number>;
} | null {
  const maxScan = Math.min(sheet.rowCount || 0, 8);
  for (let rowNumber = 1; rowNumber <= maxScan; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    const columns: Record<string, number> = {};
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const header = normalizeHeader(cellText(cell.value) || cell.text || cell.value);
      if (!header) return;
      if (
        header === "nom" ||
        header === "client" ||
        header.startsWith("nom ") ||
        header.includes("nom du client")
      ) {
        columns.name = colNumber;
      }
      if (header.includes("arriv")) columns.checkIn = colNumber;
      if (header.includes("depart")) columns.checkOut = colNumber;
      if (header === "personnes" || header.includes("personne")) {
        columns.guests = colNumber;
      }
      if (header.includes("adulte")) columns.adults = colNumber;
      if (header.includes("enfant") && !header.includes("age")) {
        columns.children = colNumber;
      }
      if (header === "tarif" || header.includes("montant")) {
        columns.amount = colNumber;
      }
    });
    if (!columns.name && columns.checkIn) {
      columns.name = 1;
    }
    if (columns.name && columns.checkIn && columns.checkOut) {
      return { rowNumber, columns };
    }
  }
  return null;
}

function guestsFromRow(
  row: ExcelJS.Row,
  columns: Record<string, number>,
): number | null {
  if (columns.guests) {
    const guests = cellNumber(row.getCell(columns.guests).value);
    if (guests != null) return guests;
  }
  const adults = columns.adults
    ? cellNumber(row.getCell(columns.adults).value)
    : null;
  const children = columns.children
    ? cellNumber(row.getCell(columns.children).value)
    : null;
  if (adults == null && children == null) return null;
  return (adults ?? 0) + (children ?? 0);
}

function parseSheet(
  sheet: ExcelJS.Worksheet,
  channel: ArrivalChannel,
): ConfirmedArrival[] {
  const header = findHeaderRow(sheet);
  if (!header) return [];
  const arrivals: ConfirmedArrival[] = [];

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= header.rowNumber) return;
    const nameCell = row.getCell(header.columns.name);
    const name = (cellText(nameCell.value) || nameCell.text || "").trim();
    const checkIn = cellDateIso(row.getCell(header.columns.checkIn).value);
    const checkOut = cellDateIso(row.getCell(header.columns.checkOut).value);
    if (!name || !checkIn || !checkOut) return;
    if (/^total\b/i.test(name)) return;

    arrivals.push({
      name,
      checkIn,
      checkOut,
      guests: guestsFromRow(row, header.columns),
      amountChf: header.columns.amount
        ? cellNumber(row.getCell(header.columns.amount).value)
        : null,
      channel,
    });
  });

  return arrivals;
}

function namesOverlap(a: string, b: string): boolean {
  const left = normalizeHeader(a);
  const right = normalizeHeader(b);
  return left === right || left.includes(right) || right.includes(left);
}

export function mergeDirectNotebook(
  primary: ConfirmedArrival[],
  notebook: ConfirmedArrival[],
): ConfirmedArrival[] {
  const merged = [...primary];
  for (const stay of notebook) {
    const duplicate = merged.some(
      (existing) =>
        existing.channel === "direct" &&
        namesOverlap(existing.name, stay.name) &&
        existing.checkIn.slice(5) === stay.checkIn.slice(5) &&
        existing.checkOut.slice(5) === stay.checkOut.slice(5),
    );
    if (!duplicate) merged.push(stay);
  }
  return merged;
}

export function filterCurrentAndUpcoming(
  arrivals: ConfirmedArrival[],
  today = zurichTodayIso(),
): ConfirmedArrival[] {
  return arrivals
    .filter((stay) => stay.checkOut > today)
    .sort((a, b) => {
      const byDate = a.checkIn.localeCompare(b.checkIn);
      if (byDate !== 0) return byDate;
      return a.name.localeCompare(b.name, "fr");
    });
}

export function groupArrivals(
  arrivals: ConfirmedArrival[],
): Record<ArrivalChannel, ConfirmedArrival[]> {
  const groups: Record<ArrivalChannel, ConfirmedArrival[]> = {
    airbnb: [],
    booking: [],
    direct: [],
  };
  for (const stay of arrivals) {
    groups[stay.channel].push(stay);
  }
  return groups;
}

export async function parseReservationsWorkbook(
  buffer: Buffer,
): Promise<ConfirmedArrival[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const arrivals: ConfirmedArrival[] = [];
  for (const sheet of workbook.worksheets) {
    const channel = channelFromSheetName(sheet.name);
    if (!channel) continue;
    arrivals.push(...parseSheet(sheet, channel));
  }
  return arrivals;
}

export async function parseDirectNotebookWorkbook(
  buffer: Buffer,
): Promise<ConfirmedArrival[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];
  return parseSheet(sheet, "direct");
}

export function buildRecap(
  arrivals: ConfirmedArrival[],
  today = zurichTodayIso(),
): ConfirmedArrivalsRecap {
  const visible = filterCurrentAndUpcoming(arrivals, today);
  return {
    asOf: today,
    arrivals: visible,
    groups: groupArrivals(visible),
  };
}

export function emptyGroups(): Record<ArrivalChannel, ConfirmedArrival[]> {
  return { airbnb: [], booking: [], direct: [] };
}

export { CHANNEL_ORDER, zurichTodayIso };
