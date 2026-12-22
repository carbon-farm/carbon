import { useEffect, useRef, useState } from 'react';
import { Bi, BiValue } from '../i18n/Bi';
import { strings, type StringKey } from '../i18n/strings';

// Records the microphone (not speech-to-text): the audio itself is what gets sent. onRecorded is
// called with the finished file once the person taps "Send voice message".
export function VoiceRecorder({
  onSend,
  busy,
  heading = 'voiceRecordHeading',
  hint = 'voiceRecordHint',
  sentNote = 'voiceSent',
}: {
  onSend: (file: File) => Promise<void>;
  busy: boolean;
  heading?: StringKey;
  hint?: StringKey;
  sentNote?: StringKey;
}) {
  const supported = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
  const [recording, setRecording] = useState(false);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  if (!supported) return <BiValue value={strings.voiceNoMic} as="p" className="hint" />;

  async function start() {
    setSent(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const b = new Blob(chunks.current, { type: rec.mimeType || 'audio/webm' });
        setBlob(b);
        setPreviewUrl(URL.createObjectURL(b));
      };
      rec.start();
      recorder.current = rec;
      setRecording(true);
    } catch {
      setRecording(false);
    }
  }

  function stop() {
    recorder.current?.stop();
    setRecording(false);
  }

  async function send() {
    if (!blob) return;
    const type = blob.type.split(';')[0] || 'audio/webm';
    const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
    await onSend(new File([blob], `voice.${ext}`, { type }));
    setBlob(null);
    setPreviewUrl(null);
    setSent(true);
  }

  return (
    <div className="card">
      <Bi id={heading} as="h3" />
      <BiValue value={strings[hint] as { en: string; te: string }} as="p" className="hint" />
      {recording ? (
        <>
          <BiValue value={strings.voiceRecording} as="p" />
          <button type="button" onClick={stop}>
            <Bi id="voiceRecStop" />
          </button>
        </>
      ) : (
        <>
          {previewUrl && <audio controls src={previewUrl} style={{ width: '100%' }} />}
          <button type="button" className={blob ? 'secondary' : undefined} onClick={start} disabled={busy}>
            <Bi id={blob ? 'voiceRecAgain' : 'voiceRecStart'} />
          </button>
          {blob && (
            <button type="button" onClick={send} disabled={busy}>
              <Bi id="voiceSend" />
            </button>
          )}
        </>
      )}
      {sent && <BiValue value={strings[sentNote] as { en: string; te: string }} as="p" className="hint" />}
    </div>
  );
}
