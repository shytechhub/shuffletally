/** Dial codes offered on the sign-in screen. Default is picked from the device time zone. */
export const COUNTRIES = [
  { id: 'US', dial: '1', flag: '🇺🇸' },
  { id: 'IN', dial: '91', flag: '🇮🇳' },
  { id: 'CA', dial: '1', flag: '🇨🇦' },
  { id: 'GB', dial: '44', flag: '🇬🇧' },
  { id: 'AU', dial: '61', flag: '🇦🇺' },
  { id: 'AE', dial: '971', flag: '🇦🇪' },
  { id: 'SG', dial: '65', flag: '🇸🇬' },
] as const;

export type CountryId = (typeof COUNTRIES)[number]['id'];

export function defaultCountry(): CountryId {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta') return 'IN';
  if (tz === 'Europe/London') return 'GB';
  if (tz.startsWith('Australia/')) return 'AU';
  if (tz === 'Asia/Dubai') return 'AE';
  if (tz === 'Asia/Singapore') return 'SG';
  if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina)/.test(tz))
    return 'CA';
  return 'US';
}
