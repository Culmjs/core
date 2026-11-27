/** A web service the site's pages may call. `reports` marks the one that also receives policy violation reports. */
export type Backend = { name: string; url: string; reports?: true }

/** The most backends a site declares. */
export const MAX_BACKENDS = 8
/** The most origins `origins.img` lists. */
export const MAX_ORIGINS = 16
