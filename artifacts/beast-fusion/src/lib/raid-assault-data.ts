import type { RaidParticipant } from './raid-db';

export function raidAssaultPetsFromTop(participants: RaidParticipant[]) {
  return participants.slice(0, 10).map((participant, index) => ({
    id: participant.user_id,
    name: participant.pet.name,
    imagePath: participant.pet.image_path,
    level: participant.pet.level,
    rank: participant.rank ?? index + 1,
  }));
}
