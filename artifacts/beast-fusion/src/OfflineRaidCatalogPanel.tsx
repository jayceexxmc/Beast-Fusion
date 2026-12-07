import {
  OFFLINE_RAID_DIFFICULTIES,
  type OfflineRaidDifficultyId,
} from './lib/offline-raid-balance';
import {
  OFFLINE_ROOM_RAID_CATALOG_EXPORTED_AT,
  OFFLINE_ROOM_RAID_TEMPLATES,
} from './lib/offline-raid-catalog';

const difficultyById = new Map<OfflineRaidDifficultyId, (typeof OFFLINE_RAID_DIFFICULTIES)[number]>(
  OFFLINE_RAID_DIFFICULTIES.map((difficulty) => [difficulty.id, difficulty]),
);

export function OfflineRaidCatalogPanel() {
  return (
    <section className="offline-card offline-raid-catalog" aria-labelledby="offline-raid-catalog-title">
      <div>
        <p className="offline-eyebrow">Bundled content · Local only</p>
        <h2 id="offline-raid-catalog-title">Room raid bosses</h2>
        <p>
          These six approved boss templates and their artwork are included in the app, so this catalog
          opens without internet. Snapshot: {OFFLINE_ROOM_RAID_CATALOG_EXPORTED_AT}.
        </p>
        <p className="offline-raid-bonus">
          Each additional distinct raider adds 20% to coins and account/pet XP. Every 50 pet levels
          adds another 20% for that player.
        </p>
      </div>

      <div className="offline-raid-grid">
        {OFFLINE_ROOM_RAID_TEMPLATES.map((template) => {
          const difficulty = difficultyById.get(template.defaultDifficultyId);
          if (!difficulty) return null;
          const rewards = difficulty.baseReward;

          return (
            <article className="offline-raid-boss" key={template.id} data-testid={`raid-template-${template.id}`}>
              <div className="offline-raid-art">
                {template.backgroundArt && (
                  <img
                    className="offline-raid-background"
                    src={template.backgroundArt}
                    alt=""
                    aria-hidden="true"
                  />
                )}
                <img
                  src={template.bossArt}
                  alt={`${template.name} raid boss`}
                  loading="lazy"
                  data-testid={`img-raid-boss-${template.id}`}
                />
              </div>
              <div className="offline-raid-boss-copy">
                <div className="offline-raid-title-row">
                  <h3 data-testid={`text-raid-name-${template.id}`}>{template.name}</h3>
                  <span className="offline-raid-difficulty">{difficulty.label}</span>
                </div>
                <p className="offline-raid-hp">
                  {difficulty.baseHp.toLocaleString()} base HP · +{difficulty.hpPerPetLevel.toLocaleString()} per pet level
                </p>
                <p className="offline-raid-rewards" data-testid={`text-raid-rewards-${template.id}`}>
                  {rewards.coins.toLocaleString()} coins · {rewards.accountXp.toLocaleString()} account XP
                  · {rewards.petXp.toLocaleString()} pet XP · {rewards.fusionCells} Fusion Cells
                </p>
                {(template.boostedElements.length > 0 || template.petPills > 0 || template.cosmetics.length > 0) && (
                  <div className="offline-raid-extras">
                    {template.boostedElements.length > 0 && (
                      <span>Boosted: {template.boostedElements.join(', ')}</span>
                    )}
                    {template.petPills > 0 && <span>{template.petPills} Pet Pills</span>}
                    {template.cosmetics.length > 0 && (
                      <span>{template.cosmetics.map((cosmetic) => cosmetic.name).join(' · ')}</span>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <div className="offline-raid-notice" role="note" data-testid="status-offline-raid-catalog">
        The catalog is available offline; raid combat, pet enrollment, and reward claiming still need
        to be connected to local progression.
      </div>
    </section>
  );
}
