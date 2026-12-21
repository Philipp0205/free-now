/** Remove one hours block without changing the saved schedule. */
export function removeHoursBlock(blocks, index) {
  return blocks.filter((_, position) => position !== index);
}
