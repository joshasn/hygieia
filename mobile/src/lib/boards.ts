import { supabase } from "./supabase";

/** Customer inspiration boards, saves and PRIVATE reference photos. All rows are owner-only by RLS; nothing here is public. */
export type Board = { id: string; title: string; description: string | null; visibility: "private" | "link"; share_token: string; is_default: boolean; cover_item_id: string | null; updated_at: string };
export type BoardSummary = Board & { count: number; covers: string[] };
export type BoardItem = { item_id: string; pos: number; post_id: string | null; available: boolean; image_url: string | null; title: string | null; business_name: string | null; business_slug: string | null; reference_id: string | null; reference_path: string | null; reference_title: string | null; generation_id: string | null; generation_path: string | null; generation_title: string | null; signed_url?: string | null };
export type Reference = { id: string; storage_path: string; title: string | null; created_at: string; url: string | null };

const clean = (m: string) => m.replace(/^.*?(Sign in|You can|A board|You have|Too many|Board not)/, "$1");
const fail = (e: { message: string }) => { throw new Error(clean(e.message)); };

export async function listBoards(): Promise<BoardSummary[]> {
  const [b, i] = await Promise.all([
    supabase.from("inspiration_boards").select("*").order("updated_at", { ascending: false }),
    supabase.from("inspiration_board_items").select("board_id, position, post:inspiration_media(image_url)").order("position").limit(1000),
  ]);
  if (b.error) fail(b.error);
  const by = new Map<string, { count: number; covers: string[] }>();
  for (const r of (i.data ?? []) as any[]) {
    const e = by.get(r.board_id) ?? { count: 0, covers: [] }; e.count++;
    if (r.post?.image_url && e.covers.length < 4) e.covers.push(r.post.image_url); by.set(r.board_id, e);
  }
  return ((b.data ?? []) as Board[]).map((x) => ({ ...x, count: by.get(x.id)?.count ?? 0, covers: by.get(x.id)?.covers ?? [] }));
}
export async function createBoard(title: string, description?: string): Promise<string> {
  const { data, error } = await supabase.from("inspiration_boards").insert({ title: title.trim(), description: description?.trim() || null }).select("id").single();
  if (error) fail(error); return data!.id;
}
export async function updateBoard(id: string, patch: { title?: string; description?: string | null; cover_item_id?: string | null }) {
  const { error, data } = await supabase.from("inspiration_boards").update(patch).eq("id", id).select("id");
  if (error) fail(error); if (!data?.length) throw new Error("Board not found.");
}
export async function deleteBoard(id: string) { const { error } = await supabase.from("inspiration_boards").delete().eq("id", id); if (error) fail(error); }
export async function setVisibility(id: string, v: "private" | "link"): Promise<string> {
  const { data, error } = await supabase.rpc("set_board_visibility", { p_board: id, p_visibility: v }); if (error) fail(error); return data as string;
}

export async function getItems(boardId: string): Promise<BoardItem[]> {
  const { data, error } = await supabase.rpc("get_board_items", { p_board: boardId }); if (error) fail(error);
  const items = (data ?? []) as BoardItem[];
  const paths = items.map((x) => x.reference_path).filter(Boolean) as string[];
  if (paths.length) {
    const s = await supabase.storage.from("customer-references").createSignedUrls(paths, 3600);
    const m = new Map((s.data ?? []).map((x) => [x.path, x.signedUrl])); for (const x of items) if (x.reference_path) x.signed_url = m.get(x.reference_path) ?? null;
  }
  const gpaths = items.map((x) => x.generation_path).filter(Boolean) as string[];
  if (gpaths.length) {
    const s = await supabase.storage.from("ai-studio").createSignedUrls(gpaths, 3600);
    const m = new Map((s.data ?? []).map((x) => [x.path, x.signedUrl])); for (const x of items) if (x.generation_path) x.signed_url = m.get(x.generation_path) ?? null;
  }
  return items;
}
export async function removeItem(itemId: string) { const { error } = await supabase.from("inspiration_board_items").delete().eq("id", itemId); if (error) fail(error); }
export async function reorder(boardId: string, ids: string[]) { const { error } = await supabase.rpc("reorder_board_items", { p_board: boardId, p_ids: ids }); if (error) fail(error); }

