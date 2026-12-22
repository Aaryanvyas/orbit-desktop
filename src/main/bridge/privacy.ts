import { hideSecrets } from '../../private-text';

/** The phone never receives connection records. Also filter credentials pasted into task content. */
export const phoneText = hideSecrets;

export function phoneJson(value: unknown) {
  return Buffer.from(JSON.stringify(value, (_field, part) => typeof part === 'string' ? phoneText(part) : part), 'utf8');
}

/** Do not let a token split across streaming deltas pass the filter in pieces. */
export class PhoneStream {
  #pending = '';
  #dropping = false;

  push(delta: string, end = false) {
    let value = this.#pending + delta;
    if (this.#dropping) {
      const space = value.search(/\s/);
      if (space < 0) return '';
      value = value.slice(space);
      this.#dropping = false;
    }
    // Hold the unfinished word and any label that belongs to it. A fixed
    // look-behind fails when the credential itself spans many packets.
    let cut = value.length;
    if (!end) {
      while (cut && !/\s/.test(value[cut - 1])) cut--;
      const label = /\b(?:bearer|(?:api[_-]?key|auth[_-]?token|access[_-]?token|password|client[_-]?secret)["']?(?:\s*[:=])?)\s*$/i.exec(value.slice(0, cut));
      if (label) cut = label.index;
    }
    const ready = value.slice(0, cut);
    this.#pending = value.slice(cut);
    if (this.#pending.length > 8192) {
      this.#pending = '';
      this.#dropping = true;
      return phoneText(ready) + '[hidden]';
    }
    return phoneText(ready);
  }
}
