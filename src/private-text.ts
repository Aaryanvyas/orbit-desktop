/** Credentials with a known form, and values that a label names as one. */
export function hideSecrets(value: string) {
  return value
    .replace(/(?<![a-zA-Z0-9])(?:sk-|gsk_|AIza|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{12,}/g, '[hidden]')
    .replace(/\b(bearer\s+|(?:api[_-]?key|auth[_-]?token|access[_-]?token|password|client[_-]?secret)["']?\s*[:=]\s*["']?)[^\s"',;]+/gi, '$1[hidden]')
    .replace(/orbit-desk:1:[a-zA-Z0-9_-]+/g, '[pairing code]');
}

// A folder name can hold spaces and most punctuation, so an unquoted path has no reliable end. The rest of its line goes too.
const rest = String.raw`[^\n"<>|]*`;
const places = new RegExp([
  String.raw`file:/${rest}`,
  // C:\, C:/ and the same inside an encoded link.
  String.raw`(?<![a-z0-9])[a-z](?::|%3a)(?:[\\/]|%5c|%2f)${rest}`,
  // \\server\share, and //wsl$/ or //server/share outside a web address.
  String.raw`\\\\[^\s\\]${rest}`,
  String.raw`(?<![:\w/])//[\w.$-]+/${rest}`,
  // Unix, macOS, WSL and Git Bash.
  String.raw`(?<![\w.~/-])(?:~|/(?:[a-z]/users|users|home|root|mnt|media|volumes|private|tmp|var|opt|srv))/${rest}`,
].join('|'), 'gi');

/**
 * Text for a file the owner may send to someone. It hides credentials, email addresses and places on this PC, and would rather
 * hide too much than too little. It can't recognize every secret, so the file still asks to be read first.
 */
export function shareText(value: string) {
  // Invisible characters could split a key so that no pattern sees it.
  const text = value.replace(/[\p{Bidi_Control}\u00ad\u200b-\u200d\u2060\ufeff]/gu, '').replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ')
    .replace(/-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g, '[hidden]')
    .replace(/(:\/\/)[^\s/?#]*@/g, '$1[hidden]@')
    .replace(/([?&][\w.-]{0,40}(?:key|token|secret|sig|signature|password|code|auth)=)[^&\s#]+/gi, '$1[hidden]');
  return hideSecrets(text)
    .replace(/((?:authorization|cookie)["']?\s*[:=]\s*)[^\n]+/gi, '$1[hidden]')
    .replace(/((?:secret|token|passw(?:or)?d|passphrase|pwd|credentials?|(?:api|access|private|account)[_-]?key)[\w-]{0,40}["']?(?:\s*[:=]\s*|\s+(?=["']))["']?)(?!\[hidden\])[^\s"',;]+/gi, '$1[hidden]')
    .replace(/(--?(?:token|password|secret|(?:api-?)?key)\s+)(?!\[hidden\])[^\s]+/gi, '$1[hidden]')
    .replace(/(?<![a-zA-Z0-9])(?:(?:AKIA|ASIA)[A-Z0-9]{16}|(?:glpat-|npm_|hf_|xai-|pypi-|[rs]k_(?:live|test)_|whsec_)[\w-]{10,}|eyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?)/g, '[hidden]')
    // A long run of mixed letters and digits is more likely a key than a name. Commits are lowercase and stay.
    .replace(/(?<![\w-])(?=[\w-]*[a-z])(?=[\w-]*[A-Z])(?=[\w-]*\d)[\w-]{32,}/g, '[hidden]')
    .replace(/[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+/g, '[email]')
    .replace(places, '[path]');
}
