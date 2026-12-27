import { isAdminAuthenticated } from "@/lib/admin-session";
import {
  loadConfirmedArrivalsRecap,
  saveConfirmedArrivalsWorkbook,
} from "@/lib/confirmed-arrivals-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const recap = await loadConfirmedArrivalsRecap();
    return Response.json(recap);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Impossible de lire le fichier Excel.";
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const form = await request.formData();
  const kindRaw = String(form.get("kind") ?? "main");
  const kind = kindRaw === "direct" ? "direct" : "main";
  const file = form.get("file");

  if (!(file instanceof File)) {
    return Response.json({ error: "Fichier Excel manquant." }, { status: 400 });
  }

  const name = file.name.toLowerCase();
  if (!name.endsWith(".xlsx")) {
    return Response.json(
      { error: "Envoyez un fichier .xlsx (Réservations.xlsx)." },
      { status: 400 },
    );
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    await saveConfirmedArrivalsWorkbook({ kind, buffer });
    const recap = await loadConfirmedArrivalsRecap();
    return Response.json({ ok: true, ...recap });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Impossible d’enregistrer le fichier Excel.";
    return Response.json({ error: message }, { status: 500 });
  }
}
