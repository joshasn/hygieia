import { savePostAction } from "@/app/save-action";

/** Heart in the corner of a look. Filled = already saved to one of your boards. A plain form, so it works without JavaScript. */
export function SaveButton({ id, saved }: { id: string; saved: boolean }) {
  const heart = <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>;
  const cls = `absolute right-2 top-2 grid size-9 place-items-center rounded-full bg-paper/90 ${saved ? "text-clay" : "text-ink hover:text-clay"}`;
  return saved
    ? <span className={cls} role="img" aria-label="Saved">{heart}</span>
    : <form action={savePostAction} className="contents"><input type="hidden" name="id" value={id} /><button className={cls} aria-label="Save this look">{heart}</button></form>;
}
