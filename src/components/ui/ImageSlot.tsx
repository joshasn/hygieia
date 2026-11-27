import Image from "next/image";

const TONES = [
  "from-[#d9c4b0] to-[#a98c77]", "from-[#e6d5c6] to-[#b9957d]", "from-[#cfd3c4] to-[#8e9a86]",
  "from-[#dccfc8] to-[#9d8279]", "from-[#e9ddd0] to-[#c3a58c]", "from-[#d4cbc2] to-[#8b7d72]",
];

/**
 * Photography slot. Renders the real image when `src` is provided (next/image),
 * otherwise a clearly-marked tonal placeholder — never a fake photo.
 */
export function ImageSlot({
  src, alt, seed = 0, ratio = "aspect-[4/5]", label = "Photo placeholder", className = "", priority = false,
}: { src?: string | null; alt: string; seed?: number; ratio?: string; label?: string; className?: string; priority?: boolean }) {
  if (src) {
    return (
      <div className={`relative overflow-hidden ${ratio} ${className}`}>
        <Image src={src} alt={alt} fill sizes="(min-width:768px) 33vw, 100vw" className="object-cover" priority={priority} />
      </div>
    );
  }
  return (
    <div role="img" aria-label={alt}
         className={`relative overflow-hidden bg-gradient-to-br ${TONES[seed % TONES.length]} ${ratio} ${className}`}>
      <span className="absolute left-3 bottom-3 eyebrow !text-ink/60">{label}</span>
    </div>
  );
}
