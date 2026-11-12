import { readFile, stat } from "node:fs/promises";
import { join, normalize } from "node:path";
import { getSessionUser } from "@/lib/auth";
import { loadBrandAccess } from "@/lib/access";
import { sniffMime } from "@/lib/media";
import { LOCAL_ROOT } from "@/lib/media-server";

// Serves local-dev uploads to signed-in users who can see the brand.
export async function GET(request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Not signed in", { status: 401 });
  const { key } = await params;
  const [brandId] = key;
  const brands = await loadBrandAccess(user);
  if (!brands.some((b) => b.id === brandId)) return new Response("Not found", { status: 404 });

  const path = normalize(join(LOCAL_ROOT, ...key));
  if (!path.startsWith(LOCAL_ROOT)) return new Response("Not found", { status: 404 });
  try {
    const info = await stat(path);
    const data = await readFile(path);
    const type = sniffMime(data.subarray(0, 32)) ?? "application/octet-stream";
    // Support byte ranges so <video> can seek.
    const range = request.headers.get("range");
    if (range) {
      const [startS, endS] = range.replace("bytes=", "").split("-");
      const start = Number(startS);
      const end = endS ? Number(endS) : info.size - 1;
      return new Response(data.subarray(start, end + 1), {
        status: 206,
        headers: { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${info.size}`, "Accept-Ranges": "bytes", "Content-Length": String(end - start + 1), "Cache-Control": "private, max-age=3600" },
      });
    }
    return new Response(data, { headers: { "Content-Type": type, "Content-Length": String(info.size), "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600" } });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
