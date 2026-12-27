import type { Data, Limits, SiteDocument } from '@culmjs/core'
import type { MediaFile } from '../folder/files.ts'
import type { Project } from '../folder/project.ts'
import type { TrackerOptions } from '../folder/trackers.ts'

/**
 * One read of a folder for one request: the head's document and rows, the ceilings that revision was judged with, and the files,
 * held fonts and project one measure, render or build works from. A request that takes this and nothing else cannot mix two states of the folder.
 */
export type FolderSnapshot = {
  revision: number
  doc: SiteDocument
  data: Data
  limits?: Limits
  favicon?: string
  /** The `head` and `analytics` of culm.json as the project reads them now. */
  trackers?: TrackerOptions
  held: Project['held']
  /** `assets/` and `fonts/` with the SHA-256 of each, as `culm build` hashes them. */
  hashes: MediaFile[]
  project: Project
}
