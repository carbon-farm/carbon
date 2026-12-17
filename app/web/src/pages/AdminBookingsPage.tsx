import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { listAllBookings, type ProductBooking } from '../api/bookings';
import { Bi, BiValue, biInline } from '../i18n/Bi';
import { strings } from '../i18n/strings';

type SortKey = 'date' | 'member' | 'product' | 'type';

// Staff list of booking requests (GLT etc.): sortable columns, search and a type filter.
export function AdminBookingsPage() {
  const { session, logout } = useAuth();
  const [rows, setRows] = useState<ProductBooking[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [asc, setAsc] = useState(false);

  useEffect(() => {
    if (!session) return;
    listAllBookings(session.accessToken)
      .then(setRows)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }
        setRows([]);
        setError(err instanceof ApiError ? err.message : `${strings.couldNotLoadBookings.en} / ${strings.couldNotLoadBookings.te}`);
      });
  }, [session, logout]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = (rows ?? []).filter(
      (r) =>
        (!type || r.mode === type) &&
        (!q || [r.user?.name, r.user?.userCode, r.user?.mobileNumber, r.product.name, r.cropName, r.variety].some((t) => (t ?? '').toLowerCase().includes(q))),
    );
    const val = (r: ProductBooking) => (sortKey === 'date' ? r.createdAt : sortKey === 'member' ? (r.user?.name ?? '').toLowerCase() : sortKey === 'product' ? r.product.name.toLowerCase() : r.mode);
    return [...filtered].sort((a, b) => (asc ? 1 : -1) * val(a).localeCompare(val(b)));
  }, [rows, search, type, sortKey, asc]);

  const sortBy = (k: SortKey) => {
    if (k === sortKey) setAsc((a) => !a);
    else {
      setSortKey(k);
      setAsc(k !== 'date');
    }
  };
  const th = (k: SortKey, label: { en: string; te: string }) => (
    <th className="sortable" onClick={() => sortBy(k)}>
      {label.en} / {label.te}
      {k === sortKey ? (asc ? ' ▲' : ' ▼') : ''}
    </th>
  );

  return (
    <>
      <div>
        <Bi id="bookingsAdminTitle" as="h1" />
      </div>
      <BiValue value={strings.bookingsAdminHint} as="p" className="hint" />
      {error && <div className="error-banner">{error}</div>}
      <div className="list-toolbar">
        <label>
          <Bi id="searchPlaceholder" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={biInline('searchPlaceholder')} />
        </label>
        <label>
          <Bi id="bookingsColType" />
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">{strings.bookingsFilterAllTypes.en} / {strings.bookingsFilterAllTypes.te}</option>
            <option value="EXISTING_CROP">{strings.bookingModeExisting.en} / {strings.bookingModeExisting.te}</option>
            <option value="PLANNING">{strings.bookingModePlanning.en} / {strings.bookingModePlanning.te}</option>
          </select>
        </label>
      </div>
      {rows === null ? (
        <BiValue value={strings.loading} as="p" className="hint" />
      ) : visible.length === 0 ? (
        <BiValue value={strings.bookingsNone} as="p" className="hint" />
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                {th('date', strings.bookingsColDate)}
                {th('member', strings.bookingsColMember)}
                <th>{strings.bookingsColPhone.en} / {strings.bookingsColPhone.te}</th>
                {th('product', strings.bookingsColProduct)}
                {th('type', strings.bookingsColType)}
                <th>{strings.bookingsColOrder.en} / {strings.bookingsColOrder.te}</th>
                <th>{strings.bookingsColCrop.en} / {strings.bookingsColCrop.te}</th>
                <th>{strings.bookingsColPhotos.en} / {strings.bookingsColPhotos.te}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.createdAt).toLocaleDateString('en-IN')}</td>
                  <td>
                    {r.user?.name} <small className="hint">{r.user?.userCode}</small>
                  </td>
                  <td>{r.user && <a href={`tel:${r.user.mobileNumber}`}>{r.user.mobileNumber}</a>}</td>
                  <td>{r.product.name}</td>
                  <td>{r.mode === 'EXISTING_CROP' ? strings.bookingModeExisting.en : strings.bookingModePlanning.en}</td>
                  <td>{r.order ? <Link to={`/marketplace/orders/${r.order.id}`}>{r.order.orderNumber}</Link> : '—'}</td>
                  <td>
                    {r.mode === 'EXISTING_CROP'
                      ? [r.cropName, r.variety, r.cropAge, r.extent].filter(Boolean).join(' · ')
                      : '—'}
                    {r.note && <div className="hint">{r.note}</div>}
                  </td>
                  <td>
                    {r.photoUrls.map((u, i) => (
                      <a key={u} href={u} target="_blank" rel="noreferrer">
                        {i + 1}{' '}
                      </a>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Link to="/marketplace/manage/products" className="link-button">
        {strings.backButton.en} / {strings.backButton.te}
      </Link>
    </>
  );
}
