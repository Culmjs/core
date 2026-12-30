/**
 * The embed kind's fixed provider table. An author supplies only a provider name and an id; every address is built from a
 * template, after the id passes the provider's strict pattern, so no author text ever reaches an attribute as an address.
 * `src` is the frame address, `page` the plain link; `{id}` is replaced by the checked id. `h` is a fixed pixel height for
 * audio players, maps, forms and scheduling pages; the rest are 16:9. `form` marks a provider whose frame holds a form the
 * visitor submits: a host's frame script adds `allow-forms` to the sandbox for it, and only for it, and its link reads
 * "Open …" with no poster.
 */
export type EmbedSpec = {
  name: string
  re: string
  src: string
  page: string
  allow: string
  h?: number
  q?: true
  poster?: string
  form?: true
}

/** Public, so a host's frame script reads the same rows; frozen, with every row, because `sitePolicy` builds `frame-src`
 * from them and a changed row would widen every page's policy. */
export const EMBEDS: Readonly<Record<string, Readonly<EmbedSpec>>> = {
  youtube: {
    name: 'YouTube',
    re: '^[A-Za-z0-9_-]{11}$',
    src: 'https://www.youtube-nocookie.com/embed/{id}?autoplay=1',
    page: 'https://www.youtube.com/watch?v={id}',
    allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
    poster: 'https://i.ytimg.com/vi/{id}/hqdefault.jpg',
  },
  vimeo: {
    name: 'Vimeo',
    re: '^[0-9]{6,12}$',
    src: 'https://player.vimeo.com/video/{id}?autoplay=1',
    page: 'https://vimeo.com/{id}',
    allow: 'autoplay; picture-in-picture; fullscreen',
  },
  loom: {
    name: 'Loom',
    re: '^[0-9a-f]{32}$',
    src: 'https://www.loom.com/embed/{id}?autoplay=1',
    page: 'https://www.loom.com/share/{id}',
    allow: 'autoplay; fullscreen',
  },
  spotify: {
    name: 'Spotify',
    re: '^(track|album|playlist|episode|show)/[A-Za-z0-9]{22}$',
    src: 'https://open.spotify.com/embed/{id}',
    page: 'https://open.spotify.com/{id}',
    allow: 'autoplay; encrypted-media; clipboard-write',
    h: 352,
  },
  soundcloud: {
    name: 'SoundCloud',
    re: '^[0-9]{1,12}$',
    src: 'https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F{id}&auto_play=true',
    page: 'https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F{id}',
    allow: 'autoplay',
    h: 166,
  },
  bandcamp: {
    name: 'Bandcamp',
    re: '^(track|album)=[0-9]{1,12}$',
    src: 'https://bandcamp.com/EmbeddedPlayer/{id}/size=large/bgcol=ffffff/linkcol=0687f5/tracklist=false/artwork=small/transparent=true/',
    page: 'https://bandcamp.com/EmbeddedPlayer/{id}/size=large/bgcol=ffffff/linkcol=0687f5/',
    allow: '',
    h: 120,
  },
  'google-maps': {
    name: 'Google Maps',
    re: "^(?=.*[A-Za-z0-9])[A-Za-z0-9 ,.'-]{1,120}$",
    src: 'https://www.google.com/maps?q={id}&output=embed',
    page: 'https://www.google.com/maps?q={id}',
    allow: '',
    h: 400,
    q: true,
  },
  // checked 2026-12-07 against the vendor's published embed code
  'google-forms': {
    name: 'Google Forms',
    re: '^[A-Za-z0-9_-]{20,120}$',
    src: 'https://docs.google.com/forms/d/e/{id}/viewform?embedded=true',
    page: 'https://docs.google.com/forms/d/e/{id}/viewform',
    allow: '',
    h: 800,
    form: true,
  },
  // checked 2026-12-07 against the vendor's published embed code
  tally: {
    name: 'Tally',
    re: '^[A-Za-z0-9]{3,12}$',
    src: 'https://tally.so/embed/{id}?transparentBackground=1',
    page: 'https://tally.so/r/{id}',
    allow: '',
    h: 500,
    form: true,
  },
  // format and height from https://calendly.com/help/how-to-embed-calendly-with-an-iframe
  calendly: {
    name: 'Calendly',
    re: '^[A-Za-z0-9_-]{1,64}(?:/[A-Za-z0-9_-]{1,64})?$',
    src: 'https://calendly.com/{id}',
    page: 'https://calendly.com/{id}',
    allow: '',
    h: 700,
    form: true,
  },
  // format from https://help.archive.org/
  'internet-archive': {
    name: 'Internet Archive',
    re: '^(?!\\.{1,2}$)[A-Za-z0-9._-]{1,100}$',
    src: 'https://archive.org/embed/{id}',
    page: 'https://archive.org/details/{id}',
    allow: 'fullscreen',
  },
  // slug shape and share/embed links from https://help.ted.com/hc/en-us/articles/360003304694-How-do-I-embed-a-TED-Talk
  ted: {
    name: 'TED',
    re: '^[A-Za-z0-9_-]{1,200}$',
    src: 'https://embed.ted.com/talks/{id}',
    page: 'https://www.ted.com/talks/{id}',
    allow: 'autoplay; fullscreen; picture-in-picture',
  },
}
Object.freeze(EMBEDS)
for (const row of Object.values(EMBEDS)) Object.freeze(row)

/** The kind's `provider` choices. Frozen. */
export const EMBED_PROVIDERS: readonly string[] = Object.keys(EMBEDS)
Object.freeze(EMBED_PROVIDERS)

/** Whether `id` passes the provider's pattern. */
export const embedIdOk = (provider: unknown, id: unknown): boolean =>
  typeof provider === 'string' &&
  Object.hasOwn(EMBEDS, provider) &&
  typeof id === 'string' &&
  new RegExp(EMBEDS[provider].re).test(id)

/** The origins the embeds' frames load from, for a page that restricts where frames may come from. Frozen. */
export const EMBED_ORIGINS: readonly string[] = [
  ...new Set(Object.values(EMBEDS).map(s => new URL(s.src).origin)),
]
Object.freeze(EMBED_ORIGINS)

/** The checked URL for a provider and id, or null. `which` picks the frame address, the plain link or the poster image. */
export function embedUrl(
  provider: unknown,
  id: unknown,
  which: 'src' | 'page' | 'poster' = 'page',
): string | null {
  if (!embedIdOk(provider, id)) return null
  const s = EMBEDS[provider as string]
  const t = s[which]
  return t
    ? t.replace('{id}', s.q ? encodeURIComponent(id as string) : (id as string))
    : null
}
