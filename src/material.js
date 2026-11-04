/** Bentuk lampiran untuk klien. storage_key sengaja tidak disertakan. */
export function toAttachment(row) {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    ...(row.kind === 'link'
      ? { url: row.url }
      : { mimeType: row.mime_type, sizeBytes: Number(row.size_bytes) }),
    createdAt: row.created_at,
  };
}

export function toMaterial(row, attachments = []) {
  return {
    id: row.id,
    classId: row.class_id,
    authorId: row.author_id,
    title: row.title,
    body: row.body,
    createdAt: row.created_at,
    attachments: attachments.map(toAttachment),
  };
}