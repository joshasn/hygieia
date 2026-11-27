# Password reset
App → "Forgot password?" → Supabase emails a link → the link opens the website page `/reset-password` ("Choose a new password")
→ `updateUser({password})`. The page handles the implicit-flow tokens the app's reset produces (URL hash), no cookies needed.

**Requirements**
1. The website must be reachable from where the email is opened. On your Mac while developing, `http://localhost:3000` works if you open the
   email on the same Mac. For a phone, set `EXPO_PUBLIC_SITE_URL` in `mobile/.env` to a URL the phone can reach (your LAN address, e.g.
   `http://192.168.x.x:3000`, or the deployed site).
2. Supabase → Authentication → URL Configuration → **Redirect URLs** must include that exact URL + `/reset-password`
   (e.g. `http://localhost:3000/reset-password`), otherwise Supabase falls back to the Site URL.
3. Supabase's built-in email sender is rate-limited (a few emails per hour); use a custom SMTP provider for production.
