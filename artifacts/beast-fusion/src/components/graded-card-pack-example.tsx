import gradedPomskyLoboCrespo from '@/assets/graded-pomsky-lobo-crespo.jpg';

export function GradedCardPackExample() {
  return <div className="eco-grade-pack-preview" data-testid="graded-card-pack-example">
    <img
      src={gradedPomskyLoboCrespo}
      alt="Lobo Crespo's Pomsky in a BFA Grade 10 slab"
      data-testid="img-graded-card-pack-pomsky"
    />
  </div>;
}
