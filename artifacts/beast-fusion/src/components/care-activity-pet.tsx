/** Keep the current selection visible without implying old breeding tasks change owner. */
export function CareActivityPet({ card, nickname }: {
  card: { id: string; name: string } | null; nickname?: string | null;
}) {
  return <div className="care-activity-pet" data-testid="text-activity-pet" data-card-id={card?.id ?? ''}>
    <span>Active pet:</span><strong>{card ? nickname?.trim() || card.name : 'None selected'}</strong>
    {card && nickname?.trim() && nickname.trim() !== card.name && <span>({card.name})</span>}
  </div>;
}
