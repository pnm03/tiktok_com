/**
 * Resolves Spintax syntax such as "{Siêu sale|Giảm sốc} hôm nay {chỉ|còn} {99k|129k}!"
 * Supports nested braces.
 */
export function resolveSpintax(input = '') {
  if (!input || typeof input !== 'string') return '';
  let text = input;
  const pattern = /\{([^{}]+)\}/g;
  let guard = 0;
  while (pattern.test(text) && guard < 20) {
    text = text.replace(pattern, (_match, group) => {
      const options = group.split('|');
      const idx = Math.floor(Math.random() * options.length);
      return options[idx] ?? '';
    });
    guard += 1;
  }
  return text.trim();
}

export function previewSpintax(input = '', count = 3) {
  const results = [];
  const seen = new Set();
  for (let i = 0; i < count * 4 && results.length < count; i += 1) {
    const candidate = resolveSpintax(input);
    if (!seen.has(candidate)) {
      seen.add(candidate);
      results.push(candidate);
    }
  }
  return results.length > 0 ? results : [resolveSpintax(input)];
}

export function normalizeHashtags(hashtags = '') {
  if (!hashtags) return '';
  return hashtags
    .split(/[\s,]+/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`))
    .join(' ');
}

export function buildFinalCaption(rawCaption = '', hashtags = '') {
  const resolved = resolveSpintax(rawCaption);
  const tags = normalizeHashtags(resolveSpintax(hashtags));
  const combined = [resolved, tags].filter(Boolean).join('\n\n').trim();
  return combined.slice(0, 2200);
}
