import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  CheckCircle2,
  ExternalLink,
  FileText,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { getApiErrorMessage, isStaleRowError } from '../../../utils/apiError';
import {
  ARCHIVE_DELETE_NOTE_MAX,
  getDeletedAccountArchive,
  permanentlyDeleteDeletedAccountArchive,
} from '../services/accountModerationService';
import { ROLE_LABELS, formatDateOnly, formatDateTime } from '../utils/accountFlags';

/**
 * Archive viewer for a PURGED deleted account (Frontend Guide v2 §7.2 / §7.3).
 *
 * Props
 *  - row:       the Deleted Accounts list row ({ id, fullName, phone, role, archive })
 *               NOTE: `row.id` is the Deleted Accounts ROW id, not the user id.
 *  - onClose()
 *  - onStale()  called when the server says the row is out of date
 *               (ARCHIVE_NOT_FOUND / ARCHIVE_ALREADY_DELETED / DELETED_ACCOUNT_NOT_FOUND)
 *               so the list can reload
 *  - onDeleted(archiveSummary)  called after a successful permanent delete with
 *               { status, itemCount, permanentlyDeletedAt } so the list row can update
 */

const ITEM_TYPE_LABELS = {
  BANK_ACCOUNT: 'Bank account',
  PROFILE_BANK_DETAILS: 'Profile bank details',
  EMERGENCY_CONTACT: 'Emergency contact',
  VENDOR_DOCUMENT: 'Vendor document',
  DELIVERY_DOCUMENT: 'Delivery document',
  CHANGE_REQUEST: 'Change request',
};

