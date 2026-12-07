const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

(async () => {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: 'vite.config.ts',
    server: { middlewareMode: true },
  });
  try {
    const { BibleTriviaScreen } = await vite.ssrLoadModule('/src/components/bible-trivia-screen.tsx');
    const feedback = {
      selectedId: 'wrong-choice',
      correctId: 'correct-choice',
      correctAnswer: 'The Garden of Eden',
      reference: 'GEN 2:8',
      explanation: 'God planted a garden in Eden.',
      isCorrect: false,
      heartRestored: false,
      accountXp: 0,
      coins: 0,
      milestoneBonus: false,
    };
    const props = {
      sets: [{ id: 'genesis', title: 'Genesis', description: 'Fixture set', answered: 120, total: 120, completed: true }],
      status: 'ended',
      currentSet: { id: 'genesis', title: 'Genesis', description: 'Fixture set', answered: 120, total: 120, completed: true },
      selectedSet: 'genesis',
      selectedSetProgress: 120,
      question: null,
      feedback,
      completionReward: null,
      score: 119,
      misses: 1,
      correctStreak: 0,
      bestScore: 119,
      secondsRemaining: 0,
      offlineStatus: '',
      loading: false,
      busy: false,
      error: '',
      endReason: 'Set complete.',
      canContinueSetStreak: false,
      weekLabel: 'This week',
      leaderboard: [],
      ownRank: null,
      updatedAt: null,
      onSelectSet() {},
      onStart() {},
      onAnswer() {},
      onPause() {},
      onResume() {},
      onRestart() {},
      onNext() {},
      onExit() {},
      onRefreshLeaderboard() {},
      onDismissCompletionReward() {},
    };
    const wrongAnswerMarkup = renderToStaticMarkup(React.createElement(BibleTriviaScreen, props));
    assert.match(wrongAnswerMarkup, /data-testid="status-bibletrivia-final-answer"/);
    assert.match(wrongAnswerMarkup, /The answer is The Garden of Eden/);
    assert.match(wrongAnswerMarkup, /GEN 2:8/);

    const correctAnswerMarkup = renderToStaticMarkup(React.createElement(BibleTriviaScreen, {
      ...props,
      feedback: { ...feedback, selectedId: 'correct-choice', isCorrect: true },
    }));
    assert.doesNotMatch(correctAnswerMarkup, /data-testid="status-bibletrivia-final-answer"/);

    const cosmeticRewardMarkup = renderToStaticMarkup(React.createElement(BibleTriviaScreen, {
      ...props,
      completionReward: { id: 'cosmetic-id', key: 'name-rainbow', kind: 'name_color', name: 'Rainbow Name', symbol: '🌈' },
    }));
    assert.match(cosmeticRewardMarkup, /data-testid="dialog-bibletrivia-cosmetic-reward"/);
    assert.match(cosmeticRewardMarkup, /Rainbow Name/);

    const replayMarkup = renderToStaticMarkup(React.createElement(BibleTriviaScreen, {
      ...props,
      status: 'ready',
      feedback: null,
      completionReward: null,
    }));
    const replayButton = replayMarkup.match(/<button[^>]*data-testid="button-bibletrivia-start"[^>]*>/)?.[0] ?? '';
    assert.match(replayMarkup, /Replay this set/);
    assert.match(replayMarkup, /every correct answer earns rewards/);
    assert.doesNotMatch(replayButton, /disabled/);
    console.log('PASS: a wrong final response reveals its correct answer at run end even below three misses; correct responses do not show a misleading correction.');
  } finally {
    await vite.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
