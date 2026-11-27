import QRCode from "qrcode";
import { SITE } from "@/config/site";
import { anyStoreLive } from "@/config/app-links";

/**
 * QR points at {SITE_URL}/download — a smart link that sends iPhones to the App Store and Android
 * to Google Play (see app/download/route.ts), so one code works for everyone and survives URL changes.
 */
export async function QrCode({ size = 168 }: { size?: number }) {
  if (!anyStoreLive) {
    return (
      <div style={{ width: size, height: size }} className="grid place-items-center border border-dashed border-current/40 p-4 text-center text-xs opacity-80">
        QR code appears here when the app launches
      </div>
    );
  }
  const svg = await QRCode.toString(`${SITE.url}/download`, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#1b1816", light: "#faf7f2" } });
  return <div style={{ width: size, height: size }} role="img" aria-label="QR code to download the HYGIEIA app" className="[&>svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}
