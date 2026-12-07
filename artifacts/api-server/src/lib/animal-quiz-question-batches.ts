export function isValidAnimalQuizBatchOffset(questionCount: number) {
  return Number.isSafeInteger(questionCount)
    && questionCount >= 20
    && (questionCount % 20 === 0
      || (questionCount >= 50 && (questionCount - 50) % 20 === 0));
}
