// Download the interactive single-file snapshot. Signed-in users only when hosted.
import { getDb } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { buildModel } from "@/lib/model/build";
import { snapshotFileName, snapshotHtml } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  await requireUser();
  const db = await getDb();
  const m = await buildModel(db);
  const inline = new URL(req.url).searchParams.has("view");
  return new Response(await snapshotHtml(db, m), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${snapshotFileName(m)}"`,
      "Cache-Control": "no-store",
    },
  });
}
