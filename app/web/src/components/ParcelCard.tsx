import { cropDetailsPayload, cropSummary, type CropDetail } from '../lib/cropAge';
import { CropDetailsFields } from './CropDetailsFields';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { updateFarm, type FarmLand } from '../api/farms';
import type { SoilSample } from '../api/soilLab';
import { Bi, BiValue } from '../i18n/Bi';
import { strings, sampleStatusLabel } from '../i18n/strings';
import { CropChips } from './CropChips';
import type { Crop } from '../api/configuration';

// One fact about the parcel: a picture, the value, and what it is in both languages.
function Tile({ icon, caption, children }: { icon: string; caption?: { en: string; te: string }; children: ReactNode }) {
  return (
    <div className="parcel-tile">
      <span className="parcel-icon" aria-hidden="true">
        {icon}
      </span>
      {children}
      {caption && (
        <small className="hint">
          {caption.en} / {caption.te}
        </small>
      )}
    </div>
  );
}

function ActionFace({ icon, text }: { icon: string; text: { en: string; te: string } }) {
  return (
    <>
      <span className="parcel-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="bi-en">{text.en}</span>
      <span className="bi-te">{text.te}</span>
    </>
  );
}

// One parcel on the dashboard: its details (editable in place), the crops it grows, its soil tests
// with a one-tap request for another, and Delete.
export function ParcelCard({
  farm,
  samples,
  crops: cropList,
  removing,
  onUpdated,
  onDelete,
}: {
  farm: FarmLand;
  samples: SoilSample[];
  crops: Crop[];
  removing: boolean;
  onUpdated: (farm: FarmLand) => void;
  onDelete: (farm: FarmLand) => void;
}) {
  const { session } = useAuth();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [label, setLabel] = useState(farm.label);
  const [address, setAddress] = useState(farm.address);
  const [size, setSize] = useState(String(farm.landSizeAcres));
  const [crops, setCrops] = useState<string[]>(farm.primaryCrops);
  const [details, setDetails] = useState<Record<string, CropDetail>>(farm.cropDetails ?? {});

  function startEdit() {
    setLabel(farm.label);
    setAddress(farm.address);
    setSize(String(farm.landSizeAcres));
    setCrops(farm.primaryCrops);
    setDetails(farm.cropDetails ?? {});
    setError(null);
    setEditing(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!session) return;
    if (crops.length === 0) {
      setError(`${strings.cropsRequired.en} / ${strings.cropsRequired.te}`);
      return;
    }
    setSaving(true);
    setError(null);
    const cropDetails = cropDetailsPayload(crops, details);
    const hadDetails = Object.keys(farm.cropDetails ?? {}).length > 0;
    try {
      const updated = await updateFarm(session.accessToken, farm.id, {
        label: label.trim(),
        address: address.trim(),
        landSizeAcres: Number(size),
        primaryCrops: crops,
        // sent empty only to clear what was there
        ...(cropDetails.length > 0 || hadDetails ? { cropDetails } : {}),
      });
      onUpdated(updated);
      setEditing(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.genericError.en} / ${strings.genericError.te}`);
    } finally {
      setSaving(false);
    }
  }

  const addedOn = new Date(farm.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const mine = [...samples].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="farm-item">
      {editing ? (
        <form onSubmit={save}>
          {error && <div className="error-banner">{error}</div>}
          <small className="hint">
            {strings.parcelAddedOn.en.replace('{date}', addedOn)} / {strings.parcelAddedOn.te.replace('{date}', addedOn)}
          </small>
          <label>
            <Bi id="parcelLabelField" />
            <input value={label} onChange={(e) => setLabel(e.target.value)} minLength={2} required />
          </label>
          <label>
            <Bi id="addressField" />
            <input value={address} onChange={(e) => setAddress(e.target.value)} minLength={5} required />
          </label>
          <label>
            <Bi id="landSizeField" />
            <input type="number" step="0.01" min="0.01" value={size} onChange={(e) => setSize(e.target.value)} required />
          </label>
          <div>
            <Bi id="cropsPickLabel" />
            <CropChips crops={cropList} value={crops} onChange={setCrops} />
          </div>
          <CropDetailsFields crops={crops} known={cropList} value={details} onChange={setDetails} />
          <div className="button-row">
            <button type="submit" disabled={saving}>
              {saving ? <BiValue value={strings.savingParcel} /> : <Bi id="saveParcelButton" />}
            </button>
            <button type="button" className="secondary" onClick={() => setEditing(false)} disabled={saving}>
              <Bi id="cancelButton" />
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="label">{farm.label}</div>
          <div className="parcel-tiles">
            <Tile icon="📏" caption={strings.parcelTileSize}>
              {farm.landSizeAcres} {strings.parcelTileAcres.en} / {strings.parcelTileAcres.te}
            </Tile>
            {farm.primaryCrops.map((name) => {
              const line = cropSummary(farm, name);
              return (
                <Tile icon="🌱" key={name}>
                  <strong>{name}</strong>
                  {line && (
                    <small className="hint">
                      {line.en} / {line.te}
                    </small>
                  )}
                </Tile>
              );
            })}
            <Tile icon="📍" caption={strings.parcelTileAddress}>
              {farm.address}
            </Tile>
            <Tile icon="📅" caption={strings.parcelTileAdded}>
              {addedOn}
            </Tile>
          </div>

          <div className="parcel-actions">
            {farm.latitude != null && farm.longitude != null && (
              <a href={`https://www.google.com/maps?q=${farm.latitude},${farm.longitude}`} target="_blank" rel="noopener noreferrer" className="parcel-action">
                <ActionFace icon="🗺️" text={strings.parcelTileMap} />
              </a>
            )}
            <Link to={`/soil-samples?parcel=${farm.id}`} className="parcel-action" title={`${strings.parcelRequestSoilTest.en} / ${strings.parcelRequestSoilTest.te}`}>
              <ActionFace icon="🧪" text={strings.parcelTileSoilTest} />
            </Link>
            <button type="button" className="parcel-action" onClick={startEdit}>
              <ActionFace icon="✏️" text={strings.parcelEditButton} />
            </button>
            <button type="button" className="parcel-action" onClick={() => onDelete(farm)} disabled={removing}>
              <ActionFace icon="🗑️" text={strings.parcelDeleteButton} />
            </button>
          </div>

          {/* soil tests stay folded away until wanted, to keep the list short */}
          {mine.length > 0 && (
            <details className="parcel-soil">
              <summary>
                🧪 {strings.parcelSoilHeading.en} / {strings.parcelSoilHeading.te} ({mine.length})
              </summary>
              <ul className="plain-list">
                {mine.slice(0, 3).map((s) => {
                  const status = sampleStatusLabel(s.status);
                  return (
                    <li key={s.id}>
                      <Link to={`/soil-samples/${s.id}`} className="link-button">
                        {s.sampleCode}
                      </Link>{' '}
                      <small className="hint">
                        {status.en} / {status.te}
                      </small>
                      {s.status === 'REPORT_AVAILABLE' && s.reportUrl && (
                        <>
                          {' '}
                          <a href={s.reportUrl} target="_blank" rel="noopener noreferrer" className="link-button">
                            {strings.viewReportLink.en} / {strings.viewReportLink.te}
                          </a>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
              {mine.length > 3 && (
                <Link to="/soil-samples" className="link-button">
                  <Bi id="parcelAllSoilTests" />
                </Link>
              )}
            </details>
          )}
        </>
      )}
    </div>
  );
}
