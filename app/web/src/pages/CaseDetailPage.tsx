import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { shrinkImage } from '../lib/image';
import { cropSummary, reportedAt } from '../lib/cropAge';
import { CaseHistory } from '../components/CaseHistory';
import { getCase, submitCase, respondToFollowUp, recordPracticeDone, confirmCase, disputeCase, uploadCaseEvidence, removeCaseEvidence, type Case } from '../api/cases';
import { Bi, BiValue, biInline } from '../i18n/Bi';
import { strings, caseCategoryLabel, caseStatusLabel } from '../i18n/strings';
import { bilingualInvalidHandler, clearCustomValidity } from '../i18n/validation';

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];
function isImageUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function CaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { session, logout } = useAuth();
  const [theCase, setCase] = useState<Case | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resolutionAction, setResolutionAction] = useState<'confirm' | 'dispute' | null>(null);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [practiceBusy, setPracticeBusy] = useState(false);
  const [practiceSent, setPracticeSent] = useState(false);
  const [practiceCount, setPracticeCount] = useState(0);

  useEffect(() => {
    if (!session || !id) return;
    loadCase();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, id]);

  function loadCase() {
    if (!session || !id) return;
    setLoading(true);
    getCase(session.accessToken, id)
      .then(setCase)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }
        setError(err instanceof ApiError ? err.message : `${strings.couldNotLoadCase.en} / ${strings.couldNotLoadCase.te}`);
      })
      .finally(() => setLoading(false));
  }

  async function handleSubmit() {
    if (!session || !theCase) return;
    setBusy(true);
    setError(null);
    try {
      setCase(await submitCase(session.accessToken, theCase.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.couldNotSubmitCase.en} / ${strings.couldNotSubmitCase.te}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleRespond(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !theCase) return;
    const formEl = event.currentTarget;
    const answer = String(new FormData(formEl).get('answer') ?? '');
    setBusy(true);
    setError(null);
    try {
      setCase(await respondToFollowUp(session.accessToken, theCase.id, answer));
      formEl.reset();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.couldNotRespond.en} / ${strings.couldNotRespond.te}`);
    } finally {
      setBusy(false);
    }
  }

  // "I have done what you advised": the new photos go up first, then the note that mentions them.
  async function handlePracticeDone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !theCase) return;
    const formEl = event.currentTarget;
    const data = new FormData(formEl);
    const note = String(data.get('note') ?? '');
    const files = data.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0);
    setPracticeBusy(true);
    setPracticeSent(false);
    setError(null);
    try {
      let latest: Case = theCase;
      for (const file of files) latest = await uploadCaseEvidence(session.accessToken, theCase.id, await shrinkImage(file));
      await recordPracticeDone(session.accessToken, theCase.id, note, files.length);
      setCase({ ...latest });
      setPracticeCount((n) => n + 1);
      setPracticeSent(true);
      formEl.reset();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.couldNotSendPracticeDone.en} / ${strings.couldNotSendPracticeDone.te}`);
    } finally {
      setPracticeBusy(false);
    }
  }

  async function handleConfirm() {
    if (!session || !theCase) return;
    setResolutionAction('confirm');
    setError(null);
    try {
      setCase(await confirmCase(session.accessToken, theCase.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.couldNotConfirm.en} / ${strings.couldNotConfirm.te}`);
    } finally {
      setResolutionAction(null);
    }
  }

  async function handleDispute() {
    if (!session || !theCase) return;
    setResolutionAction('dispute');
    setError(null);
    try {
      setCase(await disputeCase(session.accessToken, theCase.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.couldNotDispute.en} / ${strings.couldNotDispute.te}`);
    } finally {
      setResolutionAction(null);
    }
  }

  async function handleRemoveEvidence(url: string) {
    if (!session || !theCase || removing) return;
    if (!window.confirm(`${strings.evidenceRemoveConfirm.en}
${strings.evidenceRemoveConfirm.te}`)) return;
    setError(null);
    setRemoving(url);
    try {
      setCase(await removeCaseEvidence(session.accessToken, theCase.id, url));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.genericError.en} / ${strings.genericError.te}`);
    } finally {
      setRemoving(null);
    }
  }

  async function handleFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!session || !theCase || !file) return;
    setUploading(true);
    setError(null);
    try {
      setCase(await uploadCaseEvidence(session.accessToken, theCase.id, await shrinkImage(file)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.couldNotUploadEvidence.en} / ${strings.couldNotUploadEvidence.te}`);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  const cropLine = theCase ? cropSummary(theCase.farmLand, theCase.crop?.name ?? theCase.cropName, reportedAt(theCase), true) : null;

  return (
    <>
      <div>
        <Bi id="caseDetailEyebrow" as="span" className="eyebrow" />
        <h1>{theCase?.caseNumber ?? <BiValue value={strings.statusDraft} />}</h1>
      </div>

      {theCase?.relatedCase && (
        <p className="hint">
          <Bi id="followUpToCase" />{' '}
          <Link to={`/cases/${theCase.relatedCase.id}`} className="link-button">
            {theCase.relatedCase.caseNumber ?? theCase.relatedCase.id.slice(0, 8)}
          </Link>
        </p>
      )}

      {error && <div className="error-banner">{error}</div>}

      {loading ? (
        <BiValue value={strings.loading} as="p" className="hint" />
      ) : !theCase ? (
        <BiValue value={strings.caseNotFoundError} as="p" className="hint" />
      ) : (
        <>
          <div className="card">
            <div className="status-line">
              <BiValue value={caseStatusLabel(theCase.status, theCase.closureReason)} />
            </div>
            {theCase.isPriority && <BiValue value={strings.priorityBadgeLabel} as="span" className="priority-badge" />}

            <div>
              <div className="field-label"><Bi id="parcelLabel" /></div>
              <div>{theCase.farmLand.label}</div>
            </div>
            <div>
              <div className="field-label"><Bi id="categoryLabel" /></div>
              <div><BiValue value={caseCategoryLabel(theCase.category.name)} /></div>
            </div>
            {(theCase.crop || theCase.cropName) && (
              <div>
                <div className="field-label"><Bi id="articleCropField" /></div>
                <div>
                  {theCase.crop?.name ?? theCase.cropName}
                  {cropLine && (
                    <span className="hint">
                      {' '}· {cropLine.en} / {cropLine.te}
                    </span>
                  )}
                </div>
              </div>
            )}
            <div>
              <div className="field-label"><Bi id="problemLabel" /></div>
              <div>{theCase.problemDescription}</div>
            </div>
            {theCase.evidenceNotes && (
              <div>
                <div className="field-label"><Bi id="evidenceLabel" /></div>
                <div>{theCase.evidenceNotes}</div>
              </div>
            )}

            {theCase.evidenceMediaUrls.length > 0 && (
              <div>
                <div className="field-label"><Bi id="evidenceMediaLabel" /></div>
                <div className="evidence-media-grid">
                  {theCase.evidenceMediaUrls.map((url) => (
                    <div className="evidence-item" key={url}>
                      {isImageUrl(url) ? (
                        <a href={url} target="_blank" rel="noopener noreferrer">
                          <img src={url} alt="" className="evidence-thumb" />
                        </a>
                      ) : (
                        <a href={url} target="_blank" rel="noopener noreferrer" className="link-button">
                          {strings.watchVideoLink.en} / {strings.watchVideoLink.te}
                        </a>
                      )}
                      {theCase.status !== 'CLOSED' && (
                        <button type="button" className="photo-remove" onClick={() => handleRemoveEvidence(url)} disabled={removing !== null} aria-label={biInline('casePhotoRemove')} title={biInline('casePhotoRemove')}>
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {theCase.status !== 'CLOSED' && (
              <label>
                <Bi id="addEvidenceButton" />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
                  onChange={handleFileSelected}
                  disabled={uploading}
                />
                {uploading && <BiValue value={strings.uploading} as="p" className="hint" />}
              </label>
            )}
          </div>

          {theCase.status !== 'DRAFT' && <CaseHistory caseId={theCase.id} version={`${theCase.status}-${practiceCount}`} />}

          {theCase.status === 'DRAFT' && (
            <div className="card">
              <BiValue value={strings.draftBadgeNotice} as="p" className="hint" />
              <button type="button" onClick={handleSubmit} disabled={busy}>
                {busy ? <BiValue value={strings.submitting} /> : <Bi id="submitCaseButton" />}
              </button>
            </div>
          )}

          {theCase.status === 'WAITING_FARMER' && theCase.followUpQuestion && (
            <div className="card">
              <div className="field-label"><Bi id="followUpQuestionLabel" /></div>
              <div>{theCase.followUpQuestion}</div>
              <form onSubmit={handleRespond}>
                <label>
                  <Bi id="yourResponseField" />
                  <textarea
                    name="answer"
                    onChange={clearCustomValidity}
                    onInvalid={bilingualInvalidHandler}
                    rows={3}
                    required
                  />
                </label>
                <button type="submit" disabled={busy}>
                  {busy ? <BiValue value={strings.sending} /> : <Bi id="sendResponseButton" />}
                </button>
              </form>
            </div>
          )}

          {theCase.status === 'ANSWERED' && theCase.resolutionNotes && (
            <div className="card">
              <div className="field-label"><Bi id="resolutionLabel" /></div>
              <div>{theCase.resolutionNotes}</div>
              <button type="button" onClick={handleConfirm} disabled={resolutionAction !== null}>
                {resolutionAction === 'confirm' ? <BiValue value={strings.confirming} /> : <Bi id="confirmResolutionButton" />}
              </button>
              <button type="button" className="secondary" onClick={handleDispute} disabled={resolutionAction !== null}>
                {resolutionAction === 'dispute' ? <BiValue value={strings.disputing} /> : <Bi id="disputeResolutionButton" />}
              </button>
            </div>
          )}

          {theCase.status === 'ANSWERED' && theCase.resolutionNotes && (
            <div className="card">
              <Bi id="practiceDoneHeading" as="h2" />
              <BiValue value={strings.practiceDoneHint} as="p" className="hint" />
              <form onSubmit={handlePracticeDone}>
                <label>
                  <Bi id="practiceDoneNoteField" />
                  <textarea name="note" rows={3} minLength={2} maxLength={1000} required onChange={clearCustomValidity} onInvalid={bilingualInvalidHandler} />
                </label>
                <label>
                  <Bi id="practiceDonePhotosField" />
                  <input name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={practiceBusy} />
                </label>
                <button type="submit" disabled={practiceBusy}>
                  {practiceBusy ? <BiValue value={strings.practiceDoneSending} /> : <Bi id="practiceDoneButton" />}
                </button>
                {practiceSent && <BiValue value={strings.practiceDoneSent} as="p" className="hint" />}
              </form>
            </div>
          )}

          {(theCase.status === 'CLOSED' || theCase.status === 'FARMER_CONFIRMED') && (
            <div className="card">
              <Link to={`/cases/new?from=${theCase.id}`} className="link-button">
                <Bi id="adviceDidNotWorkButton" />
              </Link>
            </div>
          )}

          {theCase.knowledgeArticle?.status === 'PUBLISHED' && (
            <div className="card">
              <BiValue value={strings.resultingArticleNotice} as="p" className="hint" />
              <Link to={`/knowledge/${theCase.knowledgeArticle.id}`} className="link-button">
                {strings.viewGuideLink.en} / {strings.viewGuideLink.te}
              </Link>
            </div>
          )}
        </>
      )}

      <Link to="/cases" className="link-button">
        {strings.backToCasesLink.en} / {strings.backToCasesLink.te}
      </Link>
    </>
  );
}
