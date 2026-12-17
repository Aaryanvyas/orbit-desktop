import { useState } from 'react';
import { maxRelayTargets, relayCache, relayRoute, relayService, relayTarget, type RelayCarry, type RelayRoute } from '../relay';
import type { Connection, Reply } from '../shared';
import './relay-settings.css';

type Props = {
  connections: Connection[]; active?: string; saved?: RelayRoute; disabled: boolean;
  commit: (choice: RelayRoute | null) => Promise<Reply<RelayRoute | undefined>>;
};
export default function RelaySettings({ connections, active, saved, disabled, commit }: Props) {
  const current = relayRoute(saved, connections);
  const options = connections.flatMap(connection => relayTarget(connection) ?? []);
  const suggested = options.find(option => option.id === active)?.id ?? '';
  const [order, setOrder] = useState(() => current?.order.map(option => option.id) ?? [suggested, '']);
  const [carry, setCarry] = useState<RelayCarry>(current?.carry ?? 'balanced');
  const [cache, setCache] = useState(current?.cache === true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const rows = order.map(id => options.find(item => item.id === id));
  const supportsCache = rows.slice(1).some(relayCache);
  const next = relayRoute({ enabled: true, carry, order: rows, ...(cache && supportsCache ? { cache: true } : {}) }, connections);
  const count = new Set(options.map(relayService)).size;
  const unavailable = saving || disabled;
  async function save(route: RelayRoute | null) {
    if (unavailable) return;
    setSaving(true);
    setNotice('');
    try {
      const result = await commit(route);
      if (result.ok && !result.value) setCache(false);
      setNotice(result.ok ? result.value ? 'Saved. Choose the first model in chat to use this order.' : 'Provider relay is off.' : result.error);
    } catch { setNotice('Could not save this order. Try again.'); }
    finally { setSaving(false); }
  }
  return <details className="settings-options relay-settings">
    <summary>Provider relay · {current ? 'On' : 'Off'}</summary>
    <p>When the first service is busy, out of credits or over its limit, review the exact text before sharing it elsewhere. Each request may cost money.</p>
    {count < 2 ? <p className="muted">Save two text connections on different servers first. Use HTTPS or a server on this PC.</p> : <>
      <p className="muted">For saved chats without web search or personal context. Files never switch providers. Photo batches can offer a separate review of numbered notes. For a full context window, set a larger context length on another connection.</p>
      {rows.map((choice, index) => <div key={index} className="relay-setting">
        <label>{index === 0 ? 'First choice' : 'Next choice ' + (index + 1)}
          <select disabled={unavailable} value={choice?.id ?? ''} onChange={event => {
            const id = event.target.value;
            const other = order.indexOf(id);
            const updated = order.slice();
            if (id && other !== -1) updated[other] = order[index];
            updated[index] = id;
            setOrder(updated);
            setCache(false);
            setNotice('');
          }}>
            <option value="">Choose a connection</option>
            {options.map(item => <option key={item.id} value={item.id}>{item.name} · {item.model} · {new URL(item.url).host}</option>)}
          </select>
        </label>
        {choice && <span className="muted"><bdi>{choice.model}</bdi> · <bdi>{choice.url}</bdi>
          {choice.contextTokens ? ' · ' + choice.contextTokens.toLocaleString() + ' tokens' : ''}</span>}
        {order.length > 2 && <button type="button" className="secondary" disabled={unavailable} aria-label={'Remove choice ' + (index + 1)}
          onClick={() => { setOrder(order.filter((_, i) => i !== index)); setCache(false); setNotice(''); }}>Remove</button>}
      </div>)}
      {!next && rows.every(Boolean) && <p role="status" className="error">Choose different services, not two connections on the same server.</p>}
      {order.length < Math.min(maxRelayTargets, count) && <button type="button" className="secondary" disabled={unavailable || !next}
        onClick={() => { setOrder([...order, '']); setNotice(''); }}>Add another connection</button>}
      <label>Carry into the next provider
        <select disabled={unavailable} value={carry} onChange={event => { setCarry(event.target.value as RelayCarry); setNotice(''); }}>
          <option value="light">Light · summary and last 4 turns</option>
          <option value="balanced">Balanced · summary and last 10 turns</option>
          <option value="full">Full · all chat text</option>
        </select>
      </label>
      {supportsCache && <label className="checkbox">
        <input type="checkbox" checked={cache} disabled={unavailable} onChange={event => { setCache(event.target.checked); setNotice(''); }}/>
        Ask Anthropic models to cache shared text for five minutes, directly or through OpenRouter. Writes can cost extra. Reuse refreshes the timer.
      </label>}
      <p className="muted">Orbit summarizes locally with excerpts. It can retry a busy first service once, never a silent or interrupted request. Each change of provider needs your approval. Editing a connection in this list turns relay off.</p>
      <div className="form-actions">
        {current && <button type="button" className="secondary" disabled={unavailable} onClick={() => void save(null)}>Turn off</button>}
        <button type="button" className="primary" disabled={unavailable || !next} onClick={() => next && void save(next)}>
          {current ? 'Save order' : 'Turn on relay'}</button>
      </div>
    </>}
    {notice && <p role="status">{notice}</p>}
  </details>;
}
