/**
 * The class of a link that opens its image in full size, over the page
 * (`imageLinks.ts` writes it, `ImageZoom.astro` reads it). With no
 * dependency: the browser uses it.
 */
export const ZOOM_CLASS = 'image-zoom'

/** The id of the dialog that shows it, on a post's page (`ids.ts` keeps it) */
export const ZOOM_DIALOG_ID = 'image-zoom-dialog'
