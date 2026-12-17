import { Bi } from '../i18n/Bi';
import type { StringKey } from '../i18n/strings';
import type { BookingMode } from '../api/bookings';
import { bilingualInvalidHandler, clearCustomValidity } from '../i18n/validation';

// What the member tells us about the crop a booking product (GLT) is for. Asked at checkout, once
// per booking product in the cart. Option 1: a crop is standing. Option 2: no crop yet, planning.
export interface BookingDraft {
  mode: BookingMode;
  cropName: string;
  cropAge: string;
  variety: string;
  extent: string;
  note: string;
  files: File[];
}

export const emptyBookingDraft = (): BookingDraft => ({ mode: 'EXISTING_CROP', cropName: '', cropAge: '', variety: '', extent: '', note: '', files: [] });

export function bookingDraftComplete(d: BookingDraft): boolean {
  if (d.mode === 'PLANNING') return true;
  return [d.cropName, d.cropAge, d.variety, d.extent].every((v) => v.trim().length > 0) && d.cropName.trim().length >= 2;
}

export function BookingDetails({ draft, onChange }: { draft: BookingDraft; onChange: (next: BookingDraft) => void }) {
  const existing = draft.mode === 'EXISTING_CROP';
  const set = (patch: Partial<BookingDraft>) => onChange({ ...draft, ...patch });
  const field = (key: 'cropName' | 'cropAge' | 'variety' | 'extent', label: StringKey, max: number) => (
    <label>
      <Bi id={label} />
      <input
        value={draft[key]}
        required
        maxLength={max}
        onChange={(e) => {
          clearCustomValidity(e);
          set({ [key]: e.target.value });
        }}
        onInvalid={bilingualInvalidHandler}
      />
    </label>
  );
  return (
    <>
      <div className="field-label">
        <Bi id="bookingModeLabel" />
      </div>
      <div className="option-list" role="radiogroup">
        <label className={`option-card${existing ? ' selected' : ''}`}>
          <input type="radio" checked={existing} onChange={() => set({ mode: 'EXISTING_CROP' })} />
          <span className="label">
            <Bi id="bookingModeExisting" />
          </span>
        </label>
        <label className={`option-card${!existing ? ' selected' : ''}`}>
          <input type="radio" checked={!existing} onChange={() => set({ mode: 'PLANNING' })} />
          <span className="label">
            <Bi id="bookingModePlanning" />
          </span>
        </label>
      </div>
      {existing && (
        <>
          {field('cropName', 'bookingCropName', 80)}
          {field('cropAge', 'bookingCropAge', 40)}
          {field('variety', 'bookingVariety', 80)}
          {field('extent', 'bookingExtent', 40)}
          <label>
            <Bi id="bookingPhotos" />
            <input type="file" accept="image/*" multiple onChange={(e) => set({ files: Array.from(e.target.files ?? []).slice(0, 6) })} />
          </label>
        </>
      )}
      <label>
        <Bi id="bookingNote" />
        <textarea rows={2} maxLength={500} value={draft.note} onChange={(e) => set({ note: e.target.value })} />
      </label>
    </>
  );
}
