/**
 * Sorts the guides a run finds into sizes, so journeys open a mixture and
 * results can be read by size. Sizes are thirds of the guides found, not
 * fixed limits: "large" means large for that environment.
 *
 * @module guide-sizes
 */

const GUIDE_SIZES = ['small', 'medium', 'large']

/**
 * Everything opening a guide downloads, apart from static files.
 *
 * @param {{ pageBytes: number, imageBytes: number }} guide - The guide.
 * @returns {number} Bytes.
 */
function totalBytes (guide) {
  return guide.pageBytes + guide.imageBytes
}

/**
 * Gives each guide its size.
 *
 * @template {{ pageBytes: number, imageBytes: number }} T
 * @param {T[]} guides - Measured guides.
 * @returns {(T & { size: string })[]} The guides, smallest first.
 */
function withSizes (guides) {
  return [...guides]
    .sort((a, b) => totalBytes(a) - totalBytes(b))
    .map((guide, index) => ({
      ...guide,
      size: GUIDE_SIZES[
        Math.floor(index * GUIDE_SIZES.length / guides.length)
      ]
    }))
}

/**
 * Picks guides of each size in turn, so any three in a row are a mixture.
 *
 * @template {{ size: string }} T
 * @param {T[]} guides - Guides with sizes.
 * @param {number} count - How many to pick.
 * @returns {T[]} The guides picked.
 */
function mixtureOf (guides, count) {
  const bySize = GUIDE_SIZES.map((size) =>
    guides.filter((guide) => guide.size === size)
  )

  return guides
    .flatMap((_, index) => bySize.map((sized) => sized[index]))
    .filter(Boolean)
    .slice(0, count)
}

/**
 * The guides for one turn. Turns work through every guide before repeating,
 * mixing sizes, so virtual users taking different turns open different
 * guides.
 *
 * @template {{ size: string }} T
 * @param {T[]} guides - Guides with sizes.
 * @param {number} turn - From 0: the scenario's `iterationInTest`, which no
 *   two virtual users share.
 * @param {number} [count] - Guides each turn takes.
 * @returns {T[]} The turn's guides.
 */
function guidesForTurn (guides, turn, count = 1) {
  const mixed = mixtureOf(guides, guides.length)

  return Array.from(
    { length: Math.min(count, mixed.length) },
    (_, index) => mixed[(turn * count + index) % mixed.length]
  )
}

export { GUIDE_SIZES, guidesForTurn, mixtureOf, totalBytes, withSizes }