// "accountHolderName" -> "Account holder name", "SOME_NEW_TYPE" -> "Some new type"
const humanizeKey = (key) => {
  const spaced = String(key ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  const base = spaced === spaced.toUpperCase() ? spaced.toLowerCase() : spaced;
  return base.replace(/^./, (c) => c.toUpperCase());
};

const itemTypeLabel = (type) => ITEM_TYPE_LABELS[type] || humanizeKey(type) || 'Item';

const isEmptyValue = (value) =>
  value === null ||
  value === undefined ||
  (typeof value === 'string' && value.trim() === '');

const isSafeUrl = (url) => typeof url === 'string' && /^https?:\/\//i.test(url.trim());

// `previousValues` / `requestedValues` on CHANGE_REQUEST arrive as JSON *strings*.
const tryParseJsonObject = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

const MONO_KEY = /(number|ifsc|ifscCode|upi|id)$/i;

function ValueView({ fieldKey, value, depth }) {
  if (typeof value === 'boolean') return <>{value ? 'Yes' : 'No'}</>;

  const parsed = tryParseJsonObject(value);
  const structured = parsed ?? (value && typeof value === 'object' ? value : null);

  if (structured) {
    if (Array.isArray(structured)) {
      const simple = structured.every((entry) => entry === null || typeof entry !== 'object');
      if (simple) return <>{structured.join(', ') || '-'}</>;
    }
    return <KeyValueList data={structured} depth={depth + 1} />;
  }

  const text = String(value);

  if (/At$/.test(fieldKey || '')) return <>{formatDateTime(text)}</>;
  if (/Date$/.test(fieldKey || '')) return <>{formatDateOnly(text)}</>;

  if (MONO_KEY.test(fieldKey || '')) {
    return <span className="font-mono text-[12px] select-all">{text}</span>;
  }

  return <>{text}</>;
}

function KeyValueList({ data, depth = 0 }) {
  const entries = Object.entries(Array.isArray(data) ? { ...data } : data || {}).filter(
    ([, value]) => !isEmptyValue(value)
  );

  if (entries.length === 0) {
    return <span className="text-slate-400 font-medium">No details</span>;
  }

  return (
    <dl
      className={
        depth > 0
          ? 'mt-1 space-y-1.5 pl-3 border-l-2 border-slate-200'
          : 'grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5'
      }
    >
      {entries.map(([key, value]) => (
        <div key={key} className="min-w-0">
          <dt className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            {humanizeKey(key)}
          </dt>
          <dd className="text-xs font-semibold text-slate-900 break-words">
            <ValueView fieldKey={key} value={value} depth={depth} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ArchiveItemCard({ item }) {
  const hasData = item?.data && typeof item.data === 'object' && Object.keys(item.data).length > 0;

  return (
    <div className="p-3.5 sm:p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white text-slate-800 border border-slate-200">
          <FileText size={12} className="text-emerald-600" />
          {itemTypeLabel(item?.itemType)}
        </span>
        {item?.archivedAt && (
          <span className="text-[10px] font-semibold text-slate-400">
            Archived {formatDateTime(item.archivedAt)}
          </span>
        )}
      </div>

      {hasData ? (
        <KeyValueList data={item.data} />
      ) : (
        <p className="text-xs font-medium text-slate-400">No details stored for this item.</p>
      )}

      {isSafeUrl(item?.fileUrl) && (
        <a
          href={item.fileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-emerald-700 border border-emerald-200 hover:bg-emerald-50 text-xs font-bold"
        >
          <ExternalLink size={13} />
          Open file
        </a>
      )}

      {item?.sourceId && (
        <p className="text-[10px] text-slate-400 font-medium">
          Source id: <span className="font-mono select-all">{item.sourceId}</span>
        </p>
      )}
    </div>
  );
}

export default function ArchiveModal({ row, onClose, onStale, onDeleted }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [archive, setArchive] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [step, setStep] = useState('view'); // 'view' | 'confirm'
  const [note, setNote] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const rowId = row?.id;

  // Keep the latest callbacks in refs so a parent that passes new function
  // identities on every render can never re-trigger the archive fetch.
  const onStaleRef = useRef(onStale);
  const onDeletedRef = useRef(onDeleted);
  useEffect(() => {
    onStaleRef.current = onStale;
    onDeletedRef.current = onDeleted;
  });

  useEffect(() => {
    if (!rowId) return undefined;

    let cancelled = false;

    const run = async () => {
      try {
        setLoading(true);
        setError('');

        const response = await getDeletedAccountArchive(rowId);
        if (cancelled) return;
        setArchive(response?.data ?? response ?? null);
      } catch (err) {
        if (cancelled) return;
        console.error('Archive load error:', err);
        setArchive(null);
        setError(getApiErrorMessage(err, 'Unable to load the archive.'));
        if (isStaleRowError(err)) onStaleRef.current?.();
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [rowId, reloadKey]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !deleting) onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleting, onClose]);

  const status = archive?.status;
  const items = Array.isArray(archive?.items) ? archive.items : [];
  const isArchived = status === 'ARCHIVED';
  const isPermanentlyDeleted = status === 'PERMANENTLY_DELETED';

  const openConfirm = () => {
    setNote('');
    setUnderstood(false);
    setDeleteError('');
    setStep('confirm');
  };

  const cancelConfirm = () => {
    if (deleting) return;
    setStep('view');
    setDeleteError('');
  };

  const handleDelete = async () => {
    if (!understood || deleting) return;

    try {
      setDeleting(true);
      setDeleteError('');

      const response = await permanentlyDeleteDeletedAccountArchive(rowId, { note });
      const data = response?.data ?? response ?? {};

      setArchive((previous) => ({
        ...(previous || {}),
        ...data,
        status: data.status || 'PERMANENTLY_DELETED',
        items: [],
      }));
      setStep('view');

      onDeletedRef.current?.({
        status: data.status || 'PERMANENTLY_DELETED',
        itemCount: 0,
        permanentlyDeletedAt: data.permanentlyDeletedAt || new Date().toISOString(),
      });
    } catch (err) {
      console.error('Archive permanent delete error:', err);
      setDeleteError(getApiErrorMessage(err, 'Failed to delete the archive.'));

      if (isStaleRowError(err)) {
        // Row on screen is out of date (already deleted / not found / not purged):
        // refresh the list and go back to the view so the admin sees the real state.
        onStaleRef.current?.();
        setStep('view');
        setReloadKey((k) => k + 1);
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/70 backdrop-blur-xs"
      onClick={() => {
        if (!deleting) onClose?.();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Archived account data"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92dvh] flex flex-col bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden border border-slate-200"
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
              <Archive size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black text-slate-900 truncate">
                Archived data
              </h3>
              <p className="text-xs text-slate-500 font-medium truncate">
                {row?.fullName || 'Deleted account'} • {ROLE_LABELS[row?.role] || row?.role || '-'}
                {row?.phone ? ` • ${row.phone}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-40"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4">
          {loading && (
            <div className="py-10 flex flex-col items-center gap-3 text-xs font-semibold text-slate-500">
              <RefreshCw size={22} className="animate-spin text-emerald-600" />
              Loading archive...
            </div>
          )}

          {!loading && error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2"
            >
              <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {!loading && archive && step === 'view' && (
            <>
              <p className="text-[11px] text-slate-500 font-medium bg-slate-50 border border-slate-100 rounded-xl p-3 leading-relaxed">
                When this account was purged, its bank details and KYC documents were moved
                here instead of being destroyed. Nothing is deleted automatically: only an
                admin decision below removes it.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Status
                  </span>
                  <span
                    className={`mt-1 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                      isPermanentlyDeleted
                        ? 'bg-slate-100 text-slate-600 border-slate-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {isPermanentlyDeleted ? 'Permanently deleted' : 'Archived'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Archived at
                  </span>
                  <span className="text-xs font-semibold text-slate-900">
                    {formatDateTime(archive.archivedAt)}
                  </span>
                </div>
              </div>

              {isPermanentlyDeleted && (
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="text-emerald-600" />
                    Archive permanently deleted
                  </span>
                  <p className="text-slate-600 font-medium">
                    Deleted on {formatDateTime(archive.permanentlyDeletedAt)}
                    {archive.permanentlyDeletedBy ? (
                      <>
                        {' '}by admin{' '}
                        <span className="font-mono text-[11px] select-all">
                          {archive.permanentlyDeletedBy}
                        </span>
                      </>
                    ) : null}
                    . The saved bank details, documents and uploaded files are gone.
                  </p>
                  {archive.deletionNote && (
                    <p className="text-slate-700 font-medium">Note: {archive.deletionNote}</p>
                  )}
                </div>
              )}

              {isArchived && (
                <div className="space-y-3">
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                    Stored items ({items.length})
                  </h4>
                  {items.length === 0 ? (
                    <p className="text-xs font-medium text-slate-400">
                      No items are stored in this archive.
                    </p>
                  ) : (
                    items.map((item, index) => (
                      <ArchiveItemCard key={item?.id || `${item?.itemType}-${index}`} item={item} />
                    ))
                  )}
                </div>
              )}

              {deleteError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2"
                >
                  <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />
                  <span>{deleteError}</span>
                </div>
              )}
            </>
          )}

          {!loading && archive && step === 'confirm' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 space-y-2">
                <h4 className="text-sm font-black text-rose-900 flex items-center gap-2">
                  <ShieldAlert size={16} className="text-rose-600" />
                  Delete this archive permanently?
                </h4>
                <p className="text-xs font-semibold text-rose-800 leading-relaxed">
                  This permanently deletes the saved bank details and KYC documents of this
                  purged account, including the uploaded files. It cannot be undone.
                </p>
                <p className="text-[11px] font-medium text-rose-700">
                  {items.length} stored item{items.length === 1 ? '' : 's'} will be removed. The
                  deletion log (name, phone, e-mail) stays so transactions remain traceable.
                </p>
              </div>

              <div>
                <label
                  htmlFor="archive-delete-note"
                  className="block text-xs font-bold text-slate-800 mb-1.5"
                >
                  Note <span className="font-medium text-slate-400">(optional, recorded with the decision)</span>
                </label>
                <textarea
                  id="archive-delete-note"
                  rows={3}
                  maxLength={ARCHIVE_DELETE_NOTE_MAX}
                  value={note}
                  disabled={deleting}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Retention period over, approved by finance"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                />
                <div className="text-right text-[10px] font-semibold text-slate-400">
                  {note.length}/{ARCHIVE_DELETE_NOTE_MAX}
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={understood}
                  disabled={deleting}
                  onChange={(e) => setUnderstood(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-rose-600"
                />
                <span>I understand this is irreversible and the files cannot be recovered.</span>
              </label>

              {deleteError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2"
                >
                  <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />
                  <span>{deleteError}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/60 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          {step === 'confirm' ? (
            <>
              <button
                type="button"
                onClick={cancelConfirm}
                disabled={deleting}
                className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={!understood || deleting}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {deleting ? <RefreshCw size={14} className="animate-spin" /> : <Trash2 size={14} />}
                Delete permanently
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold cursor-pointer"
              >
                Close
              </button>
              {isArchived && (
                <button
                  type="button"
                  onClick={openConfirm}
                  className="px-5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 hover:border-rose-600 text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-2 transition-all"
                >
                  <Trash2 size={14} />
                  Delete permanently
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
