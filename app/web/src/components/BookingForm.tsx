import { useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { createBooking, uploadBookingPhoto, type BookingMode } from '../api/bookings';
import { Bi, BiValue } from '../i18n/Bi';
import { strings } from '../i18n/strings';
import { shrinkImage } from '../lib/image';
import { bilingualInvalidHandler, clearCustomValidity } from '../i18n/validation';

// The form for a booking-type product (GLT): option 1 a crop is standing (name, age, variety,
// extent, photos), option 2 no crop yet and only planning.
export function BookingForm({ productId }: { productId: string }) {
  const { session } = useAuth();
  const [mode, setMode] = useState<BookingMode>('EXISTING_CROP');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (session?.role !== 'MEMBER') return <BiValue value={strings.bookingNeedLogin} as="p" className="hint" />;
  if (done) {
    return (
      <div className="payment-strip" role="status">
        ✓ <BiValue value={strings.bookingDone} />
      </div>
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (k: string) => String(data.get(k) ?? '').trim();
    setBusy(true);
    setError(null);
    try {
      const booking = await createBooking(session.accessToken, {
        productId,
        mode,
        ...(mode === 'EXISTING_CROP'
          ? { cropName: text('cropName'), cropAge: text('cropAge'), variety: text('variety'), extent: text('extent') }
          : {}),
        ...(text('note') ? { note: text('note') } : {}),
      });
      const files = mode === 'EXISTING_CROP' ? Array.from((form.elements.namedItem('photos') as HTMLInputElement)?.files ?? []).slice(0, 6) : [];
      for (const f of files) {
        try {
          await uploadBookingPhoto(session.accessToken, booking.id, await shrinkImage(f));
        } catch {
          // the request is already saved; a photo that fails is not worth losing it
        }
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.couldNotSendBooking.en} / ${strings.couldNotSendBooking.te}`);
    } finally {
      setBusy(false);
    }
  }

  const existing = mode === 'EXISTING_CROP';
  const field = (name: string, label: keyof typeof strings, max: number) => (
    <label>
      <Bi id={label} />
      <input name={name} required maxLength={max} onChange={clearCustomValidity} onInvalid={bilingualInvalidHandler} />
    </label>
  );
  return (
    <form onSubmit={handleSubmit}>
      <Bi id="bookingFormHeading" as="h2" />
      {error && <div className="error-banner">{error}</div>}
      <div className="field-label">
        <Bi id="bookingModeLabel" />
      </div>
      <div className="option-list" role="radiogroup">
        <label className={`option-card${existing ? ' selected' : ''}`}>
          <input type="radio" name="mode" checked={existing} onChange={() => setMode('EXISTING_CROP')} />
          <span className="label">
            <Bi id="bookingModeExisting" />
          </span>
        </label>
        <label className={`option-card${!existing ? ' selected' : ''}`}>
          <input type="radio" name="mode" checked={!existing} onChange={() => setMode('PLANNING')} />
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
            <input name="photos" type="file" accept="image/*" multiple />
          </label>
        </>
      )}
      <label>
        <Bi id="bookingNote" />
        <textarea name="note" rows={2} maxLength={500} />
      </label>
      <BiValue value={strings.bookingHint} as="p" className="hint" />
      <button type="submit" disabled={busy}>
        {busy ? <BiValue value={strings.bookingSending} /> : <Bi id="bookingSubmit" />}
      </button>
    </form>
  );
}
