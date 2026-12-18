import "server-only";
import { adminClient, BUCKETS } from "@/lib/supabase/admin";

/**
 * Delete customer photos and every try-on result made from them.
 * Used by "delete my photo" and by the retention cron. Returns how many photos were deleted.
 */
export async function deleteShopperPhotos(opts: { shopperIds: string[] }) {
  if (!opts.shopperIds.length) return 0;
  const db = adminClient();

  const { data: photos } = await db
    .from("photos")
    .select("id, storage_path")
    .in("shopper_id", opts.shopperIds)
    .is("deleted_at", null);
  const list = (photos ?? []) as { id: string; storage_path: string }[];
  if (!list.length) return 0;

  const ids = list.map((p) => p.id);
  const { data: results } = await db
    .from("tryons")
    .select("result_path")
    .in("photo_id", ids)
    .not("result_path", "is", null);

  // Demo shoppers share a seeded sample's file: never remove a file another live row still uses.
  const paths = [...new Set(list.map((p) => p.storage_path))];
  const { data: shared } = await db
    .from("photos")
    .select("storage_path")
    .in("storage_path", paths)
    .not("id", "in", `(${ids.join(",")})`)
    .is("deleted_at", null);
  const keep = new Set(((shared ?? []) as { storage_path: string }[]).map((s) => s.storage_path));
  const removable = paths.filter((p) => !keep.has(p));
  if (removable.length) await db.storage.from(BUCKETS.photos).remove(removable);
  const resultPaths = ((results ?? []) as { result_path: string }[]).map((r) => r.result_path);
  if (resultPaths.length) await db.storage.from(BUCKETS.results).remove(resultPaths);

  // Mark as failed so the cache never serves a result that no longer exists.
  await db
    .from("tryons")
    .update({ result_path: null, status: "failed", error: "photo deleted" } as never)
    .in("photo_id", ids);
  await db.from("photos").update({ deleted_at: new Date().toISOString() } as never).in("id", ids);
  return ids.length;
}
