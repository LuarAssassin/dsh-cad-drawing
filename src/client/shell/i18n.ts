import enJson from "../../../locale/en.json";
import zhJson from "../../../locale/zh.json";

export type LocaleBundle = typeof enJson;

export const LOCALE_BUNDLES: Record<"en" | "zh", LocaleBundle> = {
  en: enJson,
  zh: zhJson,
};

function flattenRecord(
  input: Record<string, unknown>,
  prefix = "",
  out: Record<string, string> = {},
): Record<string, string> {
  for (const [key, value] of Object.entries(input)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      out[nextKey] = value;
    } else if (typeof value === "object" && value !== null) {
      flattenRecord(value as Record<string, unknown>, nextKey, out);
    }
  }
  return out;
}

export const FLAT_LOCALE_BUNDLES: Record<
  "en" | "zh",
  Record<string, string>
> = {
  en: flattenRecord(enJson),
  zh: flattenRecord(zhJson),
};

export function getLocaleBundle(locale?: string): LocaleBundle {
  const normalized = (locale ?? "en").toLowerCase();
  if (normalized.startsWith("zh")) {
    return LOCALE_BUNDLES.zh;
  }
  return LOCALE_BUNDLES.en;
}
