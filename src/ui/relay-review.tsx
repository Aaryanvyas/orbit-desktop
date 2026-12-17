import { useEffect, useRef, useState } from 'react';
import type { RelayReview } from '../relay';
import './relay-review.css';

export default function RelayDialog({ review, answer }: {
  review: RelayReview; answer: (token: string, approve: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [sent, setSent] = useState(false);
  const { token, share } = review;
  const { from, to, reason, carry, continuing, carried, full, summarized } = share;
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    node.querySelector('button')?.focus();
    return () => node.close();
  }, []);
  function decide(approve: boolean) {
    if (sent) return;
    setSent(true);
    answer(token, approve);
  }
  return <dialog ref={dialog} className="modal relay-dialog" aria-modal="true" aria-labelledby="relay-title" aria-describedby="relay-destination relay-cost relay-model"
    onCancel={() => decide(false)} onKeyDown={event => event.stopPropagation()}>
    <div className="relay-details" tabIndex={0} role="region" aria-label="Transfer details">
      <p className="muted">{reason}</p>
      <h2 id="relay-title">{share.photoCount ? 'Share numbered notes' : continuing ? 'Continue this reply' : 'Share this text'}?</h2>
      <p id="relay-destination"><bdi>{to.url}</bdi></p>
      <p id="relay-cost">One text request. It may cost money. No files or tools.
        {share.cache && ' Ask this service to cache the shared text for five minutes. Writes can cost extra. Reuse refreshes the timer.'}
        {share.photoCount && <> Only your question and notes from {share.photoCount} photos. No images, file metadata or earlier chat.
          Check the notes for private details.</>}
        {continuing && ' The interrupted service may also charge you. Token totals cover only the finished request.'}</p>
      <p id="relay-model">From <bdi>{from.name}</bdi> to <bdi>{to.name}</bdi><br/><strong><bdi>{to.model}</bdi></strong></p>
      <p className="muted">{share.photoCount ? 'Photo notes' : carry === 'light' ? 'Light' : carry === 'balanced' ? 'Balanced' : 'Full'} · About {carried.toLocaleString()} of {full.toLocaleString()} tokens.
        {summarized > 0 && ' Includes local excerpts from ' + summarized + ' earlier ' + (summarized === 1 ? 'turn.' : 'turns.')}</p>
      <div className="relay-exact" role="region" aria-label="Exact text to share">
        <strong>Instructions</strong><p dir="auto">{share.system}</p>
        {share.messages.map((entry, index) => <div key={index}>
          <strong>{index === 0 && summarized ? 'Local summary' : entry.role === 'assistant' ? 'Reply' : 'Message'}</strong>
          <p dir="auto">{entry.text}</p>
        </div>)}
      </div>
    </div>
    <div className="form-actions">
      <button type="button" className="secondary" disabled={sent} onClick={() => decide(false)}>Cancel</button>
      <button type="button" className="primary" disabled={sent} onClick={() => decide(true)}>Share once</button>
    </div>
  </dialog>;
}
