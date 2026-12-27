import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { get, put } from "@vercel/blob";
import {
  buildRecap,
  mergeDirectNotebook,
  parseDirectNotebookWorkbook,
  parseReservationsWorkbook,
  type ConfirmedArrivalsRecap,
} from "@/lib/confirmed-arrivals";
import { blobCredentials } from "@/lib/vercel-blob-json";

const MAIN_BLOB_PATH = "admin/reservations.xlsx";
const DIRECT_BLOB_PATH = "admin/reservation-directe.xlsx";
const DEV_MAIN_FILE = path.join(process.cwd(), ".data/reservations.xlsx");
const DEV_DIRECT_FILE = path.join(process.cwd(), ".data/reservation-directe.xlsx");

export type ConfirmedArrivalsPayload = ConfirmedArrivalsRecap & {
  source: "blob" | "dev-file" | "missing";
  mainFilePresent: boolean;
  directFilePresent: boolean;
  storageConfigured: boolean;
};

function blobPutOptions(contentType: string) {
  const { token, storeId } = blobCredentials();
  return {
    access: "private" as const,
    addRandomSuffix: false,
    contentType,
    allowOverwrite: true,
    token,
    storeId,
  };
}

async function readBlobBuffer(pathname: string): Promise<Buffer | null> {
  try {
    const { token, storeId } = blobCredentials();
    const result = await get(pathname, {
      access: "private",
      token,
      storeId,
      useCache: false,
    });
    if (!result?.stream) return null;
    return Buffer.from(await new Response(result.stream).arrayBuffer());
  } catch {
    return null;
  }
}

async function writeBlobBuffer(
  pathname: string,
  data: Buffer,
  contentType: string,
): Promise<void> {
  await put(pathname, data, blobPutOptions(contentType));
}

async function readDevFile(filePath: string): Promise<Buffer | null> {
  try {
    return await readFile(filePath);
  } catch {
    return null;
  }
}

async function writeDevFile(filePath: string, data: Buffer): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, data);
}

export function isConfirmedArrivalsStorageConfigured(): boolean {
  return blobCredentials().configured || process.env.NODE_ENV === "development";
}

async function readStoredFiles(): Promise<{
  main: Buffer | null;
  direct: Buffer | null;
  source: ConfirmedArrivalsPayload["source"];
}> {
  if (blobCredentials().configured) {
    const [main, direct] = await Promise.all([
      readBlobBuffer(MAIN_BLOB_PATH),
      readBlobBuffer(DIRECT_BLOB_PATH),
    ]);
    return {
      main,
      direct,
      source: main || direct ? "blob" : "missing",
    };
  }

  if (process.env.NODE_ENV === "development") {
    const [main, direct] = await Promise.all([
      readDevFile(DEV_MAIN_FILE),
      readDevFile(DEV_DIRECT_FILE),
    ]);
    return {
      main,
      direct,
      source: main || direct ? "dev-file" : "missing",
    };
  }

  return { main: null, direct: null, source: "missing" };
}

export async function loadConfirmedArrivalsRecap(): Promise<ConfirmedArrivalsPayload> {
  const stored = await readStoredFiles();
  const parsedMain = stored.main
    ? await parseReservationsWorkbook(stored.main)
    : [];
  const parsedDirect = stored.direct
    ? await parseDirectNotebookWorkbook(stored.direct)
    : [];
  const recap = buildRecap(mergeDirectNotebook(parsedMain, parsedDirect));

  return {
    ...recap,
    source: stored.source,
    mainFilePresent: Boolean(stored.main),
    directFilePresent: Boolean(stored.direct),
    storageConfigured: isConfirmedArrivalsStorageConfigured(),
  };
}

const XLSX_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function saveConfirmedArrivalsWorkbook(input: {
  kind: "main" | "direct";
  buffer: Buffer;
}): Promise<void> {
  if (input.kind === "main") {
    await parseReservationsWorkbook(input.buffer);
  } else {
    await parseDirectNotebookWorkbook(input.buffer);
  }

  if (blobCredentials().configured) {
    await writeBlobBuffer(
      input.kind === "main" ? MAIN_BLOB_PATH : DIRECT_BLOB_PATH,
      input.buffer,
      XLSX_TYPE,
    );
    return;
  }

  if (process.env.NODE_ENV === "development") {
    await writeDevFile(
      input.kind === "main" ? DEV_MAIN_FILE : DEV_DIRECT_FILE,
      input.buffer,
    );
    return;
  }

  throw new Error(
    "Stockage Blob non configuré — impossible d’enregistrer le fichier Excel des réservations.",
  );
}
