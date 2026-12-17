import { useLayoutEffect, useRef, useState } from 'react';
import { photoModel } from '../photo-models';
import type { Attachment, Connection, PhotoBatchProgress, PhotoBatchReview, SendOptions } from '../shared';
import './photo-batch-review.css';

type Composer = { chat?: string; question: string; connection: Connection; files: Attachment[]; note: string;
  send: (review: NonNullable<SendOptions['photoReview']>) => void };

function Approval({ review, question, cancel, send }: {
  review: PhotoBatchReview; question: string; cancel: () => void; send: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const count = review.ranges.at(-1)!.last;
  return <dialog ref={dialog} className="modal photo-review-dialog" aria-modal="true" aria-labelledby="photo-review-title"
    onCancel={cancel} onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}>
    <h2 id="photo-review-title">Share {count} photos?</h2>
    <p><bdi>{review.connection}</bdi> · {review.model}<br/><span className="muted">{review.provider} · {review.host}</span></p>
    <p className="photo-question" tabIndex={0}>{question}</p>
    <p><strong>{review.ranges.length} photo requests.</strong> Each gets your question and one group, in order. Each photo is sent once.</p>
    <details>
      <summary>Check the groups</summary>
      <ol>{review.ranges.map(({ first, last }) => <li key={first}>
        {first === last ? 'Photo ' + first : 'Photos ' + first + ' to ' + last}
      </li>)}</ol>
    </details>
    <p><strong>1 text request.</strong> The same model gets your question and its numbered notes to write the answer.</p>
    <p className="muted">No chat history, tools or web search. This exchange stays out of future requests.</p>
    <p>Each request may be billed. Stop cancels the remaining requests, not charges already incurred. No automatic retries.</p>
    <div className="form-actions">
      <button type="button" className="secondary" onClick={cancel}>Cancel</button>
      <button type="button" className="primary" onClick={send}>Send all {review.ranges.length + 1} requests</button>
    </div>
  </dialog>;
}

function Review({ chat, question, connection, files, note, send }: Composer) {
  const [preview, setPreview] = useState<PhotoBatchReview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const token = useRef<string>();
  function forget() {
    if (token.current) void window.orbit.cancelPhotoReview(token.current);
    token.current = undefined;
  }
  const trigger = useRef<HTMLButtonElement>(null);
  const ids = files.map(file => file.id);
  const snapshot = JSON.stringify([chat, question, connection.id, connection.name, connection.model, connection.url, connection.effort,
    connection.contextTokens, files.map(file => [file.id, file.checksum, file.size])]);
  useLayoutEffect(() => {
    request.current++;
    setBusy(false);
    setPreview(undefined);
    setError('');
    return () => { request.current++; forget(); };
  }, [snapshot]);
  if (!photoModel(connection)) return <p className="upload-review" role="status">{note}</p>;
  async function prepare() {
    const version = ++request.current;
    setBusy(true);
    setError('');
    const result = await window.orbit.reviewPhotos(chat, question.trim(), ids, connection.id);
    if (version !== request.current) {
      if (result.ok) void window.orbit.cancelPhotoReview(result.value.token);
      return;
    }
    setBusy(false);
    if (!result.ok) setError(result.error);
    else if (result.value.model !== connection.model || result.value.connection !== connection.name) {
      void window.orbit.cancelPhotoReview(result.value.token);
      setError('The connection changed. Review it again.');
    } else {
      token.current = result.value.token;
      setPreview(result.value);
    }
  }
  return <>
    <div className="upload-review photo-batch-control">
      <span role="status">{error || (question.trim() ? files.length + ' photos on this PC. Nothing sent.'
        : 'Add a question to review all ' + files.length + ' photos.')}</span>
      <button type="button" className="secondary" aria-haspopup="dialog" ref={trigger}
        disabled={busy || !question.trim()} onClick={() => void prepare()}>Review batches</button>
    </div>
    {preview && <Approval review={preview} question={question.trim()} cancel={() => {
      forget();
      setPreview(undefined);
      requestAnimationFrame(() => trigger.current?.focus());
    }} send={() => {
      if (token.current !== preview.token) return;
      token.current = undefined;
      setPreview(undefined);
      send({ token: preview.token, chat });
    }}/>}
  </>;
}

export default function PhotoBatches(props: Composer | { progress: PhotoBatchProgress }) {
  if (!('progress' in props)) return <Review {...props}/>;
  const { completed, total, last } = props.progress;
  return <div className="photo-read">
    <svg className="photo-progress" width="32" height="32" viewBox="0 0 32 32" role="progressbar"
      aria-label="Photos with confirmed notes" aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed}>
      <circle cx="16" cy="16" r="12"/>
      <circle cx="16" cy="16" r="12" pathLength="100" strokeDasharray={(100 * completed / total) + ' 100'}/>
    </svg>
    <span role="status">{last ? 'Reading ' + (completed + 1) + ' to ' + last + ' of ' + total
      : 'Combining notes from ' + total + ' photos'}</span>
  </div>;
}
