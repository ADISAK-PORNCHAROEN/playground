import { useEffect, useState } from "react";
import { isWorkbenchLocale, type WorkbenchLocale } from "./messages";

const localeStorageKey = "playground.locale";

export function useWorkbenchLocale() {
  const [locale, setLocale] = useState<WorkbenchLocale>("en");
  useEffect(() => {
    queueMicrotask(() => {
      try {
        const value = window.localStorage.getItem(localeStorageKey);
        setLocale(isWorkbenchLocale(value) ? value : "en");
      } catch {
        setLocale("en");
      }
    });
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    return () => { document.documentElement.lang = "en"; };
  }, [locale]);

  function selectLocale(nextLocale: WorkbenchLocale) {
    setLocale(nextLocale);
    try { window.localStorage.setItem(localeStorageKey, nextLocale); } catch { return; }
  }

  return { locale, selectLocale };
}
