/** The password dictionary, in a file of its own: it weighs as much as the whole form. */
export async function loadPasswordEstimator() {
  return (await import('zxcvbn')).default
}
