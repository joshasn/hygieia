import * as DocumentPicker from "expo-document-picker";
import { supabase } from "./supabase";

export type AppStatus = "draft" | "submitted" | "under_review" | "info_required" | "approved" | "rejected" | "suspended";
export type BusinessType = "solo_professional" | "home_based" | "salon" | "studio" | "multi_location";
export type ApplicantRole = "owner" | "co_owner" | "authorized_representative";
export type DayHours = { weekday: number; opens: string | null; closes: string | null; is_closed: boolean };

export type Application = {
  id: string; status: AppStatus; previous_application_id: string | null;
  legal_name: string | null; applicant_email: string | null; applicant_phone: string | null; applicant_city: string | null; applicant_province: string | null; applicant_role: ApplicantRole | null;
  business_name: string | null; category_slugs: string[]; description: string | null; street_address: string | null; barangay: string | null;
  city_municipality: string | null; province: string | null; region: string | null; business_phone: string | null; business_email: string | null;
  social_links: Record<string, string>; website: string | null;
  business_type: BusinessType | null; team_size: number | null; services_offered: string[]; monthly_appointments_estimate: number | null; operating_hours: DayHours[] | null;
  terms_accepted_at: string | null; privacy_accepted_at: string | null;
  submitted_at: string | null; reviewed_at: string | null; decision_reason: string | null; requested_info: string | null; approved_at: string | null; business_id: string | null;
  created_at: string; updated_at: string;
};
export type Requirement = { id: string; doc_type: string; label: string; description: string | null; is_required: boolean };
export type AppDocument = { id: string; doc_type: string; file_name: string; mime_type: string; size_bytes: number; storage_path: string };
export type ReviewEntry = { id: string; action: string; reason: string | null; created_at: string; to_status: AppStatus | null };
export type AppNotification = { id: string; type: string; title: string; body: string | null; application_id: string | null; appointment_id: string | null; read_at: string | null; created_at: string };

/** Customer-facing copy for each status (the wording is part of the product spec). */
export const STATUS_COPY: Record<AppStatus, { label: string; message: string }> = {
  draft: { label: "Draft", message: "Your application isn't submitted yet. Complete it to send it for review." },
  submitted: { label: "Submitted", message: "Your business application has been received." },
  under_review: { label: "Under review", message: "Our team is reviewing your application." },
  info_required: { label: "Additional information required", message: "We need additional information before we can approve your business account." },
  approved: { label: "Approved", message: "Congratulations! Your business account has been approved. You can now set up your HYGIEIA Business Workspace." },
  rejected: { label: "Not approved", message: "Unfortunately, your application was not approved. You can review the reason and contact support if you have questions." },
  suspended: { label: "Suspended", message: "Your business account has been suspended. Review the reason below and contact support." },
};

const MAX_BYTES = 10 * 1024 * 1024;
export const ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];

/** Most recent application first. */
export async function fetchMyApplications(userId: string): Promise<Application[]> {
  const { data } = await supabase.from("business_applications").select("*").eq("applicant_id", userId).order("created_at", { ascending: false });
  return (data ?? []) as Application[];
}
export async function fetchApplication(id: string): Promise<Application | null> {
  const { data } = await supabase.from("business_applications").select("*").eq("id", id).maybeSingle();
  return (data as Application) ?? null;
}
export async function startApplication(previousId?: string): Promise<{ id: string } | { error: string }> {
  const { data, error } = await supabase.rpc("start_application", { p_previous: previousId ?? null });
  return error ? { error: error.message } : { id: data as string };
}
export const saveApplication = (id: string, patch: Record<string, unknown>) => supabase.from("business_applications").update(patch).eq("id", id);
export async function submitApplication(id: string): Promise<{ ok: true } | { error: string }> {
  const { error } = await supabase.rpc("submit_application", { p_id: id });
  return error ? { error: error.message } : { ok: true };
}
export const deleteDraft = (id: string) => supabase.from("business_applications").delete().eq("id", id).eq("status", "draft");

export async function fetchRequirements(type: BusinessType): Promise<Requirement[]> {
  const { data } = await supabase.from("business_verification_requirements").select("id, doc_type, label, description, is_required").eq("business_type", type).eq("is_active", true).order("sort_order");
  return (data ?? []) as Requirement[];
}
export async function fetchDocuments(appId: string): Promise<AppDocument[]> {
  const { data } = await supabase.from("business_application_documents").select("id, doc_type, file_name, mime_type, size_bytes, storage_path").eq("application_id", appId).order("created_at");
  return (data ?? []) as AppDocument[];
}
export async function fetchReviewHistory(appId: string): Promise<ReviewEntry[]> {
  const { data } = await supabase.from("business_application_reviews").select("id, action, reason, created_at, to_status").eq("application_id", appId).order("created_at", { ascending: false });
  return (data ?? []) as ReviewEntry[];
}

/** Picks a file, validates type/size on-device, uploads to the PRIVATE bucket and records it. Server re-validates. */
export async function pickAndUploadDocument(appId: string, userId: string, docType: string): Promise<{ ok: true } | { error: string } | { cancelled: true }> {
  const res = await DocumentPicker.getDocumentAsync({ type: ALLOWED_MIME, copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.[0]) return { cancelled: true };
  const f = res.assets[0];
  const mime = (f.mimeType ?? "").toLowerCase();
  if (!ALLOWED_MIME.includes(mime)) return { error: "Unsupported file type. Upload a PDF, JPG, PNG, WEBP or HEIC file." };
  if ((f.size ?? 0) > MAX_BYTES) return { error: "That file is larger than 10 MB." };
  if ((f.size ?? 1) === 0) return { error: "That file is empty." };

  const safe = f.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-80);
  const path = `${appId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`;
  const body = await (await fetch(f.uri)).arrayBuffer();
  const up = await supabase.storage.from("application-documents").upload(path, body, { contentType: mime, upsert: false });
  if (up.error) return { error: "Upload failed. Please try again." };
  const ins = await supabase.from("business_application_documents").insert({ application_id: appId, doc_type: docType, file_name: f.name, storage_path: path, mime_type: mime, size_bytes: body.byteLength, uploaded_by: userId });
  if (ins.error) { await supabase.storage.from("application-documents").remove([path]); return { error: "Couldn't save the document. The application may no longer be editable." }; }
  return { ok: true };
}
export async function removeDocument(doc: AppDocument) {
  const { error } = await supabase.from("business_application_documents").delete().eq("id", doc.id);
  if (!error) await supabase.storage.from("application-documents").remove([doc.storage_path]);
  return error;
}

// ───── notifications (in-app now; push tokens table is ready for Expo push later) ─────
export async function fetchNotifications(userId: string): Promise<AppNotification[]> {
  const { data } = await supabase.from("notifications").select("id, type, title, body, application_id, appointment_id, read_at, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(50);
  return (data ?? []) as AppNotification[];
}
export const markNotificationRead = (id: string) => supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id);
