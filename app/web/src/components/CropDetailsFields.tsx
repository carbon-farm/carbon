import { Bi, biInline } from '../i18n/Bi';
import type { Crop } from '../api/configuration';
import { cropLabel } from '../lib/crops';
import { cropDetailOf, cropKey, cropSummary, dateForPlantAge, plantAgeFromDate, type CropDetail, type CropStatus } from '../lib/cropAge';

const MAX_AGE_DAYS = 36_500; // timber trees live for decades

// Variety and planting for each crop chosen on a parcel. Every field is optional, and each crop
// stays folded so the form is no longer for someone who skips this.
export function CropDetailsFields({
  crops,
  known,
  value,
  onChange,
}: {
  crops: string[];
  known: Crop[];
  value: Record<string, CropDetail>;
  onChange: (next: Record<string, CropDetail>) => void;
}) {
  if (crops.length === 0) return null;
  const label = (name: string) => {
    const crop = known.find((c) => cropKey(c.name) === cropKey(name));
    return crop ? cropLabel(crop) : name;
  };

  return (
    <div className="field-group">
      <Bi id="cropDetailsHeading" as="strong" />
      <Bi id="cropDetailsHint" as="small" className="hint" />
      {crops.map((name) => {
        const detail = cropDetailOf(value, name) ?? {};
        const set = (patch: CropDetail) => onChange({ ...value, [cropKey(name)]: { ...detail, ...patch } });
        // changing between "planted" and "planning" drops the date: it meant something else
        const pick = (status: CropStatus) => set({ status: detail.status === status ? undefined : status, date: undefined });
        const said = detail.variety || detail.status ? cropSummary({ cropDetails: value }, name) : null;
        const choice = (status: CropStatus, id: 'cropPlantedChoice' | 'cropPlannedChoice') => (
          <button type="button" className={detail.status === status ? 'chip-on' : 'secondary'} aria-pressed={detail.status === status} onClick={() => pick(status)}>
            <Bi id={id} />
          </button>
        );
        return (
          <details key={cropKey(name)} className="crop-group">
            <summary>
              <span>
                {label(name)}
                {said && (
                  <small className="hint">
                    {' '}· {said.en} / {said.te}
                  </small>
                )}
              </span>
            </summary>
            <div className="field-group">
              <label>
                <Bi id="cropVarietyField" />
                <input value={detail.variety ?? ''} maxLength={80} onChange={(e) => set({ variety: e.target.value })} />
              </label>
              <Bi id="cropVarietyHelp" as="small" className="hint" />
              <div role="group" aria-label={biInline('cropPlantingQuestion')}>
                <Bi id="cropPlantingQuestion" />
                <div className="chip-row">
                  {choice('PLANTED', 'cropPlantedChoice')}
                  {choice('PLANNED', 'cropPlannedChoice')}
                </div>
              </div>
              {detail.status === 'PLANTED' && (
                <>
                  <label>
                    <Bi id="cropPlantAgeField" />
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      max={MAX_AGE_DAYS}
                      step="1"
                      value={detail.date ? Math.max(0, plantAgeFromDate(detail.date)) : ''}
                      onChange={(e) => {
                        const days = Math.floor(Number(e.target.value));
                        set({ date: e.target.value === '' || Number.isNaN(days) ? undefined : dateForPlantAge(Math.min(MAX_AGE_DAYS, Math.max(0, days))) });
                      }}
                    />
                  </label>
                  <Bi id="cropPlantAgeHelp" as="small" className="hint" />
                </>
              )}
              {detail.status === 'PLANNED' && (
                <>
                  <label>
                    <Bi id="cropPlannedDateField" />
                    <input type="date" value={detail.date ?? ''} onChange={(e) => set({ date: e.target.value || undefined })} />
                  </label>
                  <Bi id="cropPlannedDateHelp" as="small" className="hint" />
                </>
              )}
            </div>
          </details>
        );
      })}
    </div>
  );
}
