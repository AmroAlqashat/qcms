// Arabic-Indic (٠-٩) and Persian (۰-۹) digits -> 0-9.
export function toLatinDigits(value: string) {
  return value.replace(/[٠-٩۰-۹]/g, (d) =>
    String(d.charCodeAt(0) - (d <= '٩' ? 0x660 : 0x6f0)),
  );
}
