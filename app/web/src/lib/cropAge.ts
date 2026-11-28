import { strings } from '../i18n/strings';

// What is known about a crop on a parcel, for the farmer, moderator and expert. When the farmer
// said when it was planted, that is its age; otherwise it is how long it has been on the parcel.
// Parcels made before crop dates were kept have none: they count from the parcel's own creation.
// A crop that is not on the parcel has no age (a case can name any crop).
const DAY_MS = 86_400_000;

// "12 days on this parcel / ఈ స్థలంలో 12 రోజులు"; atReport: counted on the day the problem was reported.
export function cropAgeText(days: number, atReport = false): { en: string; te: string } {
  if (atReport) {
    if (days === 0) return strings.cropAgeSameDay;
    if (days === 1) return strings.cropAgeOneDayAtReport;
    return { en: strings.cropAgeDaysAtReport.en.replace('{n}', String(days)), te: strings.cropAgeDaysAtReport.te.replace('{n}', String(days)) };
  }
  if (days === 0) return strings.cropAgeToday;
  if (days === 1) return strings.cropAgeOneDay;
  return { en: strings.cropAgeDays.en.replace('{n}', String(days)), te: strings.cropAgeDays.te.replace('{n}', String(days)) };
}

export function cropAgeDays(
  parcel: { cropAddedAt?: Record<string, string> | null; createdAt?: string; primaryCrops?: string[] } | null | undefined,
  cropName: string | null | undefined,
  asOf: number = Date.now(),
): number | null {
  if (!parcel || !cropName) return null;
  const key = cropName.trim().toLowerCase();
  const dated = parcel.cropAddedAt?.[key];
  const listed = !!parcel.primaryCrops?.some((c) => c.trim().toLowerCase() === key);
  const iso = dated ?? (listed ? parcel.createdAt : undefined);
  const added = iso ? new Date(iso).getTime() : NaN;
  if (Number.isNaN(added)) return null;
  return Math.max(0, Math.floor((asOf - added) / DAY_MS));
}

export type CropStatus = 'PLANTED' | 'PLANNED';

// All optional. date is YYYY-MM-DD: the day it was planted, or the day the farmer plans to plant.
export interface CropDetail {
  variety?: string;
  status?: CropStatus;
  date?: string;
}

export const cropKey = (name: string) => name.trim().toLowerCase();

// A crop is typed by the farmer, so look only at the record's own keys ("constructor" is a name too).
export function cropDetailOf(record: Record<string, CropDetail> | null | undefined, cropName: string): CropDetail | undefined {
  const key = cropKey(cropName);
  return record && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}

// Calendar days, so "planted on the 3rd" gives the same number all day long.
const dayOfDate = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const dayOfMoment = (ms: number) => {
  const d = new Date(ms);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
};
export const plantAgeFromDate = (date: string, asOf: number = Date.now()) => dayOfMoment(asOf) - dayOfDate(date);
export const dateForPlantAge = (days: number, asOf: number = Date.now()) => new Date((dayOfMoment(asOf) - days) * DAY_MS).toISOString().slice(0, 10);

const formatDay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const fill = (value: { en: string; te: string }, token: string, text: string) => ({
  en: value.en.replace(token, () => text),
  te: value.te.replace(token, () => text),
});

function plantAgeText(days: number, atReport: boolean) {
  if (days === 0) return atReport ? strings.cropPlantedSameDay : strings.cropPlantedToday;
  if (days === 1) return atReport ? strings.cropPlantAgeOneDayAtReport : strings.cropPlantAgeOneDay;
  return fill(atReport ? strings.cropPlantAgeDaysAtReport : strings.cropPlantAgeDays, '{n}', String(days));
}

// One line about a crop: its variety, then its plant age or planting plan, or else how long it has
// been on the parcel. null when there is nothing to say.
export function cropSummary(
  parcel: (Parameters<typeof cropAgeDays>[0] & { cropDetails?: Record<string, CropDetail> | null }) | null | undefined,
  cropName: string | null | undefined,
  asOf: number = Date.now(),
  atReport = false,
): { en: string; te: string } | null {
  if (!parcel || !cropName) return null;
  const detail = cropDetailOf(parcel.cropDetails, cropName);
  const parts: { en: string; te: string }[] = [];
  if (detail?.variety) parts.push(fill(strings.cropVarietyIs, '{v}', detail.variety));
  if (detail?.status === 'PLANTED') {
    if (!detail.date) parts.push(strings.cropPlanted);
    else if (plantAgeFromDate(detail.date, asOf) >= 0) parts.push(plantAgeText(plantAgeFromDate(detail.date, asOf), atReport));
  } else if (detail?.status === 'PLANNED') {
    parts.push(detail.date ? fill(strings.cropPlanningOn, '{date}', formatDay(detail.date)) : strings.cropPlanning);
  } else {
    const days = cropAgeDays(parcel, cropName, asOf);
    if (days !== null) parts.push(cropAgeText(days, atReport));
  }
  return parts.length ? { en: parts.map((p) => p.en).join(' · '), te: parts.map((p) => p.te).join(' · ') } : null;
}

// What the form holds -> what is sent: only crops that are chosen and say something.
export function cropDetailsPayload(crops: string[], drafts: Record<string, CropDetail>) {
  return crops.flatMap((crop) => {
    const d = cropDetailOf(drafts, crop);
    const variety = d?.variety?.trim();
    if (!variety && !d?.status) return [];
    return [{ crop, ...(variety ? { variety } : {}), ...(d?.status ? { status: d.status } : {}), ...(d?.status && d.date ? { date: d.date } : {}) }];
  });
}

// The moment to count a case's crop age to: when the problem was reported (or now, for a draft).
export function reportedAt(c: { submittedAt: string | null }): number {
  return c.submittedAt ? new Date(c.submittedAt).getTime() : Date.now();
}
