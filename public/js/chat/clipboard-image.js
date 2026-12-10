const isImage = (file) => !!file && String(file.type).startsWith("image/");

/** The first image in a clipboard-like object (files, then file items), or null. */
export function clipboardImage(data) {
  const files = Array.from(data?.files ?? []);
  const fromFiles = files.find(isImage);
  if (fromFiles) return fromFiles;
  for (const item of Array.from(data?.items ?? [])) {
    if (item.kind !== "file" || !String(item.type).startsWith("image/")) continue;
    const file = item.getAsFile?.();
    if (isImage(file)) return file;
  }
  return null;
}
