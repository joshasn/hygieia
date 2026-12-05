import * as ImagePicker from "expo-image-picker";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { useAuth } from "./auth";
import { uploadReferenceWithId } from "./boards";
import { Generation, Preferences, StudioApiError, StudioCategory, Usage, acceptConsent, fetchCategories, fetchUsage, generate, getGeneration, listGenerations, newKey, savedIds, setSaved, studioAvailable } from "./studio";

/** All state and actions for the AI Studio tab. Real data only: nothing here fabricates an image or a history entry. */
export function useStudioWorkspace() {
  const { session } = useAuth();
  const [cats, setCats] = useState<StudioCategory[]>([]); const [usage, setUsage] = useState<Usage | null>(null); const [available, setAvailable] = useState<boolean | null>(null);
  const [desc, setDesc] = useState(""); const [prefs, setPrefs] = useState<Preferences>({});
  const [ref, setRef] = useState<{ id: string; uri: string } | null>(null); const [refBusy, setRefBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState<null | "create" | "refine">(null); const [err, setErr] = useState<string | null>(null); const [touched, setTouched] = useState(false);
  const [current, setCurrent] = useState<Generation | null>(null); const [saved, setSavedSet] = useState<Set<string>>(new Set());
  const [history, setHistory] = useState<Generation[]>([]); const [loaded, setLoaded] = useState(false);
  const abort = useRef<AbortController | null>(null); const keyRef = useRef<string | null>(null); const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    const [c2, u, a, h, s] = await Promise.all([fetchCategories(), fetchUsage(), studioAvailable(), session ? listGenerations(20).catch(() => []) : Promise.resolve([]), session ? savedIds() : Promise.resolve(new Set<string>())]);
    setCats(c2); setUsage(u); setAvailable(a); setHistory(h.filter((g) => g.status === "completed")); setSavedSet(s); setLoaded(true);
  }, [session]);
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  const pickReference = async (camera: boolean) => {
    if (!session) return; setErr(null);
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { setErr(camera ? "Camera access is needed to take a photo." : "Photo access is needed to choose a photo."); return; }
    const r = await (camera ? ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8 }) : ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 }));
    if (r.canceled || !r.assets[0]) return;
    setRefBusy(true);
    const up = await uploadReferenceWithId(session.user.id, { uri: r.assets[0].uri, mimeType: r.assets[0].mimeType });
    setRefBusy(false);
    if (up.error || !up.id) { setErr(up.error ?? "That photo couldn't be added."); return; }
    setRef({ id: up.id, uri: r.assets[0].uri });
  };

  const consented = !!usage?.consented;
  const hasInput = desc.trim().length > 2 || !!prefs.style || !!prefs.colors?.length || !!prefs.shape || !!prefs.length;
  const outOfDesigns = !!usage && usage.monthly_used >= usage.monthly_limit;
  const blocked = available === false ? "AI Studio isn't switched on yet, so designs can't be created right now." : usage && !usage.enabled ? "AI Studio is temporarily unavailable. Please try again later."
    : outOfDesigns ? `You've used all your designs for this month. Your allowance resets on ${new Date(usage!.resets_at).toLocaleDateString("en-PH", { month: "long", day: "numeric" })}.` : null;

  const run = async (kind: "create" | "refine", input: Parameters<typeof generate>[0]) => {
    if (inFlight.current) return; // duplicate-tap guard
    inFlight.current = true; setErr(null); setBusy(kind);
    try {
      if (!consented) { await acceptConsent(); setUsage(await fetchUsage()); }
      const ctl = new AbortController(); abort.current = ctl; keyRef.current = keyRef.current ?? newKey();
      const r = await generate({ ...input, key: keyRef.current }, ctl.signal); keyRef.current = null;
      const g = await getGeneration(r.generationId); setCurrent(g); setTouched(false);
      await refresh();
    } catch (e: any) {
      // Unknown outcome (network / still running): keep the key so a retry can never create or charge twice.
      if (!(e instanceof StudioApiError) || !["network", "in_progress", "cancelled"].includes(e.code)) keyRef.current = null;
      setErr(e instanceof StudioApiError && e.code === "cancelled" ? "Cancelled. If the design had already finished you'll find it in your gallery." : e.message);
      setUsage(await fetchUsage());
    } finally { setBusy(null); abort.current = null; inFlight.current = false; }
  };

  const clean = (): Preferences => ({ ...prefs, aesthetic: prefs.aesthetic?.trim() || undefined, avoid: prefs.avoid?.trim() || undefined });
  const create = () => {
    setTouched(true);
    if (!hasInput || blocked || (!consented && !agree)) return;
    run("create", { type: "create", description: desc.trim(), preferences: clean(), referenceId: ref?.id, sessionId: null });
  };
  const regenerate = () => {
    if (!current) return;
    if (current.generation_type === "refine" && current.parent_generation_id) run("refine", { type: "refine", parentId: current.parent_generation_id, instruction: current.input_description ?? "", preferences: current.preferences });
    else run("create", { type: "create", description: current.input_description ?? desc.trim(), preferences: current.preferences, referenceId: current.reference_id, sessionId: current.session_id });
  };
  const refine = (text: string) => { if (current && text.trim().length >= 3) run("refine", { type: "refine", parentId: current.id, instruction: text.trim(), preferences: current.preferences, referenceId: null }); };
  const toggleSaved = async (g: Generation) => {
    const next = !saved.has(g.id); const s = new Set(saved); next ? s.add(g.id) : s.delete(g.id); setSavedSet(s);
    try { await setSaved(g.id, next, g.title); } catch (e: any) { setSavedSet(new Set(saved)); setErr(e.message); }
  };
  const open = (g: Generation) => { setCurrent(g); setErr(null); };

  return { session, cats, usage, available, desc, setDesc, prefs, setPrefs, ref, setRef, refBusy, pickReference, agree, setAgree, consented, busy, err, setErr, touched, hasInput,
    blocked, current, setCurrent, open, saved, history, loaded, create, regenerate, refine, toggleSaved, cancel: () => abort.current?.abort(), retryable: !!keyRef.current, refresh };
}
export type Workspace = ReturnType<typeof useStudioWorkspace>;
