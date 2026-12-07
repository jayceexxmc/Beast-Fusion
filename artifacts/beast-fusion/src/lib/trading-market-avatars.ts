type ListingSeller = {
  seller_id: string | null;
  is_mine: boolean;
};

export function fillOwnListingSellerIds<T extends ListingSeller>(listings: T[], viewerId?: string): T[] {
  if (!viewerId) return listings;
  return listings.map(listing => listing.is_mine && !listing.seller_id
    ? { ...listing, seller_id: viewerId }
    : listing);
}
