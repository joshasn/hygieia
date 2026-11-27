"use client";
import { useEffect } from "react";

/**
 * Supabase sends reset-password links to the Site URL when our requested redirect isn't on its allow-list.
 * If a recovery link lands on ANY page, forward it (with its tokens) to the "Choose a new password" page.
 */
export function RecoveryRedirect() {
  useEffect(() => {
    const { hash, pathname, search } = window.location;
    const isRecovery = /[#&]type=recovery\b/.test(hash) || (/[?&]type=recovery\b/.test(search));
    if (isRecovery && pathname !== "/reset-password") window.location.replace(`/reset-password${search}${hash}`);
  }, []);
  return null;
}