/** Which of my boards already contain this post / reference. */
export type BoardTarget = { postId?: string; referenceId?: string; generationId?: string };
export async function boardsContaining(t: BoardTarget): Promise<Set<string>> {
  let q = supabase.from("inspiration_board_items").select("board_id"); q = t.postId ? q.eq("post_id", t.postId) : t.generationId ? q.eq("generation_id", t.generationId) : q.eq("reference_id", t.referenceId!);
  const { data } = await q; return new Set((data ?? []).map((r: any) => r.board_id));
}
export async function addTo(boardId: string | null, t: BoardTarget): Promise<string> {
  if (t.postId) { const { data, error } = await supabase.rpc("save_post_to_board", { p_post: t.postId, p_board: boardId }); if (error) fail(error); return data as string; }
  if (!boardId) throw new Error("Choose a board.");
  const { count } = await supabase.from("inspiration_board_items").select("id", { count: "exact", head: true }).eq("board_id", boardId);
  const { error } = await supabase.from("inspiration_board_items").insert({ board_id: boardId, reference_id: t.referenceId, generation_id: t.generationId, position: count ?? 0 });
  if (error && !/duplicate/i.test(error.message)) fail(error); return boardId;
}
export async function removeFrom(boardId: string, t: BoardTarget) {
  let q = supabase.from("inspiration_board_items").delete().eq("board_id", boardId); q = t.postId ? q.eq("post_id", t.postId) : t.generationId ? q.eq("generation_id", t.generationId) : q.eq("reference_id", t.referenceId!);
  const { error } = await q; if (error) fail(error);
}
export async function savedPostIds(): Promise<Set<string>> {
  const { data } = await supabase.from("inspiration_board_items").select("post_id").not("post_id", "is", null).limit(1000);
  return new Set((data ?? []).map((r: any) => r.post_id));
}

// ───────── private references ─────────
const TYPES: Record<string, { ext: string; magic: (b: Uint8Array) => boolean }> = {
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  "image/webp": { ext: "webp", magic: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
};
const MAX = 5 * 1024 * 1024;
const guess = (uri: string, mime?: string | null) => (mime && TYPES[mime] ? mime : /\.png$/i.test(uri) ? "image/png" : /\.webp$/i.test(uri) ? "image/webp" : "image/jpeg");

export async function listReferences(): Promise<Reference[]> {
  const { data, error } = await supabase.from("customer_references").select("id, storage_path, title, created_at").order("created_at", { ascending: false }).limit(200);
  if (error) fail(error);
  const rows = (data ?? []) as Omit<Reference, "url">[];
  const s = rows.length ? await supabase.storage.from("customer-references").createSignedUrls(rows.map((r) => r.storage_path), 3600) : { data: [] as { path: string | null; signedUrl: string }[] };
  const m = new Map((s.data ?? []).map((x) => [x.path, x.signedUrl]));
  return rows.map((r) => ({ ...r, url: m.get(r.storage_path) ?? null }));
}

/** JPG/PNG/WebP only (declared type AND file signature), 5 MB max; stored in the user's own private folder. Returns an error message or null. */
export async function uploadReference(userId: string, file: { uri: string; mimeType?: string | null }): Promise<string | null> { return (await uploadReferenceWithId(userId, file)).error; }
/** Same, but also returns the new reference's id (AI Studio needs it to use the photo as inspiration). */
export async function uploadReferenceWithId(userId: string, file: { uri: string; mimeType?: string | null }): Promise<{ id: string | null; error: string | null }> {
  const E = (m: string) => ({ id: null, error: m });
  const type = guess(file.uri, file.mimeType), t = TYPES[type];
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await (await fetch(file.uri)).arrayBuffer()); } catch { return E("We couldn't read that image."); }
  if (bytes.length > MAX) return E("Images must be 5 MB or smaller.");
  if (!t.magic(bytes)) return E("Only JPG, PNG or WebP images are allowed.");
  const path = `${userId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.${t.ext}`;
  // Register first: the database enforces the hourly upload limit and folder ownership before any bytes are stored.
  const ins = await supabase.from("customer_references").insert({ user_id: userId, storage_path: path, content_type: type, size_bytes: bytes.length }).select("id").single();
  if (ins.error) return E(clean(ins.error.message));
  const up = await supabase.storage.from("customer-references").upload(path, bytes, { contentType: type, upsert: false });
  if (up.error) { await supabase.from("customer_references").delete().eq("id", ins.data.id); return E("The image couldn't be uploaded. Please try again."); }
  return { id: ins.data.id as string, error: null };
}
export async function deleteReference(r: { id: string; storage_path: string }) {
  await supabase.storage.from("customer-references").remove([r.storage_path]);
  const { error } = await supabase.from("customer_references").delete().eq("id", r.id); if (error) fail(error);
}
