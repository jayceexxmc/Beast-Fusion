export type OfflinePackShopKey = 'wild' | 'air' | 'earth' | 'water' | 'fusion';

export type OfflinePackShopOffer = {
  key: OfflinePackShopKey;
  name: string;
  price: number;
  cardCount: number;
  description: string;
};

export const OFFLINE_PACK_SHOP_OFFERS: readonly OfflinePackShopOffer[] = [
  { key: 'wild', name: 'Wild Pack', price: 100, cardCount: 3, description: 'Three cards from the full local animal catalog.' },
  { key: 'air', name: 'Air Pack', price: 100, cardCount: 3, description: 'Three Air-aligned animal cards.' },
  { key: 'earth', name: 'Earth Pack', price: 100, cardCount: 3, description: 'Three Earth-aligned animal cards.' },
  { key: 'water', name: 'Water Pack', price: 100, cardCount: 3, description: 'Three Water-aligned animal cards.' },
  { key: 'fusion', name: 'Fusion Pack', price: 100, cardCount: 5, description: 'Five guaranteed duplicate copies for Fusion recipes.' },
];

export const OFFLINE_PACK_BULK_BUY_QUANTITY = 10;
export const OFFLINE_PACK_BULK_BONUS_QUANTITY = 1;

export type OfflinePackPurchaseQuote = {
  packKey: OfflinePackShopKey;
  packName: string;
  pricePerPack: number;
  purchasedQuantity: number;
  bonusQuantity: number;
  receivedQuantity: number;
  coinsSpent: number;
};

export function quoteOfflinePackPurchase(
  packKey: string,
  quantity: number,
): OfflinePackPurchaseQuote {
  const offer = OFFLINE_PACK_SHOP_OFFERS.find((entry) => entry.key === packKey);
  if (!offer) throw new Error('That pack is not available in the local shop.');
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > OFFLINE_PACK_BULK_BUY_QUANTITY) {
    throw new Error(`Choose between 1 and ${OFFLINE_PACK_BULK_BUY_QUANTITY} packs.`);
  }
  const bonusQuantity = quantity === OFFLINE_PACK_BULK_BUY_QUANTITY
    ? OFFLINE_PACK_BULK_BONUS_QUANTITY
    : 0;
  const coinsSpent = offer.price * quantity;
  if (!Number.isSafeInteger(coinsSpent)) throw new Error('That pack order exceeds the local shop limit.');
  return {
    packKey: offer.key,
    packName: offer.name,
    pricePerPack: offer.price,
    purchasedQuantity: quantity,
    bonusQuantity,
    receivedQuantity: quantity + bonusQuantity,
    coinsSpent,
  };
}
