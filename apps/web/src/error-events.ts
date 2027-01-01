/** What error event `e` has to tell of: nothing for one without an error, of a script of another origin, nor for the ResizeObserver's
 * notice that some sizes are told in the next frame, which some phones' WebViews give in words as the error. */
export const thrown = (e: ErrorEvent): unknown => (e.message.startsWith("ResizeObserver loop") ? null : e.error);
