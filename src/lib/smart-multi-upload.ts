/**
 * Upload múltiplo homogêneo.
 *
 * A partir do campo em que o técnico clicou:
 * 1. A 1ª foto fica nesse campo.
 * 2. Cada foto seguinte cria um bloco novo do mesmo campo, imediatamente abaixo.
 * O campo irmão do par (Etiqueta, Cabo Fim, etc.) não recebe foto automaticamente.
 */

export type SmartPairedAssignment<TCampo extends string, TPhoto> = {
  itemId: string;
  campo: TCampo;
  file: TPhoto;
  /** true quando o item foi criado nesta distribuição. */
  isNewItem: boolean;
};

export type SmartSlotAssignment<TPhoto> = {
  slotId: string;
  file: TPhoto;
  /** true quando o slot foi criado nesta distribuição. */
  isNewSlot: boolean;
};

/**
 * Lista de itens com vários campos de foto (Cabo = início/fim; Equipamento = foto/etiqueta).
 * Só o `startCampo` é preenchido. Fotos extras viram itens novos inseridos após o item clicado.
 */
export function planSmartPairedListUpload<
  TItem extends { id: string },
  TPhoto,
  TCampo extends string,
>(
  items: TItem[],
  photos: TPhoto[],
  options: {
    /** Mantido na assinatura para os chamadores; a distribuição usa apenas `startCampo`. */
    campos: readonly TCampo[];
    startItemId: string;
    startCampo: TCampo;
    createEmptyItem: () => TItem;
  },
): {
  assignments: SmartPairedAssignment<TCampo, TPhoto>[];
  /** Itens novos, na ordem em que devem aparecer logo abaixo do item de origem. */
  newItems: TItem[];
  insertAfterId: string;
} {
  if (photos.length === 0) {
    return { assignments: [], newItems: [], insertAfterId: options.startItemId };
  }

  const campo = options.startCampo;
  const startId = items.some((item) => item.id === options.startItemId)
    ? options.startItemId
    : (items[0]?.id ?? options.startItemId);

  const assignments: SmartPairedAssignment<TCampo, TPhoto>[] = [
    {
      itemId: startId,
      campo,
      file: photos[0],
      isNewItem: false,
    },
  ];
  const newItems: TItem[] = [];

  for (let photoIdx = 1; photoIdx < photos.length; photoIdx++) {
    const novo = options.createEmptyItem();
    newItems.push(novo);
    assignments.push({
      itemId: novo.id,
      campo,
      file: photos[photoIdx],
      isNewItem: true,
    });
  }

  return { assignments, newItems, insertAfterId: startId };
}

/**
 * Lista linear do mesmo campo (vários slots de uma única evidência).
 * A 1ª foto fica no slot clicado; as demais entram em slots novos logo abaixo,
 * sem sobrescrever os slots que já existiam depois dele.
 */
export function planSmartSlotListUpload<TSlot extends { id: string }, TPhoto>(
  slots: TSlot[],
  photos: TPhoto[],
  options: {
    startSlotId: string;
    createEmptySlot: () => TSlot;
  },
): {
  assignments: SmartSlotAssignment<TPhoto>[];
  /** Lista completa, com os slots novos já inseridos após o slot de origem. */
  nextSlots: TSlot[];
} {
  if (photos.length === 0) {
    return { assignments: [], nextSlots: slots };
  }

  const nextSlots = slots.map((slot) => ({ ...slot }));
  let startIdx = nextSlots.findIndex((slot) => slot.id === options.startSlotId);
  if (startIdx < 0) {
    if (nextSlots.length === 0) {
      nextSlots.push(options.createEmptySlot());
    }
    startIdx = 0;
  }

  const assignments: SmartSlotAssignment<TPhoto>[] = [
    {
      slotId: nextSlots[startIdx].id,
      file: photos[0],
      isNewSlot: !slots.some((slot) => slot.id === nextSlots[startIdx].id),
    },
  ];
  const created: TSlot[] = [];
  for (let photoIdx = 1; photoIdx < photos.length; photoIdx++) {
    const slot = options.createEmptySlot();
    created.push(slot);
    assignments.push({
      slotId: slot.id,
      file: photos[photoIdx],
      isNewSlot: true,
    });
  }
  nextSlots.splice(startIdx + 1, 0, ...created);

  return { assignments, nextSlots };
}

/**
 * Substitui o item no índice pela sequência recebida e preserva o que vinha depois.
 * Índice além do fim apenas anexa.
 */
export function splicePhotosAt<T>(items: T[], index: number, incoming: T[]): T[] {
  if (incoming.length === 0) return items;
  const at = Math.max(0, Math.min(index, items.length));
  const replacing = at < items.length;
  return [...items.slice(0, at), ...incoming, ...items.slice(replacing ? at + 1 : at)];
}

/** Insere itens novos imediatamente depois de `afterId` (ou no fim, se o id não existir). */
export function insertItemsAfter<TItem extends { id: string }>(
  list: TItem[],
  afterId: string,
  newItems: TItem[],
): TItem[] {
  if (newItems.length === 0) return list;
  const ids = new Set(list.map((item) => item.id));
  const extras = newItems.filter((item) => !ids.has(item.id));
  if (extras.length === 0) return list;
  const idx = list.findIndex((item) => item.id === afterId);
  if (idx < 0) return [...list, ...extras];
  return [...list.slice(0, idx + 1), ...extras, ...list.slice(idx + 1)];
}

/**
 * Garante que os itens novos existam na lista (idempotente por id).
 * Prefira `insertItemsAfter` no upload múltiplo, para manter a ordem logo abaixo da origem.
 */
export function ensureItemsAppended<TItem extends { id: string }>(
  list: TItem[],
  newItems: TItem[],
): TItem[] {
  if (newItems.length === 0) return list;
  const ids = new Set(list.map((item) => item.id));
  const extras = newItems.filter((item) => !ids.has(item.id));
  return extras.length ? [...list, ...extras] : list;
}
