import { useEffect, useState } from 'react';
import type { ToolStep } from '../shared';
import { ApprovalActions } from './approval-actions';
import './browser-preview.css';

type Preview = { receipt: string; image: string; host: string; model: string; expiresAt: number };

/** Never render a live page inside Orbit. The receipt names precisely the pixels displayed below. */
export default function BrowserPreviewCard({ thread, step, feedback, setFeedback, decide }: {
  thread: string; step: ToolStep; feedback?: string; setFeedback: (value?: string) => void;
  decide: (yes: boolean, receipt?: string) => void;
}) {
  const [picture, setPicture] = useState<Preview>();
  const [shown, setShown] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!picture) return;
    const timer = setTimeout(() => {
      setPicture(undefined);
      setNotice('Preview expired. Check the tab again before sharing.');
    }, Math.max(0, picture.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [picture]);

  async function preview() {
    setLoading(true);
    setNotice('');
    setPicture(undefined);
    try {
      const result = await window.orbit.previewBrowser(thread, step.id);
      if (result.ok) setPicture(result.value); else setNotice(result.error);
    } catch { setNotice('Orbit could not preview this tab. Reject this step to keep working with text.'); }
    finally { setLoading(false); }
  }
  return <section className="approval review-card" aria-labelledby="review-browser-title">
    <p className="review-step" role="status">Waiting for your approval</p>
    <h2 id="review-browser-title">Share a screenshot of {step.params.site}?</h2>
    <p className="muted">Only this private tab, not your desktop. Check for personal details before sharing.</p>
    {picture && <>
      <img className="browser-preview" src={picture.image} alt={'Tab preview from ' + step.params.site}
        onLoad={() => setShown(picture.receipt)} onError={() => { setPicture(undefined); setNotice('The preview could not be displayed.'); }}/>
      <p className="path-text">Send once to <bdi>{picture.model}</bdi> at <bdi>{picture.host}</bdi>. The description, not the picture, stays in the task.</p>
    </>}
    {notice && <p role="alert">{notice}</p>}
    <button type="button" className="secondary" disabled={loading} onClick={() => void preview()}>
      {loading ? 'Preparing preview…' : picture ? 'Refresh preview' : 'Preview on this PC'}
    </button>
    <ApprovalActions feedback={feedback} setFeedback={setFeedback} confirming={false} setConfirming={() => {}} requiresConfirmation={false}
      noSelection={!picture || shown !== picture.receipt} approvalLabel="Share once" decide={yes => decide(yes, yes ? picture?.receipt : undefined)}/>
  </section>;
}
