export type NoteDocumentType = 'delivery' | 'collection' | 'return';
export const noteDocuments = {
  delivery: { label: 'Delivery Note', name: 'Delivery', noun: 'delivery', plural: 'deliveries', verb: 'deliver', past: 'Delivered', path: '/delivery-notes' },
  collection: { label: 'Collection Note', name: 'Collection', noun: 'collection', plural: 'collections', verb: 'collect', past: 'Collected', path: '/collection-notes' },
  return: { label: 'Return Note', name: 'Return', noun: 'return', plural: 'returns', verb: 'return', past: 'Returned', path: '/return-notes' },
} as const;
export const noteApiPath = (type: NoteDocumentType = 'delivery') => '/api' + noteDocuments[type].path;
