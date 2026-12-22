import { useEffect, useState } from 'react';
import { isCloudModel } from '../cloud-model';
import { presets, type LocalProviderKind, type ProviderKind } from '../shared';
import * as en from './locales/en';
import { message as uiText } from './locale';

/** Whether Ollama passes this model's requests on to its own servers. The name usually says so; otherwise Ollama is asked. */
export function useCloudModel(kind: ProviderKind | 'any' | undefined, model = ''): boolean {
  const name = model.trim(), id = kind + ' ' + name;
  const [found, setFound] = useState('');
  useEffect(() => {
    if (kind !== 'ollama' || !name || isCloudModel(kind, name)) return;
    let live = true;
    const timer = setTimeout(() => void window.orbit.cloudModel(name).then(reply => { if (live && reply.ok && reply.value) setFound(id); }).catch(() => undefined), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [kind, name, id]);
  return isCloudModel(kind, name) || found === id;
}

/** What starting a task on a local server means: nothing to sign in to, or work that leaves this PC after all. */
export function LocalStart({ kind, model }: { kind: LocalProviderKind; model: string }) {
  return useCloudModel(kind, model) ? uiText(en.cloud_model_note, model.trim()) : uiText(en.l10n_start_0_on_this_computer_no_api_key_is_needed, presets[kind].label);
}

export function CloudNote({ kind, model }: { kind?: ProviderKind | 'any'; model?: string }) {
  return useCloudModel(kind, model) ? <p className="cloud-note muted" role="note">{uiText(en.cloud_model_note, model!.trim())}</p> : null;
}
