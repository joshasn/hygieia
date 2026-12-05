import Link from "next/link";
import { reportPostAction } from "@/app/inspiration/[id]/actions";

const REASONS = [
  ["not_the_business_work", "Not this business’s own work"],
  ["misleading", "Misleading"],
  ["inappropriate", "Inappropriate content"],
  ["no_consent", "Shows someone without consent"],
  ["copyright", "Copyright"],
  ["other", "Something else"],
] as const;

const MESSAGE: Record<string, string> = {
  sent: "Thanks. Your report was sent to our moderators.",
  choose: "Choose a reason first.",
  error: "We couldn’t send that report. You may have reached today’s limit, or this is your own business’s post.",
};

export function ReportPost({ id, signedIn, status }: { id: string; signedIn: boolean; status?: string }) {
  const msg = status ? MESSAGE[status] : undefined;
  return (
    <details id="report" open={!!msg} className="mt-6 text-sm">
      <summary className="cursor-pointer text-stone underline underline-offset-4">Report this post</summary>
      {msg && <p role="status" className="mt-3 text-ink">{msg}</p>}
      {status !== "sent" && (signedIn ? (
        <form action={reportPostAction} className="mt-3 space-y-3">
          <input type="hidden" name="id" value={id} />
          <fieldset className="space-y-1">
            <legend className="sr-only">Reason</legend>
            {REASONS.map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="radio" name="reason" value={k} />{l}</label>)}
          </fieldset>
          <textarea name="details" maxLength={500} rows={3} placeholder="Details (optional)" className="w-full border border-line bg-paper p-2" />
          <button className="h-10 bg-ink px-5 text-ivory hover:bg-clay-dark">Send report</button>
        </form>
      ) : (
        <p className="mt-3 text-stone"><Link href={`/login?next=${encodeURIComponent(`/inspiration/${id}`)}`} className="underline underline-offset-4">Sign in</Link> to report this post.</p>
      ))}
    </details>
  );
}
