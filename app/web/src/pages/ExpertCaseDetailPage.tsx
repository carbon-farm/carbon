import { useEffect, useState, type FormEvent } from 'react';
import { CaseHistory } from '../components/CaseHistory';
import { VoiceInput } from '../components/VoiceInput';
import { VoiceRecorder } from '../components/VoiceRecorder';
import { CaseFacts } from '../components/CaseFacts';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { getCase, startWorkCase, requestFollowUpOnCase, answerCase, uploadExpertVoice, type Case } from '../api/cases';
import { Bi, BiValue } from '../i18n/Bi';
import { strings, caseStatusLabel } from '../i18n/strings';
import { bilingualInvalidHandler, clearCustomValidity } from '../i18n/validation';

export function ExpertCaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { session, logout } = useAuth();
  const [theCase, setCase] = useState<Case | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [answerText, setAnswerText] = useState('');
  const [questionText, setQuestionText] = useState('');
  const [voiceCount, setVoiceCount] = useState(0);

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

  async function handleStartWork() {
    if (!session || !theCase) return;
    setBusy(true);
    setError(null);
    try {
      setCase(await startWorkCase(session.accessToken, theCase.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.couldNotStartWork.en} / ${strings.couldNotStartWork.te}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleAskQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !theCase) return;
    const question = String(new FormData(event.currentTarget).get('question') ?? '');
    setBusy(true);
    setError(null);
    try {
      setCase(await requestFollowUpOnCase(session.accessToken, theCase.id, question));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.couldNotSendQuestion.en} / ${strings.couldNotSendQuestion.te}`);
    } finally {
      setBusy(false);
    }
  }

  async function handleAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !theCase) return;
    const typed = String(new FormData(event.currentTarget).get('resolutionNotes') ?? '').trim();
    // a voice message already sent counts as the answer when nothing is typed
    const resolutionNotes = typed || (voiceCount > 0 ? `${strings.voiceAnswerFallback.en} / ${strings.voiceAnswerFallback.te}` : '');
    setBusy(true);
    setError(null);
    try {
      setCase(await answerCase(session.accessToken, theCase.id, resolutionNotes));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `${strings.couldNotAnswer.en} / ${strings.couldNotAnswer.te}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div>
        <Bi id="caseDetailEyebrow" as="span" className="eyebrow" />
        <h1>{theCase?.caseNumber ?? theCase?.id.slice(0, 8) ?? ''}</h1>
      </div>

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

            {theCase.farmerContact && (
              <div>
                <div className="field-label"><Bi id="farmerContactLabel" /></div>
                <div>
                  <strong>{theCase.farmerContact.name}</strong> · {theCase.farmerContact.userCode}
                </div>
                <div>
                  <a href={`tel:${theCase.farmerContact.mobileNumber}`}>{theCase.farmerContact.mobileNumber}</a>
                </div>
                <BiValue value={strings.farmerContactHint} as="p" className="hint" />
              </div>
            )}

            <CaseFacts theCase={theCase} />
            {theCase.followUpQuestion && (
              <div>
                <div className="field-label"><Bi id="followUpQuestionLabel" /></div>
                <div>{theCase.followUpQuestion}</div>
              </div>
            )}
            {theCase.followUpResponse && (
              <div>
                <div className="field-label"><Bi id="farmerResponseLabel" /></div>
                <div>{theCase.followUpResponse}</div>
              </div>
            )}
          </div>

          <CaseHistory caseId={theCase.id} version={`${theCase.status}-${voiceCount}`} />

          {theCase.status === 'ASSIGNED' && (
            <div className="card">
              <button type="button" onClick={handleStartWork} disabled={busy}>
                {busy ? <BiValue value={strings.startingWork} /> : <Bi id="startWorkButton" />}
              </button>
            </div>
          )}

          {theCase.status === 'WAITING_FARMER' && (
            <BiValue value={strings.waitingOnFarmerNotice} as="p" className="hint" />
          )}

          {theCase.knowledgeArticle && (
            <div className="card">
              <BiValue value={strings.resultingArticleNotice} as="p" className="hint" />
              <Link to={`/expert/articles/${theCase.knowledgeArticle.id}`} className="link-button">
                {strings.viewGuideLink.en} / {strings.viewGuideLink.te}
              </Link>
            </div>
          )}

          {theCase.status === 'EXPERT_WORKING' && (
            <>
              <div className="card">
                <Bi id="askFollowUpHeading" as="h2" />
                <form onSubmit={handleAskQuestion}>
                  <label>
                    <Bi id="followUpQuestionField" />
                    <textarea
                      name="question"
                      value={questionText}
                      onChange={(e) => {
                        clearCustomValidity(e);
                        setQuestionText(e.target.value);
                      }}
                      onInvalid={bilingualInvalidHandler}
                      minLength={3}
                      rows={2}
                      required
                    />
                  </label>
                  <VoiceInput onText={(t) => setQuestionText((d) => (d ? `${d} ${t}` : t))} />
                  <button type="submit" disabled={busy}>
                    {busy ? <BiValue value={strings.sending} /> : <Bi id="sendQuestionButton" />}
                  </button>
                </form>
              </div>

              <VoiceRecorder
                busy={busy}
                heading="voiceQuestionHeading"
                hint="voiceQuestionHint"
                sentNote="voiceQuestionSent"
                onSend={async (file) => {
                  if (!session || !theCase) return;
                  setBusy(true);
                  setError(null);
                  try {
                    await uploadExpertVoice(session.accessToken, theCase.id, file, true);
                    loadCase(); // the case is now waiting for the farmer
                  } catch (err) {
                    setError(err instanceof ApiError ? err.message : `${strings.couldNotSendVoice.en} / ${strings.couldNotSendVoice.te}`);
                  } finally {
                    setBusy(false);
                  }
                }}
              />

              <VoiceRecorder
                busy={busy}
                onSend={async (file) => {
                  if (!session || !theCase) return;
                  setBusy(true);
                  setError(null);
                  try {
                    await uploadExpertVoice(session.accessToken, theCase.id, file);
                    setVoiceCount((n) => n + 1);
                  } catch (err) {
                    setError(err instanceof ApiError ? err.message : `${strings.couldNotSendVoice.en} / ${strings.couldNotSendVoice.te}`);
                  } finally {
                    setBusy(false);
                  }
                }}
              />

              <div className="card">
                <Bi id="answerCaseHeading" as="h2" />
                <form onSubmit={handleAnswer}>
                  <label>
                    <Bi id="resolutionNotesField" />
                    <textarea
                      name="resolutionNotes"
                      value={answerText}
                      onChange={(e) => {
                        clearCustomValidity(e);
                        setAnswerText(e.target.value);
                      }}
                      onInvalid={bilingualInvalidHandler}
                      minLength={5}
                      rows={4}
                      required={voiceCount === 0}
                    />
                  </label>
                  <BiValue value={strings.expertVoiceHint} as="p" className="hint" />
                  <VoiceInput onText={(t) => setAnswerText((d) => (d ? `${d} ${t}` : t))} />
                  <button type="submit" disabled={busy}>
                    {busy ? <BiValue value={strings.answering} /> : <Bi id="answerCaseButton" />}
                  </button>
                </form>
              </div>
            </>
          )}
        </>
      )}

      <Link to="/expert/cases" className="link-button">
        {strings.backToCasesLink.en} / {strings.backToCasesLink.te}
      </Link>
    </>
  );
}
