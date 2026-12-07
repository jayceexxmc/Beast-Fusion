import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { playerErrorMessage } from '@/lib/player-message';
import { moderatePlayerText } from '@/lib/profanity-check';
import { removeCurrentDeviceInboxAlerts } from '@/lib/phone-push';
import { bestiaryCatalogTotal } from '@/lib/economy-db';
import { bestiaryOwnedEntryKeys } from '@/lib/bestiary-counts';
import { AuthCatalogBackground } from '@/components/auth-catalog-background';
import { loadLoginFeatures, loginFeatureMediaUrl, type LoginFeature } from '@/lib/login-features-db';
import { CoinHistory } from '@/components/coin-history';
import { CardGradingHub, CardGradingPanel } from '@/components/card-grading-panel';
import { CustomCardVisibilityControl } from '@/components/custom-card-visibility';
import { CustomCardComplexAbilityControl } from '@/components/custom-card-complex-ability-control';
import { createPortal } from 'react-dom';
import { authEmailRedirectUrl } from '@/lib/auth-redirect';
import { FUSION_ART_ACCEPT, validateFusionArtFile } from '@/lib/fusion-art-file';
import { FusionIngredientPicker } from '@/components/fusion-ingredient-picker';
import { FusionElementFields } from '@/components/fusion-element-fields';
import { FusionCellIcon } from '@/components/fusion-cell-icon';
import { fusionIngredientElements, normalizeFusionElements, validFusionElements } from '@/lib/fusion-elements';
import { GameSoundToggle, useGameVictory } from '@/components/game-audio';
import { withSessionRestoreDeadline } from '@/lib/auth-request';
import { recoverStalePageScrollLock } from '@/lib/page-scroll-lock';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  accountLevelForXp as levelFor,
  accountLevelProgress as levelProgress,
  accountXpToNext as xpForNext,
} from '@/lib/account-level';
import { isDoubleWeekendActive } from '@/lib/double-weekend';
import { isGameFullscreenActive, setNativeFullscreenActive, subscribeGameFullscreenState } from '@/lib/game-fullscreen-state';
import { HubAppearanceProvider, useHubAppearance } from '@/components/hub-appearance-provider';
import './pages/fusion-lab-visual.css';
import './pages/site-seasonal-visual.css';
import './pages/site-seasonal-polish.css';
import './pages/site-green-frames.css';
import './pages/home-dashboard.css';
import { ErrorBoundary } from '@/components/error-boundary';
import { collectCompletionBonus, collectMinigameTreasureBonus } from '@/lib/completion-bonus';
import { awardedLevelRewardsForRange, collectLevelRewardsOnLoad, loadAvatarCosmeticInventory, type LevelRewardReceipt } from '@/lib/level-rewards';
import { CompletionBonus } from '@/components/completion-bonus';
import { Gem, Heart, Medal, Palette } from 'lucide-react';
import { Toaster } from '@/components/ui/toaster';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Route, Switch, Link, useLocation, useSearch, Router as WouterRouter } from 'wouter';
import { RankedName } from '@/components/ranked-name';
import { ArenaObjective } from '@/components/arena-objective';
import { ArenaAudioControls } from '@/components/arena-audio';
import { BattlePoints, CardPointEstimate } from '@/components/battle-points';
import { ARENA_REVEAL_MS, arenaPlace, ordinal, cardPointParts, cardPointPreview, highestPowerInHand } from '@/lib/arena-scoring';
import { readSimpleModeFastRevealPreference, setSimpleModeFastRevealPreference } from '@/lib/simple-mode-reveal-preference';
import complexModeBattlePreview from '@/assets/complex-mode-battle-preview.jpg';
import simpleModeBattlePreview from '@/assets/simple-mode-battle-preview.mp4';
import './pages/arena-improvements.css';
import { DeckEditor } from '@/components/deck-editor';
import { supabase, supabaseConfigured, requireDb, getProfile, loadCardsWithOwnedVariants, loadOwnedCardCount, loadDecks, loadMatches, saveDeck, startMatch, finishMatch, forfeitSoloMatch, recoverSoloMatch, type SoloRecovery, cardImageUrl, cardDisplayArtPath, cardElements, cardHasElement, type CardRecord, type Rarity, type Challenge, type Deck, type MatchRecord, type Profile, type ElementType } from '@/lib/beast-db';
import { normalizeCardCropZoom } from '@/lib/card-art-display';
import { ArenaPlayAgain } from '@/components/arena-play-again';
import { getOfflineSessionById, listOfflineSessions, queueOfflineCompletion, saveOfflineSession, type OfflineSession } from '@/lib/offline-minigame-store';
import { syncOfflineArena, storePreparedArena, offlineArenaHref, replayOfflineArena, type ArenaOfflinePayload, type ArenaOfflineSession } from '@/lib/offline-arena';
import { OnlineMenu, OnlineRoom, OnlineJoin, OnlineHistoryPanel, OnlinePlayBanner, ArenaCard, RankIcon } from '@/pages/online';
import { ArenaForfeitButton, ArenaPlayHint } from '@/components/arena-forfeit';
import { ArenaHand } from '@/components/arena-hand';
import type { Session } from '@supabase/supabase-js';
import { Activity, ArrowLeft, ArrowRight, BookOpen, Check, CircleHelp, Crown, Eye, EyeOff, Flag, Layers, LogOut, Minus, Plus, Search, Settings, Shield, Sparkles, Swords, Trash2, Trophy, X, RotateCcw, Pencil, Copy, RefreshCw, Clock3, Globe2, Coins, PawPrint, Gift, Dices, Users } from 'lucide-react';
import { borderClass, CardEffects, CardParticles, CosmeticSticker } from '@/components/cosmetics';
import { CardEffectsToggle } from '@/components/card-effects-toggle';
import { CardPageSizeSelect, type CardPageSize, type CollectionPageSize } from '@/components/card-page-size-select';
import { CosmeticsStudio } from '@/components/cosmetics-studio';
import { AvatarCosmeticsPicker, PlayerAvatar } from '@/components/player-avatar';
import { EconomyProvider, useEconomy, coinsForMatch } from '@/components/economy-provider';
import { CardTraits, ElementPills, RarityBadge, RaritySymbol, ProceduralArt, hasProceduralArt, CARD_RARITIES, RARITIES, RARITY_LABEL, normalizeRarity } from '@/components/card-traits';
import { ThemeSettings } from '@/components/theme-provider';
import { checkFusionRecipe, createFusionCard, getComplexFusionAbilityOffers, renameRewardFusion, rewardFusionRenameState, type ComplexFusionAbilityOffer, type FusionRecipeCheck, type RewardFusionRenameState } from '@/lib/fusion-db';
import { findRandomUndiscoveredRecipe } from '@/lib/fusion-random-recipe';
import { fusionRarityOdds } from '@/lib/fusion-rarity';
import { ALL_COMPLEX_ABILITIES, COMPLEX_ABILITIES } from '@/lib/complex-mode/rules';
import { collectionCardTypeLabel } from '@/lib/collection-card-label';
import type { CollectionCategoryFilter } from '@/lib/collection-sort';
import { filterAndSortCollectionCards, type CollectionCardSort } from '@/lib/collection-card-query';
import { automaticFusionDetails } from '@/lib/fusion-details';
import { ArtworkSaveUncertainError, loadFusionArtRetryCredits, prepareFusionArt, removePersonalArtworkIfUnreferenced, requestFusionArtRetry, requestGeneratedFusionArt, saveArtworkWithReconciliation, savePersonalCloudflareFusionCrop, savePersonalFusionArtworkUpload, uploadFusionArt } from '@/lib/fusion-art';
import { FusionArtPicker } from '@/components/fusion-art-picker';
import { PersonalFusionArtCropper, PrivateFusionArtCropper } from '@/components/personal-fusion-art-cropper';
import { FusionResultArtUpload } from '@/components/fusion-result-art-upload';
import { cropDiscoveryArt, submitDiscoveryArt } from '@/lib/discovery-art-db';
import { isFusionNetworkError } from '@/lib/fusion-network';
import { clearFusionDraft, hasFusionDraftContent, readFusionDraft, writeFusionDraft, type FusionDraft } from '@/lib/fusion-draft';
import { isEligibleFusionIngredient, recoverFusionDraftIngredients } from '@/lib/fusion-ingredient-eligibility';
import { findMissingFusionArtwork } from '@/lib/fusion-art-recovery';
import { FusionDiscoveryCredit } from '@/components/fusion-discovery-credit';
import { useProfileNotes } from '@/lib/profile-notes';
import { FavoriteButton, ProfileFieldNotes, ProfileVerseFavorites } from '@/components/profile-field-notes';
import { TrophyCollectionPanel } from '@/components/trophies-ui';
import { TrophyProfile } from '@/components/trophy-profile';
import { craftInvaluableTrophy, loadTrophyCurrencyBalances, loadTrophyState, setTrophyFavorites, type TrophyState } from '@/lib/trophies-db';
import { TreasureCollectionPanel, TreasureProfileShowcase } from '@/components/treasures-ui';
import { loadTreasureState, sellTreasure, setTreasureFavorites, type OwnedTreasure, type TreasureState } from '@/lib/treasures-db';
import '@/pages/economy.css';
import '@/pages/levels.css';
import { InboxProvider, InboxBell } from '@/components/inbox-provider';
import { careState, prefetchCareState } from '@/lib/care-db';
import { AdminUnlockCard } from '@/components/admin-unlock';
import { fetchAdminStatus, useAdminStatus } from '@/lib/admin-db';
import { enforceSingleSessionForNonAdmin } from '@/lib/auth-session-policy';
import { useAdminEntryDiscovery } from '@/lib/admin-discovery';
import { AdminAccessDiscovery } from '@/components/admin-access-discovery';
import { GameBackdrop, HubPageBackdrop, useArenaBackground, useHubBackground } from '@/components/game-backdrop';
import type { HubBackgroundTarget } from '@/lib/game-backgrounds-db';
import { CardDiscoveryPanel, OwnedVariantsSection, PrivateArtFlag, type DiscoveryCard } from '@/components/discovery-art';
import { RaidHomePreview } from '@/components/raid-home-preview';
import HomeQuests, { type Quest, type QuestClaimReceipt } from '@/components/home-quests';
import { HomeCommunityGoal } from '@/components/home-community-goal';
import { CardShowcaseHomePreview, CardShowcasePageView } from '@/components/card-showcase';
import { changePlayerDailyQuest, claimPlayerQuest, loadPlayerQuests, recordBibleHubVisit } from '@/lib/quests-db';
import { validateDeck, addBlockReason, randomLegalDeck, insufficientDiversityMessage, POWERS, MAX_PER_POWER } from '@/lib/deck-rules';
import { arenaMatchBonusSummary, ArenaFeatsGuide, BattleStreakChip, MatchCoinBreakdown } from '@/components/battle-streak';
import { DailySpinner } from '@/components/daily-spinner';
import { WeeklyRaffle } from '@/components/weekly-raffle';
import { CrateInventoryTab } from '@/components/crate-inventory-tab';
import { AccountLevelUpPopup } from '@/components/account-level-up';
import { CardFinishRewardNotice, type CardFinishReward } from '@/components/card-finish-reward-notice';
import { ROGUELITE_RUN_CARDS_CHANGED } from '@/lib/roguelite-run-events';
import {
  CRATE_FINISH_CARD_REVEALED,
  CRATE_FINISH_DIALOG_END,
  CRATE_FINISH_DIALOG_START,
  type CrateFinishCardReveal,
  type CrateFinishDialogEnd,
  type CrateFinishDialogStart,
} from '@/lib/crate-finish-events';
import { CustomCardVoucherSection } from '@/components/custom-card-voucher-section';
import { DailyFusionDiscoveryBanner } from '@/components/daily-fusion-discovery-banner';
import { MinigameRecordsPanel } from '@/components/minigame-records';
import { BibleHubRecords } from '@/components/bible-hub-records';
import { BirthdaySettings } from '@/components/birthday-settings';
import { DevotionalProgress } from '@/components/devotional-progress';
import { SiteUpdateFooter } from '@/components/site-update-footer';
import { SiteMusic } from '@/components/site-music';
import { RaidMusic } from '@/components/raid-music';
import { WelcomeGuide, HowToPlayButton } from '@/components/welcome-guide';
import { ReleaseUpdatePopup } from '@/components/release-update-popup';
import { MobileNavigationIcon } from '@/components/mobile-navigation-icon';
import { ProfileCareShowcase } from '@/components/profile-care-showcase';
import { OwnBfaProfileShowcase } from '@/components/bfa-profile-showcase';
import { OwnFakimalProfileShowcase } from '@/components/fakimal-profile-showcase';
import { ResultHero, resultTone } from '@/components/result-hero';
import { SpecimenCard } from '@/components/specimen-card';
import { HomePublicRoomFeed } from '@/components/home-public-room-feed';
import { PublicLobbyRequestMonitor } from '@/components/public-lobby-request-monitor';
import { WebsiteInstallCta } from '@/components/website-install-cta';

// Load specialized screens only when visited, not during login/Home startup.
const ShopPage = lazy(() => import('@/pages/shop').then(m => ({ default: m.ShopPage })));
const RankedPage = lazy(() => import('@/pages/ranked').then(m => ({ default: m.RankedPage })));
const ArenaTutorial = lazy(() => import('@/pages/arena-tutorial').then(m => ({ default: m.ArenaTutorial })));
const TradingMarketPage = lazy(() => import('@/pages/trading-market').then(m => ({ default: m.TradingMarketPage })));
const PaidStorePage = lazy(() => import('@/pages/paid-store').then(m => ({ default: m.PaidStorePage })));
const BibleTriviaPage = lazy(() => import('@/pages/bible-trivia').then(m => ({ default: m.BibleTriviaPage })));
const AvatarStylesPage = lazy(() => import('@/pages/avatar-styles').then(m => ({ default: m.AvatarStylesPage })));
const FriendsPageView = lazy(() => import('@/pages/friends').then(m => ({ default: m.FriendsPage })));
const FriendProfilePageView = lazy(() => import('@/pages/friends').then(m => ({ default: m.FriendProfilePage })));
const BestiaryPage = lazy(() => import('@/pages/bestiary').then(m => ({ default: m.BestiaryPage })));
const AdminPage = lazy(() => import('@/pages/admin').then(m => ({ default: m.AdminPage })));
const CarePage = lazy(() => import('@/pages/care').then(m => ({ default: m.CarePage })));
const CarePetLeaderboardPage = lazy(() => import('@/pages/care-pet-leaderboard').then(m => ({ default: m.CarePetLeaderboardPage })));
const CarePetProfilePage = lazy(() => import('@/pages/care-pet-profile').then(m => ({ default: m.CarePetProfilePage })));
const LevelsPage = lazy(() => import('@/pages/levels').then(m => ({ default: m.LevelsPage })));
const OddsPage = lazy(() => import('@/pages/odds').then(m => ({ default: m.OddsPage })));
const InboxPageView = lazy(() => import('@/pages/inbox').then(m => ({ default: m.InboxPageView })));
const AnnouncementsPageView = lazy(() => import('@/pages/announcements').then(m => ({ default: m.AnnouncementsPageView })));
const WikiPage = lazy(() => import('@/pages/wiki').then(m => ({ default: m.WikiPage })));
const FeedbackSupportPage = lazy(() => import('@/pages/feedback-support').then(m => ({ default: m.FeedbackSupportPage })));
const BiblePage = lazy(() => import('@/pages/bible').then(m => ({ default: m.BiblePage })));
const RaidPage = lazy(() => import('@/pages/raid').then(m => ({ default: m.RaidPage })));
const RaidRoomsPage = lazy(() => import('@/pages/raid-rooms').then(m => ({ default: m.RaidRoomsPage })));
const SoloRaidDensPage = lazy(() => import('@/pages/solo-raid-dens').then(m => ({ default: m.SoloRaidDensPage })));
const RaidNavigation = lazy(() => import('@/components/raid-navigation').then(m => ({ default: m.RaidNavigation })));
const MinigamesHome = lazy(() => import('@/pages/minigames').then(m => ({ default: m.MinigamesHome })));
const MinigamesJoin = lazy(() => import('@/pages/minigames').then(m => ({ default: m.MinigamesJoin })));
const MinigamesRoom = lazy(() => import('@/pages/minigames').then(m => ({ default: m.MinigamesRoom })));
const GladiatorPitPage = lazy(() => import('@/pages/gladiator-pit').then(m => ({ default: m.GladiatorPitPage })));
const YouKnowLeaderboardPage = lazy(() => import('@/pages/youknow-leaderboard').then(m => ({ default: m.YouKnowLeaderboardPage })));
const MinigameLeaderboardPage = lazy(() => import('@/pages/minigame-leaderboard').then(m => ({ default: m.MinigameLeaderboardPage })));
const TrophyWarsPage = lazy(() => import('@/pages/trophy-wars').then(m => ({ default: m.TrophyWarsPage })));
const BeastdokuPage = lazy(() => import('@/pages/beastdoku').then(m => ({ default: m.BeastdokuPage })));
const BeastPegglePage = lazy(() => import('@/pages/beast-peggle'));
const ChessPage = lazy(() => import('@/pages/chess').then(m => ({ default: m.ChessPage })));
const CheckersPage = lazy(() => import('@/pages/checkers').then(m => ({ default: m.CheckersPage })));
const AnimalArtQuizPage = lazy(() => import('@/pages/animal-art-quiz').then(m => ({ default: m.AnimalArtQuizPage })));
const ComplexDecksPage = lazy(() => import('@/pages/complex-decks').then(m => ({ default: m.ComplexDecksPage })));
const ComplexMatchPage = lazy(() => import('@/pages/complex-match').then(m => ({ default: m.ComplexMatchPage })));
const ComplexRoguelitePage = lazy(() => import('@/pages/complex-roguelite').then(m => ({ default: m.ComplexRoguelitePage })));
const WordRushPage = lazy(() => import('@/pages/word-rush').then(m => ({ default: m.WordRushPage })));

const queryClient = new QueryClient();
type ToastMessage = { text: string; tone?: 'error' | 'success' };
type ViewData = { profile: Profile | null; cards: CardRecord[]; ownedVariantIds: string[]; ownedCardCount: number; decks: Deck[]; matches: MatchRecord[]; loading: boolean; error: string };
const blankData: ViewData = { profile: null, cards: [], ownedVariantIds: [], ownedCardCount: 0, decks: [], matches: [], loading: true, error: '' };
const ELEMENTS: ElementType[] = ['Air', 'Water', 'Earth'];
const SCHEDULE: Challenge[] = [
  { biome: 'Air', rank: 'Highest' }, { biome: 'Water', rank: 'Lowest' },
  { biome: 'Earth', rank: 'Highest' }, { biome: 'Air', rank: 'Lowest' },
  { biome: 'Earth', rank: 'Highest' }, { biome: 'Water', rank: 'Lowest' },
];
const animals = ['Fox','Owl','Manta','Lynx','Crane','Otter','Ibex','Moth','Heron','Wolf','Turtle','Kite'];
function initials(text?: string | null) { return (text || 'BF').trim().slice(0, 2).toUpperCase(); }
function messageOf(error: unknown) {
  return playerErrorMessage(error);
}
function App() {
  const [session, setSession] = useState<Session | null>(null);
  const isGameFullscreen = useSyncExternalStore(
    subscribeGameFullscreenState,
    isGameFullscreenActive,
    () => false,
  );
  const [authReady, setAuthReady] = useState(!supabaseConfigured);
  const [authRestoreError, setAuthRestoreError] = useState('');
  const authRestoreRequest = useRef(0);
  const [sessionPolicy, setSessionPolicy] = useState<{
    userId: string; state: 'checking' | 'ready' | 'error'; message?: string;
  } | null>(null);
  const [sessionPolicyRetry, setSessionPolicyRetry] = useState(0);
  const [data, setData] = useState<ViewData>(blankData);
  const [levelUpNotice, setLevelUpNotice] = useState<{ from: number; to: number; username: string; rewards: LevelRewardReceipt[]; visualsUnavailable: boolean } | null>(null);
  const pendingLevelUpRewards = useRef<{ userId: string; from: number; to: number; rewards: LevelRewardReceipt[]; visualsUnavailable: boolean } | null>(null);
  const [finishRewardNotice, setFinishRewardNotice] = useState<{ id: number; awards: CardFinishReward[] } | null>(null);
  const finishRewardNoticeRef = useRef(finishRewardNotice);
  finishRewardNoticeRef.current = finishRewardNotice;
  const [crateRevealPending, setCrateRevealPending] = useState(false);
  const deferredFinishAwards = useRef<CardFinishReward[]>([]);
  const activeCrateFinishCards = useRef(new Map<string, Set<string>>());
  const recentlyRevealedCrateFinishCards = useRef(new Map<string, number>());
  const dismissedCrateFinishCards = useRef(new Map<string, number>());
  const preloadedCrateFinishCopies = useRef(new Map<string, number>());
  useEffect(() => {
    const syncNativeFullscreen = () => setNativeFullscreenActive(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncNativeFullscreen);
    syncNativeFullscreen();
    return () => document.removeEventListener('fullscreenchange', syncNativeFullscreen);
  }, []);
  const revealedCrateFinishOccurrences = useRef(new Set<string>());
  const [crateFinishRevealRevision, setCrateFinishRevealRevision] = useState(0);
  const finishCopiesSnapshot = useRef<{ userId: string; copies: Map<string, number> } | null>(null);
  const rememberPreloadedCrateFinishCards = useCallback((cardIds: string[]) => {
    for (const cardId of cardIds) {
      preloadedCrateFinishCopies.current.set(
        cardId,
        (preloadedCrateFinishCopies.current.get(cardId) ?? 0) + 1,
      );
    }
  }, []);
  const loadGeneration = useRef(0);
  const observedLevel = useRef<{ userId: string; level: number } | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [location, setLocation] = useLocation();
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const careWarmupUser = useRef('');
  const notify = useCallback((text: string, tone?: 'error' | 'success') => {
    setToast({ text, tone });
    window.setTimeout(() => setToast(null), 3800);
  }, []);
  const appendFinishNotice = useCallback((awards: CardFinishReward[]) => {
    if (!awards.length) return;
    const id = Date.now();
    setFinishRewardNotice((current) => ({
      id,
      awards: [...(current?.awards ?? []), ...awards].slice(-8),
    }));
    window.dispatchEvent(new Event(ROGUELITE_RUN_CARDS_CHANGED));
  }, []);
  const restoreSession = useCallback(async () => {
    if (!supabase) return;
    const request = ++authRestoreRequest.current;
    setAuthReady(false);
    setAuthRestoreError('');
    try {
      const { data: result, error } = await withSessionRestoreDeadline(() => supabase!.auth.getSession());
      if (authRestoreRequest.current !== request) return;
      if (error) {
        setSession(null);
        setAuthRestoreError(playerErrorMessage(error, 'Your saved sign-in could not be restored.'));
      } else {
        setSession(result.session);
        setAuthRestoreError('');
      }
      setAuthReady(true);
    } catch (error) {
      if (authRestoreRequest.current !== request) return;
      setSession(null);
      setAuthRestoreError(playerErrorMessage(error, 'Your saved sign-in could not be restored. Check your connection and try again.'));
      setAuthReady(true);
    }
  }, []);
  useEffect(() => {
    if (!supabase) return;
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      if (next || event === 'SIGNED_OUT') {
        authRestoreRequest.current += 1;
        setSession(next);
        setAuthRestoreError('');
        setAuthReady(true);
      }
    });
    void restoreSession();
    return () => { authRestoreRequest.current += 1; sub.subscription.unsubscribe(); };
  }, [restoreSession]);
  useEffect(() => {
    const userId = session?.user.id;
    if (!userId || !supabase) {
      setSessionPolicy(null);
      return;
    }

    let current = true;
    setSessionPolicy({ userId, state: 'checking' });
    void enforceSingleSessionForNonAdmin(fetchAdminStatus, async () => {
      const { error } = await supabase!.auth.signOut({ scope: 'others' });
      if (error) throw error;
    }).then(() => {
      if (current) setSessionPolicy({ userId, state: 'ready' });
    }).catch((error: unknown) => {
      if (current) {
        setSessionPolicy({
          userId,
          state: 'error',
          message: playerErrorMessage(error, 'Could not verify your account session. Please try again.'),
        });
      }
    });

    return () => { current = false; };
  }, [session?.user.id, sessionPolicyRetry]);
  const reload = useCallback(async () => {
    const generation = ++loadGeneration.current;
    if (!session?.user.id) { setData({ ...blankData, loading: false }); return; }
    const previousObservedLevel = observedLevel.current?.userId === session.user.id ? observedLevel.current.level : null;
    setData((old) => old.profile?.id === session.user.id
      ? { ...old, loading: false, error: '' }
      : { ...blankData, loading: true, error: '' });
    try {
      let profile = await getProfile(session.user.id);
      if (!profile) {
        const { error } = await requireDb().rpc('initialize_profile');
        if (error) throw error;
        profile = await getProfile(session.user.id);
      }
      // Reward delivery is idempotent. Run the independent deliveries together,
      // and overlap deck/history reads with them. Read the collection only after
      // delivery so newly granted cards are included in the first render.
      const currentLevel = levelFor(profile?.total_xp || 0);
      const hasNewLevel = previousObservedLevel !== null && currentLevel > previousObservedLevel;
      const rewardDelivery = Promise.all([
        collectCompletionBonus(),
        collectMinigameTreasureBonus(),
        collectLevelRewardsOnLoad(),
      ]);
      const independentData = Promise.all([loadDecks(session.user.id), loadMatches(session.user.id)]);
      const collectionData = rewardDelivery.then(() => Promise.all([
        loadCardsWithOwnedVariants(session.user.id),
        loadOwnedCardCount(session.user.id),
      ]));
      const levelRewardVisuals = rewardDelivery.then(async () => {
        if (!hasNewLevel) return { rewards: [] as LevelRewardReceipt[], unavailable: false };
        try {
          return { rewards: await awardedLevelRewardsForRange(previousObservedLevel!, currentLevel), unavailable: false };
        } catch {
          return { rewards: [] as LevelRewardReceipt[], unavailable: true };
        }
      });
      const [[{ cards, ownedVariantIds }, ownedCardCount], [decks, matches], levelRewardResult] = await Promise.all([collectionData, independentData, levelRewardVisuals]);
      if (generation !== loadGeneration.current) return;
      pendingLevelUpRewards.current = hasNewLevel
        ? { userId: session.user.id, from: previousObservedLevel!, to: currentLevel, rewards: levelRewardResult.rewards, visualsUnavailable: levelRewardResult.unavailable }
        : null;
      setData({ profile, cards, ownedVariantIds, ownedCardCount, decks, matches, loading: false, error: '' });
    } catch (error) {
      if (generation !== loadGeneration.current) return;
      setData((old) => ({ ...old, loading: false, error: messageOf(error) }));
    }
  }, [session?.user.id]);
  useEffect(() => { void reload(); }, [reload, refreshKey]);
  useEffect(() => {
    const userId = session?.user.id;
    if (!userId) {
      careWarmupUser.current = '';
      return;
    }
    if (data.loading || (location !== '/' && location !== '/minigames')
      || careWarmupUser.current === userId) return;
    careWarmupUser.current = userId;
    window.setTimeout(() => {
      void import('@/pages/care').catch(() => undefined);
      void prefetchCareState(userId).catch(() => undefined);
    }, 0);
  }, [session?.user.id, data.loading, location]);
  useEffect(() => {
    const userId = session?.user.id;
    if (!userId) {
      finishCopiesSnapshot.current = null;
      deferredFinishAwards.current = [];
      activeCrateFinishCards.current.clear();
      recentlyRevealedCrateFinishCards.current.clear();
      dismissedCrateFinishCards.current.clear();
      preloadedCrateFinishCopies.current.clear();
      revealedCrateFinishOccurrences.current.clear();
      setCrateRevealPending(false);
      setFinishRewardNotice(null);
      return;
    }
    if (finishCopiesSnapshot.current && finishCopiesSnapshot.current.userId !== userId) {
      finishCopiesSnapshot.current = null;
      deferredFinishAwards.current = [];
      preloadedCrateFinishCopies.current.clear();
      revealedCrateFinishOccurrences.current.clear();
      setCrateRevealPending(false);
      setFinishRewardNotice(null);
    }
    if (data.loading || data.profile?.id !== userId) return;

    const copies = new Map<string, number>();
    for (const card of data.cards) {
      const finish: CardFinishReward['finish'] | null = card.is_golden ? 'golden' : card.is_monochrome ? 'monochrome' : null;
      if (!finish) continue;
      copies.set(`${card.id}:${finish}`, Math.max(0, card.copies || 0));
    }
    const previous = finishCopiesSnapshot.current;
    finishCopiesSnapshot.current = { userId, copies };
    if (!previous || previous.userId !== userId) {
      preloadedCrateFinishCopies.current.clear();
      return;
    }

    const awards: CardFinishReward[] = [];
    for (const card of data.cards) {
      const finish = card.is_golden ? 'golden' : card.is_monochrome ? 'monochrome' : null;
      if (!finish) continue;
      const key = `${card.id}:${finish}`;
      const gainedCopies = (copies.get(key) ?? 0) - (previous.copies.get(key) ?? 0);
      if (gainedCopies <= 0) continue;
      const preloadedCopies = preloadedCrateFinishCopies.current.get(card.id) ?? 0;
      const suppressedCopies = Math.min(gainedCopies, preloadedCopies);
      const remainingPreloadedCopies = preloadedCopies - suppressedCopies;
      if (remainingPreloadedCopies > 0) preloadedCrateFinishCopies.current.set(card.id, remainingPreloadedCopies);
      else if (suppressedCopies > 0) preloadedCrateFinishCopies.current.delete(card.id);
      const eligibleCopies = gainedCopies - suppressedCopies;
      if (eligibleCopies <= 0) continue;
      const now = Date.now();
      const revealedUntil = recentlyRevealedCrateFinishCards.current.get(card.id) ?? 0;
      if (revealedUntil > now) {
        recentlyRevealedCrateFinishCards.current.delete(card.id);
        continue;
      }
      const dismissedUntil = dismissedCrateFinishCards.current.get(card.id) ?? 0;
      if (dismissedUntil > now) {
        dismissedCrateFinishCards.current.delete(card.id);
        continue;
      }
      const activeCrateReceipt = [...activeCrateFinishCards.current.values()].some((ids) => ids.has(card.id));
      const award: CardFinishReward = {
        cardId: card.id,
        finish,
        name: card.pet_nickname || card.name,
        copies: eligibleCopies,
        card,
      };
      if (crateRevealPending || activeCrateReceipt) {
        const existing = deferredFinishAwards.current.find((item) => item.cardId === card.id);
        if (existing) existing.copies += eligibleCopies;
        else deferredFinishAwards.current = [...deferredFinishAwards.current, award].slice(-8);
      } else {
        awards.push(award);
      }
    }
    if (awards.length) {
      appendFinishNotice(awards);
    }
  }, [session?.user.id, data.profile?.id, data.cards, data.loading, crateRevealPending, crateFinishRevealRevision, appendFinishNotice]);
  useEffect(() => {
    const onDialogStart = (event: Event) => {
      const detail = (event as CustomEvent<CrateFinishDialogStart>).detail;
      if (!detail?.batchId) return;
      const activeCardIds = new Set(detail.cardIds ?? []);
      activeCrateFinishCards.current.set(detail.batchId, activeCardIds);
      for (const cardId of activeCardIds) {
        recentlyRevealedCrateFinishCards.current.delete(cardId);
        dismissedCrateFinishCards.current.delete(cardId);
      }
      const visibleNotice = finishRewardNoticeRef.current;
      if (visibleNotice) {
        const deferred = visibleNotice.awards.filter((award) => activeCardIds.has(award.cardId));
        for (const award of deferred) {
          const existing = deferredFinishAwards.current.find((item) => item.cardId === award.cardId);
          if (existing) existing.copies += award.copies;
          else deferredFinishAwards.current.push({ ...award });
        }
        if (deferred.length) {
          const remaining = visibleNotice.awards.filter((award) => !activeCardIds.has(award.cardId));
          const nextNotice = remaining.length ? { ...visibleNotice, awards: remaining } : null;
          finishRewardNoticeRef.current = nextNotice;
          setFinishRewardNotice(nextNotice);
        }
      }
      setCrateFinishRevealRevision((revision) => revision + 1);
    };
    const onCardRevealed = (event: Event) => {
      const detail = (event as CustomEvent<{ batchId: string; card: CrateFinishCardReveal }>).detail;
      if (!detail?.card?.cardId) return;
      const cardId = detail.card.cardId;
      if (detail.card.revealKey && revealedCrateFinishOccurrences.current.has(detail.card.revealKey)) return;
      if (detail.card.revealKey) revealedCrateFinishOccurrences.current.add(detail.card.revealKey);
      const queuedIndex = deferredFinishAwards.current.findIndex((award) => award.cardId === cardId);
      const queued = queuedIndex >= 0 ? deferredFinishAwards.current[queuedIndex] : undefined;
      if (queued) {
        if (queued.copies > 1) queued.copies -= 1;
        else deferredFinishAwards.current.splice(queuedIndex, 1);
      }
      recentlyRevealedCrateFinishCards.current.set(cardId, Date.now() + 30_000);
      dismissedCrateFinishCards.current.delete(cardId);
      appendFinishNotice([{
        cardId,
        finish: queued?.finish ?? detail.card.finish,
        name: queued?.name ?? detail.card.name,
        copies: 1,
      }]);
      setCrateFinishRevealRevision((revision) => revision + 1);
    };
    const onDialogEnd = (event: Event) => {
      const detail = (event as CustomEvent<CrateFinishDialogEnd>).detail;
      if (!detail?.batchId) return;
      activeCrateFinishCards.current.delete(detail.batchId);
      const unrevealedIds = new Set(detail.unrevealedCardIds ?? []);
      const expiresAt = Date.now() + 30_000;
      for (const cardId of unrevealedIds) dismissedCrateFinishCards.current.set(cardId, expiresAt);
      deferredFinishAwards.current = deferredFinishAwards.current.filter((award) => !unrevealedIds.has(award.cardId));
      setCrateFinishRevealRevision((revision) => revision + 1);
    };
    window.addEventListener(CRATE_FINISH_DIALOG_START, onDialogStart);
    window.addEventListener(CRATE_FINISH_CARD_REVEALED, onCardRevealed);
    window.addEventListener(CRATE_FINISH_DIALOG_END, onDialogEnd);
    return () => {
      window.removeEventListener(CRATE_FINISH_DIALOG_START, onDialogStart);
      window.removeEventListener(CRATE_FINISH_CARD_REVEALED, onCardRevealed);
      window.removeEventListener(CRATE_FINISH_DIALOG_END, onDialogEnd);
    };
  }, [appendFinishNotice]);
  useEffect(() => {
    if (crateRevealPending || !deferredFinishAwards.current.length) return;
    const activeCardIds = new Set([...activeCrateFinishCards.current.values()].flatMap((ids) => [...ids]));
    const now = Date.now();
    const ready: CardFinishReward[] = [];
    const waiting: CardFinishReward[] = [];
    for (const award of deferredFinishAwards.current) {
      const dismissedUntil = dismissedCrateFinishCards.current.get(award.cardId) ?? 0;
      const revealedUntil = recentlyRevealedCrateFinishCards.current.get(award.cardId) ?? 0;
      if (dismissedUntil > now || revealedUntil > now) continue;
      if (activeCardIds.has(award.cardId)) waiting.push(award);
      else ready.push(award);
    }
    deferredFinishAwards.current = waiting;
    appendFinishNotice(ready);
  }, [crateRevealPending, crateFinishRevealRevision, appendFinishNotice]);
  useEffect(() => {
    const noticeId = finishRewardNotice?.id;
    if (!noticeId) return;
    const timer = window.setTimeout(() => {
      setFinishRewardNotice((current) => current?.id === noticeId ? null : current);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [finishRewardNotice?.id]);
  useEffect(() => {
    const userId = session?.user.id;
    if (!userId) {
      observedLevel.current = null;
      pendingLevelUpRewards.current = null;
      setLevelUpNotice(null);
      return;
    }
    const profile = data.profile;
    if (data.loading || !profile || profile.id !== userId) return;
    const currentLevel = levelFor(profile.total_xp || 0);
    const previous = observedLevel.current;
    if (!previous || previous.userId !== userId) {
      observedLevel.current = { userId, level: currentLevel };
      setLevelUpNotice(null);
      return;
    }
    if (currentLevel > previous.level) {
      observedLevel.current = { userId, level: currentLevel };
      const pending = pendingLevelUpRewards.current;
      const matched = pending?.userId === userId && pending.from === previous.level && pending.to === currentLevel;
      const rewards = matched ? pending!.rewards : [];
      const visualsUnavailable = matched ? pending!.visualsUnavailable : false;
      pendingLevelUpRewards.current = null;
      setLevelUpNotice({ from: previous.level, to: currentLevel, username: profile.username || 'Explorer', rewards, visualsUnavailable });
    } else if (currentLevel !== previous.level) {
      observedLevel.current = { userId, level: currentLevel };
    }
  }, [session?.user.id, data.loading, data.profile?.id, data.profile?.total_xp, data.profile?.username]);
  const refresh = useCallback(() => setRefreshKey((n) => n + 1), []);
  useEffect(() => {
    const userId = session?.user.id;
    if (!userId) return;
    let active = true;
    const sync = () => {
      if (!navigator.onLine) return;
      void syncOfflineArena(userId).then((settled) => {
        if (!active || !settled.length) return;
        refresh();
        notify('Your offline Arena result has been added. Rewards and standings are up to date.', 'success');
      }).catch((error) => console.warn('Offline Arena rewards will update when you reconnect.', error));
    };
    sync();
    window.addEventListener('online', sync);
    return () => { active = false; window.removeEventListener('online', sync); };
  }, [session?.user.id, location, refresh, setLocation, notify]);
  useEffect(() => {
    window.addEventListener('beast:completion-card', refresh);
    return () => window.removeEventListener('beast:completion-card', refresh);
  }, [refresh]);
  useEffect(() => {
    if (!session?.user.id || !supabase) return;
    const userId = session.user.id;
    let stopped = false;
    let inFlight = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const syncCards = async () => {
      if (stopped || document.hidden) return;
      if (inFlight) { schedule(); return; }
      inFlight = true;
      const generation = loadGeneration.current;
      try {
        const [{ cards, ownedVariantIds }, ownedCardCount] = await Promise.all([
          loadCardsWithOwnedVariants(userId),
          loadOwnedCardCount(userId),
        ]);
        if (!stopped && generation === loadGeneration.current) {
          setData(old => old.profile?.id !== userId
            || (JSON.stringify(old.cards) === JSON.stringify(cards)
              && JSON.stringify(old.ownedVariantIds) === JSON.stringify(ownedVariantIds)
              && old.ownedCardCount === ownedCardCount)
            ? old : { ...old, cards, ownedVariantIds, ownedCardCount });
        }
      } catch (error) {
        console.warn('Could not refresh shared card artwork; retrying on reconnect or the next refresh.', error);
      } finally { inFlight = false; }
    };
    const schedule = () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => { void syncCards(); }, 500);
    };
    // Admin catalog changes update each owned copy. RLS plus the owner filter
    // restricts this subscription to the signed-in player's collection.
    const channel = supabase.channel(`collection-art:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cards', filter: `owner_id=eq.${userId}` }, schedule)
      .subscribe(status => { if (status === 'SUBSCRIBED') schedule(); });
    const onVisible = () => { if (!document.hidden) schedule(); };
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    // Refresh without a loading-screen flash if Realtime is temporarily unavailable.
    const interval = setInterval(onVisible, 5 * 60_000);
    return () => {
      stopped = true;
      clearTimeout(debounce);
      clearInterval(interval);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      void supabase?.removeChannel(channel);
    };
  }, [session?.user.id]);
  useEffect(() => {
    const userId = session?.user.id;
    if (!userId || !supabase) return;
    let stopped = false;
    let inFlight = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const syncProfile = async () => {
      if (stopped || document.hidden || inFlight) return;
      inFlight = true;
      try {
        const profile = await getProfile(userId);
        if (!stopped && profile) {
          setData((old) => old.profile?.id !== userId || JSON.stringify(old.profile) === JSON.stringify(profile)
            ? old : { ...old, profile });
        }
      } catch (error) {
        console.warn('Could not refresh profile appearance; it will retry when you return.', error);
      } finally {
        inFlight = false;
      }
    };
    const schedule = () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => { void syncProfile(); }, 250);
    };
    const channel = supabase.channel(`profile-state:${userId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` }, schedule)
      .subscribe(status => { if (status === 'SUBSCRIBED') schedule(); });
    const onVisible = () => { if (!document.hidden) schedule(); };
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(debounce);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      void supabase?.removeChannel(channel);
    };
  }, [session?.user.id]);
  const signOut = async () => {
    if (!supabase) return;
    if (session?.user.is_anonymous && !window.confirm('This guest profile can only be recovered on this device until you add an email in Settings. Sign out anyway?')) return;
    try { await removeCurrentDeviceInboxAlerts(); }
    catch { notify('Signed out, but phone alerts may remain enabled on this device.', 'error'); }
    const { error } = await supabase.auth.signOut();
    if (error) notify(messageOf(error), 'error');
    else {
      try { await clearFusionDraft(session?.user.id ?? ''); }
      catch (draftError) { notify(`Signed out, but could not clear the saved Fusion Lab draft: ${messageOf(draftError)}`, 'error'); }
      setData(blankData); setLocation('/login');
    }
  };
  const content = passwordRecovery ? <PasswordUpdateScreen notify={notify} done={() => { setPasswordRecovery(false); setLocation('/'); }} /> : !authReady ? <LoadingPage label="Restoring your field journal…" /> : authRestoreError && !session
    ? <AuthRestoreError message={authRestoreError} retry={() => void restoreSession()} />
    : !session
    ? <AuthScreen notify={notify} />
    : !sessionPolicy || sessionPolicy.userId !== session.user.id || sessionPolicy.state === 'checking'
    ? <LoadingPage label="Checking your account session…" />
    : sessionPolicy.state === 'error'
    ? <SessionPolicyError message={sessionPolicy.message || 'Could not verify your account session. Please try again.'} retry={() => setSessionPolicyRetry((value) => value + 1)} />
    : <HubAppearanceProvider key={session.user.id}><EconomyProvider key={session.user.id} userId={session.user.id} isGuest={session.user.is_anonymous === true} profileVersion={data.profile} onCollectionChanged={refresh} onCrateRevealPendingChange={setCrateRevealPending} onCratePreloadFinishCards={rememberPreloadedCrateFinishCards}><InboxProvider key={session.user.id} userId={session.user.id}><RoutedErrorBoundary resetKey={location}>
      <Shell profile={data.profile} location={location} signOut={signOut} isGuest={session.user.is_anonymous === true} loading={data.loading}>
        <Suspense fallback={<LoadingPage label="Opening your field journal…" />}><Switch>
          <Route path="/login"><SignedInRedirect /></Route>
          <Route path="/"><HomePage data={data} notify={notify} refresh={refresh} accessToken={session.access_token} currentUserId={session.user.id} /></Route>
          <Route path="/card-showcase"><CardShowcasePageView accessToken={session.access_token} currentUserId={session.user.id} cards={data.cards} cardsLoading={data.loading} notify={notify} refresh={refresh} /></Route>
          <Route path="/profile"><ProfilePage data={data} refresh={refresh} notify={notify} signOut={signOut} /></Route>
          <Route path="/friends/profile/:friendId">{params => <FriendProfilePageView friendId={params.friendId} />}</Route>
          <Route path="/players/:friendId">{params => <FriendProfilePageView friendId={params.friendId} publicProfile />}</Route>
          <Route path="/care-pets/:profileId">{params => <CarePetProfilePage profileId={params.profileId} />}</Route>
          <Route path="/friends"><FriendsPageView userId={session.user.id} notify={notify} /></Route>
          <Route path="/avatar-styles"><AvatarStylesPage profile={data.profile} refresh={refresh} notify={notify} /></Route>
          <Route path="/collection"><CollectionPage data={data} refresh={refresh} notify={notify} /></Route>
          <Route path="/fusion"><FusionPage userId={session.user.id} data={data} refresh={refresh} notify={notify} /></Route>
          <Route path="/decks"><DecksPage data={data} refresh={refresh} notify={notify} /></Route>
          <Route path="/play"><BattleHubPage /></Route>
          <Route path="/simple-mode"><PlayPage data={data} refresh={refresh} notify={notify} /></Route>
          <Route path="/arena-tutorial"><ArenaTutorial cards={data.cards} /></Route>
          <Route path="/ranked"><RankedPage refresh={refresh} notify={notify} /></Route>
          <Route path="/online"><OnlineMenu profile={data.profile} decks={data.decks} cards={data.cards} refresh={refresh} notify={notify} /></Route>
          <Route path="/online/join"><OnlineJoin profile={data.profile} decks={data.decks} cards={data.cards} refresh={refresh} notify={notify} /></Route>
          <Route path="/online/room/:id"><OnlineRoom profile={data.profile} decks={data.decks} cards={data.cards} refresh={refresh} notify={notify} /></Route>
          <Route path="/minigames/gladiator-pit"><GladiatorPitPage refresh={refresh} notify={notify} /></Route>
          <Route path="/minigames/trophy-wars"><TrophyWarsPage refresh={refresh} notify={notify} playerName={data.profile?.username ?? 'Explorer'} /></Route>
          <Route path="/minigames"><MinigamesHome refresh={refresh} notify={notify} /></Route>
          <Route path="/minigames/youknow-leaderboard"><YouKnowLeaderboardPage /></Route>
          <Route path="/minigames/leaderboard/:game">{params => <MinigameLeaderboardPage game={params.game} />}</Route>
          <Route path="/minigames/beastdoku"><BeastdokuPage refresh={refresh} notify={notify} /></Route>
          <Route path="/minigames/beast-peggle"><BeastPegglePage onReward={refresh} /></Route>
          <Route path="/minigames/animal-quiz"><AnimalArtQuizPage refresh={refresh} notify={notify} /></Route>
          <Route path="/minigames/bible-trivia"><BibleTriviaPage userId={session.user.id} refresh={refresh} notify={notify} /></Route>
          <Route path="/minigames/word-rush"><WordRushPage key={session.user.id} userId={session.user.id} refresh={refresh} notify={notify} /></Route>
          <Route path="/minigames/chess"><ChessPage refresh={refresh} notify={notify} /></Route>
          <Route path="/minigames/checkers"><CheckersPage refresh={refresh} notify={notify} /></Route>
          <Route path="/minigames/care/leaderboard"><CarePetLeaderboardPage /></Route>
          <Route path="/minigames/care"><CarePage userId={session.user.id} cards={data.cards} refresh={refresh} notify={notify} /></Route>
          <Route path="/minigames/join"><MinigamesJoin refresh={refresh} notify={notify} /></Route>
          <Route path="/minigames/room/:id"><MinigamesRoom refresh={refresh} notify={notify} /></Route>
          <Route path="/raid"><RaidNavigation /><RaidPage refresh={refresh} notify={notify} /></Route>
          <Route path="/raids"><RaidNavigation /><RaidRoomsPage refresh={refresh} notify={notify} /></Route>
          <Route path="/solo-raids"><RaidNavigation /><SoloRaidDensPage refresh={refresh} notify={notify} /></Route>
          <Route path="/inbox"><InboxPageView refresh={refresh} notify={notify} cards={data.cards} userId={session.user.id} /></Route>
          <Route path="/announcements"><AnnouncementsPageView /></Route>
          <Route path="/feedback"><FeedbackSupportPage /></Route>
          <Route path="/levels"><LevelsPage refresh={refresh} notify={notify} /></Route>
          <Route path="/odds"><OddsPage /></Route>
          <Route path="/shop"><ShopPage notify={notify} onCollectionChanged={refresh} isGuest={session.user.is_anonymous === true} userId={session.user.id} /></Route>
          <Route path="/wiki"><WikiPage /></Route>
          <Route path="/trading-market">{session.user.is_anonymous
            ? <GuestMarketBlocked />
            : <TradingMarketPage />}</Route>
          <Route path="/store"><PaidStorePage isGuest={session.user.is_anonymous === true} /></Route>
          <Route path="/bestiary"><BestiaryPage cards={data.cards} /></Route>
          <Route path="/bible"><BibleQuestVisitMarker userId={session.user.id} /><BiblePage refresh={refresh} userId={session.user.id} /></Route>
          <Route path="/battle"><BattlePage data={data} refresh={refresh} notify={notify} /></Route>
          <Route path="/complex-decks"><ComplexDecksPage cards={data.cards} userId={session.user.id} loading={data.loading} refresh={refresh} notify={notify} /></Route>
          <Route path="/complex-mode"><ComplexMatchPage userId={session.user.id} notify={notify} refresh={refresh} /></Route>
          <Route path="/complex-roguelite"><ComplexRoguelitePage userId={session.user.id} refresh={refresh} /></Route>
          <Route path="/results"><ResultsPage data={data} refresh={refresh} notify={notify} /></Route>
          <Route path="/history"><HistoryPage data={data} /></Route>
          <Route path="/admin"><DiscoveredAdminPage userId={data.profile?.id} notify={notify} onChanged={refresh} /></Route>
          <Route path="/settings"><SettingsPage data={data} notify={notify} refresh={refresh} isGuest={session.user.is_anonymous === true} signOut={signOut} /></Route>
          <Route><NotFoundPage /></Route>
        </Switch></Suspense>
      </Shell>
    </RoutedErrorBoundary></InboxProvider></EconomyProvider></HubAppearanceProvider>;
  return <QueryClientProvider client={queryClient}><TooltipProvider><WouterRouter><div className="app-shell">{content}{(!session || passwordRecovery) && <PageRefreshButton floating />}</div>{toast && <div className={`toast ${toast.tone || ''}`} role="status">{toast.text}</div>}<CardFinishRewardNotice awards={finishRewardNotice?.awards ?? []} onClose={() => setFinishRewardNotice(null)} /><AccountLevelUpPopup notice={isGameFullscreen ? null : levelUpNotice} onClose={() => setLevelUpNotice(null)} /></WouterRouter><Toaster /></TooltipProvider></QueryClientProvider>;
}

function RoutedErrorBoundary({ children, resetKey }: { children: React.ReactNode; resetKey: string }) {
  return <ErrorBoundary resetKey={resetKey}>{children}</ErrorBoundary>;
}
function SignedInRedirect() { const [, setLocation] = useLocation(); useEffect(() => { setLocation('/'); }, [setLocation]); return <LoadingPage label="Returning to your field station…" />; }
function PasswordUpdateScreen({ notify, done }: { notify: (text: string, tone?: 'error' | 'success') => void; done: () => void }) {
  const [password, setPassword] = useState(''); const [confirm, setConfirm] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (password.length < 6 || password !== confirm) { notify(password !== confirm ? 'Passwords do not match.' : 'Use at least 6 characters.', 'error'); return; }
    setBusy(true);
    try {
      const { error } = await requireDb().auth.updateUser({ password });
      if (error) throw error;
      notify('Password updated. Your account is ready.', 'success'); done();
    } catch (error) { notify(messageOf(error), 'error'); }
    finally { setBusy(false); }
  };
  return <div className="auth-screen"><section className="auth-art"><Brand full /><div><div className="eyebrow" style={{ color: '#d9f078' }}>Account recovery</div><h1>Choose a new <span style={{ color: '#d9f078' }}>password.</span></h1><p>Use a new password to secure your explorer account.</p></div></section><section className="auth-form-side"><form className="auth-form" onSubmit={submit}><div className="eyebrow">Set a new password</div><h2>Back to the field</h2><Field label="New password"><input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={6} required /></Field><Field label="Confirm password"><input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} minLength={6} required /></Field><button className="btn" type="submit" disabled={busy} style={{ width: '100%', marginTop: 12 }}>{busy ? 'Updating…' : 'Update password'}<Check size={15} /></button></form></section></div>;
}
const BRAND_LOGO_SRCS = [
  `${import.meta.env.BASE_URL}beast-fusion-logo-large.png`,
  `${import.meta.env.BASE_URL}beast-fusion-logo-variant-1.webp`,
  `${import.meta.env.BASE_URL}beast-fusion-logo-variant-2.webp`,
  `${import.meta.env.BASE_URL}beast-fusion-logo-variant-3.webp`,
  `${import.meta.env.BASE_URL}beast-fusion-logo-variant-4.webp`,
];
const BRAND_LOGO_SRC = BRAND_LOGO_SRCS[Math.floor(Math.random() * BRAND_LOGO_SRCS.length)]!;
function Brand({ full = false }: { full?: boolean }) {
  return full
    ? <img className="brand-full-logo" src={BRAND_LOGO_SRC} alt="Beast Fusion" />
    : <img className="brand-full-logo brand-nav-logo" src={BRAND_LOGO_SRC} alt="Beast Fusion" />;
}
const navItems = [
  { href: '/', label: 'Field station', icon: Activity },
  { href: '/collection', label: 'Collection', icon: BookOpen },
  { href: '/fusion', label: 'Fusion lab', icon: Sparkles },
  { href: '/shop', label: 'Shop', icon: Gift },
  { href: '/play', label: 'Battle', icon: Swords },
  { href: '/minigames/care', label: 'Care Den', icon: PawPrint },
  { href: '/minigames', label: 'Minigames', icon: Dices },
  { href: '/raid', label: 'Raids', icon: Crown },
  { href: '/bestiary', label: 'Bestiary', icon: PawPrint },
  { href: '/bible', label: 'Bible Hub', icon: BookOpen },
  { href: '/profile', label: 'Progress', icon: Trophy },
  { href: '/history', label: 'Match log', icon: Clock3 },
  { href: '/settings', label: 'Settings', icon: Settings },
  { href: '/wiki', label: 'Wiki', icon: BookOpen },
];
const mobilePrimaryHrefs = ['/', '/collection', '/play', '/bible', '/minigames', '/shop', '/fusion'];
const mobileNavToneByHref: Record<string, string> = {
  '/': 'home',
  '/minigames': 'minigames',
  '/raid': 'raid',
  '/collection': 'collection',
  '/play': 'battle',
  '/minigames/care': 'care',
  '/shop': 'shop',
  '/fusion': 'fusion',
  '/bestiary': 'bestiary',
  '/bible': 'bible',
  '/profile': 'progress',
  '/history': 'history',
  '/settings': 'settings',
};
function getMobileNavItems(items: typeof navItems) {
  const orderedHrefs = [...mobilePrimaryHrefs, '/raid', '/bestiary', '/minigames/care'];
  const ordered = orderedHrefs.flatMap((href) => {
    const item = items.find((entry) => entry.href === href);
    return item ? [item] : [];
  });
  return [...ordered, ...items.filter(({ href }) => !orderedHrefs.includes(href))];
}
function navActive(href: string, location: string) {
  if (href === '/shop') return location === '/shop' || location === '/store' || location === '/trading-market';
  if (href === '/play') return ['/play', '/simple-mode', '/decks', '/battle', '/results', '/ranked', '/arena-tutorial', '/complex-mode', '/complex-decks'].includes(location) || location.startsWith('/online');
  if (href === '/minigames/care') return location === href || location.startsWith(`${href}/`) || location.startsWith('/care-pets/');
  if (href === '/minigames') return location === href || (location.startsWith('/minigames/') && !location.startsWith('/minigames/care'));
  return location === href || (href !== '/' && location.startsWith(`${href}/`));
}
function Shell({ children, profile, location, signOut, isGuest, loading }: { children: React.ReactNode; profile: Profile | null; location: string; signOut: () => void; isGuest: boolean; loading: boolean }) {
  const [routeLoading, setRouteLoading] = useState(false);
  const previousLocation = useRef(location);
  const [currencyBalances, setCurrencyBalances] = useState<{ medals: number | null; gems: number | null }>({ medals: null, gems: null });
  const currencyRoute = location.split(/[?#]/, 1)[0];
  useEffect(() => {
    let active = true;
    let inFlight = false;
    const refreshBalances = async () => {
      if (!active || inFlight || document.visibilityState === 'hidden') return;
      inFlight = true;
      try {
        const balances = await loadTrophyCurrencyBalances();
        if (active) setCurrencyBalances({ medals: balances.medals_balance, gems: balances.gems_balance });
      } catch (error) {
        console.warn('Could not refresh medal and gem balances:', error);
      } finally {
        inFlight = false;
      }
    };
    void refreshBalances();
    const interval = window.setInterval(() => void refreshBalances(), 30_000);
    window.addEventListener('focus', refreshBalances);
    document.addEventListener('visibilitychange', refreshBalances);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshBalances);
      document.removeEventListener('visibilitychange', refreshBalances);
    };
  }, [profile?.id, currencyRoute]);
  useEffect(() => {
    if (previousLocation.current === location) return;
    previousLocation.current = location;
    const showTimer = window.setTimeout(() => setRouteLoading(true), 120);
    const hideTimer = window.setTimeout(() => setRouteLoading(false), 820);
    return () => { window.clearTimeout(showTimer); window.clearTimeout(hideTimer); };
  }, [location]);
  useEffect(() => {
    let backgrounded = document.visibilityState === 'hidden';
    let recoveryFrame = 0;
    const markBackgrounded = () => { backgrounded = true; };
    const recoverOnResume = () => {
      if (document.visibilityState === 'hidden' || !backgrounded) return;
      backgrounded = false;
      setRouteLoading(false);
      if (recoveryFrame) window.cancelAnimationFrame(recoveryFrame);
      recoveryFrame = window.requestAnimationFrame(() => {
        recoveryFrame = 0;
        recoverStalePageScrollLock();
        // Refresh focus- and viewport-dependent screens after mobile browsers
        // suspend and restore an installed shortcut.
        window.dispatchEvent(new Event('focus'));
        window.dispatchEvent(new Event('resize'));
      });
    };
    window.addEventListener('blur', markBackgrounded);
    window.addEventListener('pagehide', markBackgrounded);
    window.addEventListener('focus', recoverOnResume);
    window.addEventListener('pageshow', recoverOnResume);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') markBackgrounded();
      else recoverOnResume();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (recoveryFrame) window.cancelAnimationFrame(recoveryFrame);
      window.removeEventListener('blur', markBackgrounded);
      window.removeEventListener('pagehide', markBackgrounded);
      window.removeEventListener('focus', recoverOnResume);
      window.removeEventListener('pageshow', recoverOnResume);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);
  const { admin } = useAdminStatus(profile?.id);
  const adminDiscovery = useAdminEntryDiscovery(profile?.id);
  const sideItems = admin && adminDiscovery.unlocked ? [...navItems, { href: '/admin', label: 'Catalog admin', icon: Shield }] : navItems;
  const mobileItems = getMobileNavItems(sideItems);
  const mobileNavRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const nav = mobileNavRef.current;
    if (!nav || nav.clientWidth === 0) return;
    const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active) return;
    const href = active.dataset.mobileNavHref || '';
    const left = mobilePrimaryHrefs.includes(href)
      ? 0
      : Math.max(0, active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2);
    nav.scrollTo({ left, behavior: 'smooth' });
  }, [location, sideItems.length]);
  const currentPath = location.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
  const isCareRoute = currentPath === '/minigames/care' || currentPath.startsWith('/minigames/care/') || currentPath.startsWith('/care-pets/');
  const dedicatedSeasonalPage = ['/minigames', '/shop', '/bible', '/fusion'].includes(currentPath) || isCareRoute;
  const hubBackgroundTarget: HubBackgroundTarget | null =
    isCareRoute ? 'hub_care_den'
      : currentPath === '/shop' ? 'hub_market'
        : currentPath === '/minigames' ? 'hub_minigames'
          : currentPath === '/bible' ? 'hub_bible'
            : currentPath === '/fusion' ? 'hub_fusion_lab' : null;
  const hubBackground = useHubBackground(hubBackgroundTarget);
  return <>
    <aside className="sidebar">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}><Link href="/" className="brand brand-sidebar-logo"><img className="brand-full-logo brand-nav-logo" src={BRAND_LOGO_SRC} alt="Beast Fusion" /></Link></div>
      <div className="side-kicker">Your field station</div>
      <nav className="nav-list" aria-label="Main navigation">{sideItems.map(({ href, label, icon: Icon }) => <Link key={href} href={href} className={`nav-link ${navActive(href, location) ? 'active' : ''}`} aria-current={navActive(href, location) ? 'page' : undefined} data-testid={`link-nav-${label.toLowerCase().replaceAll(' ','-')}`}><Icon />{label}</Link>)}</nav>
      <div className="sidebar-bottom">
        <InboxBell side />
        <CoinChip side medalsBalance={currencyBalances.medals} gemsBalance={currencyBalances.gems} />
        <div className="user-mini"><Link href="/profile" aria-label={`View ${profile?.username || 'Explorer'} profile`} data-testid="link-sidebar-profile-avatar" style={{ display: 'inline-flex', flexShrink: 0, borderRadius: '50%' }}><ProfileAvatar profile={profile} previewable={false} /></Link><div className="row-main"><div className="row-title"><RankedName name={profile?.username || 'New explorer'} effect={profile?.username_effect} temporaryEffect={profile?.temporary_username_effect} temporaryUntil={profile?.temporary_username_effect_until} /></div><Link href="/levels" className="row-sub lv-link" data-testid="link-sidebar-level">Level {levelFor(profile?.total_xp || 0)} field researcher</Link>{isGuest && <Link href="/settings#upgrade-account" className="row-sub lv-link" data-testid="link-save-guest-progress">Guest · save progress</Link>}</div></div>
        <button className="nav-link" onClick={signOut} data-testid="button-sign-out"><LogOut />Sign out</button>
      </div>
    </aside>
    <main className={`main ${location === '/battle' || location.startsWith('/online/room/') ? 'main-battle' : ''}`} data-site-seasonal-scope={dedicatedSeasonalPage ? undefined : 'true'} data-hub-background-target={hubBackgroundTarget ?? undefined}>
      <PageRefreshButton />
      <HubPageBackdrop entry={hubBackground} />
      <div className="mobile-top"><Link href="/"><Brand /></Link><div className="mobile-top-actions"><InboxBell /><div className="mobile-top-balance-profile"><CoinChip medalsBalance={currencyBalances.medals} gemsBalance={currencyBalances.gems} /><Link href="/profile" className="mobile-profile-link" aria-label={`View profile · Level ${levelFor(profile?.total_xp || 0)}`} data-testid="link-mobile-profile-avatar"><ProfileAvatar profile={profile} previewable={false} /><span className="mobile-profile-level" data-testid="text-mobile-profile-level">LV {levelFor(profile?.total_xp || 0)}</span></Link></div></div></div>
      <div className="site-audio-controls" style={{ padding: '8px 16px 0', display: 'flex', flexWrap: 'wrap', gap: 8 }}><GameSoundToggle /><SiteMusic /><RaidMusic /></div>
      {profile && <>
        <WelcomeGuide key={`welcome-${profile.id}`} userId={profile.id} />
        <ReleaseUpdatePopup key={`release-update-${profile.id}`} userId={profile.id} location={location} />
        <PublicLobbyRequestMonitor key={`public-lobby-requests-${profile.id}`} userId={profile.id} />
      </>}
      {children}
      <SiteUpdateFooter />
    </main>
    {(loading || routeLoading) && <BrandedLoading overlay label={loading ? 'Loading your field station…' : 'Loading page…'} />}
    <nav ref={mobileNavRef} className="mobile-nav" aria-label="Main navigation. Swipe horizontally for more hubs.">{mobileItems.map(({ href, label, icon: Icon }) => {
      const active = navActive(href, location);
      const primary = mobilePrimaryHrefs.includes(href);
      return <Link key={href} href={href} aria-label={label} aria-current={active ? 'page' : undefined} className={`mobile-nav-link${primary ? ' mobile-nav-primary' : ''}${active ? ' active' : ''}`} data-mobile-nav-href={href} data-mobile-nav-tone={mobileNavToneByHref[href]} data-testid={`link-mobile-${label.toLowerCase().replaceAll(' ', '-')}`}><MobileNavigationIcon href={href} fallback={Icon} /><span>{href === '/' ? 'Home' : href === '/fusion' ? 'Fusion' : href === '/bible' ? 'Bible' : label}</span></Link>;
    })}</nav>
  </>;
}
function PageRefreshButton({ floating = false }: { floating?: boolean }) {
  const [location] = useLocation();
  const search = useSearch();
  const route = location.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const isSimpleMatch = (route === '/battle' || route === '/simple-mode') && (params.has('match') || params.has('offline_session'));
  const isComplexRogueliteMatch = route === '/complex-mode'
    && params.has('match') && params.get('mode') === 'roguelite';
  if (isSimpleMatch || isComplexRogueliteMatch) return null;

  return <div className={floating ? 'page-refresh-floating' : 'page-refresh-row'}>
    <button type="button" className="page-refresh-button" onClick={() => window.location.reload()}
      aria-label="Refresh page" title="Refresh page" data-testid="button-refresh-page">
      <RefreshCw size={15} /> <span>Refresh page</span>
    </button>
  </div>;
}
function CoinChip({ side = false, medalsBalance, gemsBalance }: { side?: boolean; medalsBalance: number | null; gemsBalance: number | null }) {
  const eco = useEconomy();
  const coinBalance = eco.walletBalance ?? eco.state?.balance ?? null;
  const formatBalance = (balance: number | null) => balance == null ? '...' : balance.toLocaleString();
  const gemGradientId = `currency-gem-rainbow-${side ? 'side' : 'header'}`;
  return <div className={`currency-tracker-stack ${side ? 'side' : ''}`} aria-label="Currency balances">
    <Link href="/minigames/care" className="currency-tracker-line medals" aria-label={`Decathlon medals: ${formatBalance(medalsBalance)}. Open Care Den.`} title="Decathlon medals" data-testid="link-medal-balance">
      <span className="currency-label">MEDALS</span><Medal size={side ? 13 : 12} /><strong data-testid="text-medal-balance">{formatBalance(medalsBalance)}</strong>
    </Link>
    <Link href="/shop" className="currency-tracker-line coins" aria-label={`Coins: ${formatBalance(coinBalance)}. Open trading post.`} title="Coins" data-testid={side ? 'link-balance-side' : 'link-balance'}>
      <span className="currency-label">COINS</span><Coins size={side ? 14 : 13} /><strong data-testid={side ? 'text-balance-side' : 'text-balance-header'}>{coinBalance != null ? coinBalance.toLocaleString() : eco.error ? '--' : '...'}</strong>
    </Link>
    <Link href="/minigames/trophy-wars" className="currency-tracker-line gems" aria-label={`Trophy Wars gems: ${formatBalance(gemsBalance)}. Open Trophy Wars.`} title="Trophy Wars gems" data-testid="link-gem-balance">
      <span className="currency-label">GEMS</span>
      <Gem size={side ? 13 : 12} stroke={`url(#${gemGradientId})`} aria-hidden="true">
        <defs>
          <linearGradient id={gemGradientId} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ff708b" />
            <stop offset="22%" stopColor="#ffc65a" />
            <stop offset="44%" stopColor="#a8ee80" />
            <stop offset="66%" stopColor="#69d9f4" />
            <stop offset="84%" stopColor="#bd8bff" />
            <stop offset="100%" stopColor="#ff83c8" />
          </linearGradient>
        </defs>
      </Gem>
      <strong data-testid="text-gem-balance">{formatBalance(gemsBalance)}</strong>
    </Link>
  </div>;
}
function FallbackArt({ card }: { card: Pick<CardRecord, 'element' | 'secondary_element' | 'species' | 'art_seed' | 'category' | 'name'> }) {
  return card.category !== 'Fusion' && hasProceduralArt(card)
    ? <ProceduralArt species={card.species || card.name} seed={card.art_seed} element={card.element} secondary={card.secondary_element} />
    : <CreatureIllustration element={card.element} fusion={card.category === 'Fusion'} />;
}
function elementLabel(card: Pick<CardRecord, 'element' | 'secondary_element'>) { return cardElements(card).join('/'); }
function Heading({ eyebrow, title, description, action }: { eyebrow: string; title: React.ReactNode; description?: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{description && <p className="subhead">{description}</p>}</div>{action}</div>;
}
function LoadingPage({ label }: { label: string }) {
  return <BrandedLoading label={label} />;
}
function BrandedLoading({ label, overlay = false }: { label: string; overlay?: boolean }) {
  return <div className={`brand-loading ${overlay ? 'brand-loading-overlay' : 'brand-loading-page'}`} role="status" aria-live="polite">
    <img src={BRAND_LOGO_SRC} alt="Beast Fusion" className="brand-loading-logo" />
    <div className="brand-loading-track" role="progressbar" aria-label={label}><span /></div>
    <p>{label}</p>
  </div>;
}
function AuthRestoreError({ message, retry }: { message: string; retry: () => void }) {
  return <main className="main"><div className="page-wrap">
    <div className="notice error" role="alert">
      <h1>Couldn’t restore your field journal</h1>
      <p>{message}</p>
      <p>Your saved progress has not been removed. Please try connecting again.</p>
      <button className="btn secondary" onClick={retry}><RefreshCw size={15} /> Try again</button>
    </div>
  </div></main>;
}
function SessionPolicyError({ message, retry }: { message: string; retry: () => void }) {
  return <main className="main"><div className="page-wrap">
    <div className="notice error" role="alert">
      <h1>Couldn’t verify your account session</h1>
      <p>{message}</p>
      <p>Your saved progress is safe. Retry to confirm your account’s session access.</p>
      <button className="btn secondary" onClick={retry}><RefreshCw size={15} /> Try again</button>
    </div>
  </div></main>;
}
function DataStatus({ data, retry }: { data: ViewData; retry: () => void }) {
  if (data.loading) return <div className="grid"><div className="loading-shimmer" /><div className="loading-shimmer" /></div>;
  if (data.error) return <div className="notice error" role="alert"><strong>Field station connection issue</strong><br />{data.error}<div style={{ marginTop: 12 }}><button className="btn secondary" onClick={retry}><RefreshCw size={15} /> Try again</button></div></div>;
  return null;
}
function AuthScreen({ notify }: { notify: (text: string, tone?: 'error' | 'success') => void }) {
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>('login');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [username, setUsername] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false); const [sent, setSent] = useState(false);
  const [features, setFeatures] = useState<LoginFeature[]>([]);
  const [featuresLoading, setFeaturesLoading] = useState(true);
  const [featuresError, setFeaturesError] = useState('');
  const [featuresRefresh, setFeaturesRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    setFeaturesLoading(true);
    setFeaturesError('');
    void loadLoginFeatures().then(items => {
      if (current) setFeatures(items);
    }).catch(error => {
      if (current) setFeaturesError(messageOf(error));
    }).finally(() => {
      if (current) setFeaturesLoading(false);
    });
    return () => { current = false; };
  }, [featuresRefresh]);
  useEffect(() => setShowPassword(false), [mode]);
  const continueAsGuest = async () => {
    if (!supabase) { notify('Guest play is temporarily unavailable. Please try again later.', 'error'); return; }
    setPending(true);
    try {
      const { error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
      notify('Guest field log created. Your progress is saved to this browser; add an email in Settings to protect it.', 'success');
    } catch (error) {
      const text = messageOf(error);
      notify(/anonymous.*(disabled|not enabled)|anonymous provider/i.test(text)
        ? 'Guest sign-in is not available right now. Please use an account to continue.'
        : text, 'error');
    } finally { setPending(false); }
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) { notify('Account sign-in is temporarily unavailable. Please try again later.', 'error'); return; }
    setPending(true);
    try {
      if (mode === 'recover') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: authEmailRedirectUrl() });
        if (error) throw error;
        setSent(true);
      } else if (mode === 'register') {
        await moderatePlayerText('username', username.trim());
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: authEmailRedirectUrl(), data: { username: username.trim() } } });
        if (error) throw error;
        if (data.user && !data.session) notify('Check your email to confirm your account. Your starter creatures arrive after sign-in.', 'success');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (error) { notify(messageOf(error), 'error'); }
    finally { setPending(false); }
  };
  const title = mode === 'login' ? 'Welcome back' : mode === 'register' ? 'Start your field log' : 'Find your way back';
  const featureProps = {
    features,
    loading: featuresLoading,
    error: featuresError,
    retry: () => setFeaturesRefresh(value => value + 1),
  };
  return <div className="auth-screen auth-screen-catalog">
    <AuthCatalogBackground />
    <section className="auth-art"><Brand full /><div><div className="eyebrow" style={{ color: '#d9f078' }}>A living collection</div><h1>Find wild things.<br />Make <span style={{ color: '#d9f078' }}>new ones.</span></h1><p>Meet original creatures, combine their traits, and take a thoughtful hand of beasts into a six-turn tactical duel.</p><AuthFeatureShowcase className="auth-feature-showcase-desktop" {...featureProps} /></div><div className="eyebrow" style={{ color: '#9eb3a4' }}>Air · Water · Earth — the field is yours</div></section>
    <section className="auth-form-side"><form className="auth-form" onSubmit={submit}><Brand />
      <div className="eyebrow">{!supabaseConfigured ? 'Account access unavailable' : 'Explorer access'}</div><h2>{title}</h2>
      <p>{sent ? 'If the address belongs to an account, a recovery link is on its way.' : mode === 'register' ? 'Create your account to receive your first twelve original animal cards.' : mode === 'recover' ? 'We will email you a secure reset link.' : 'Sign in to continue your creature research.'}</p>
      {!supabaseConfigured && <div className="notice error">Sign-in is temporarily unavailable. Please try again later.</div>}
      {mode === 'register' && <Field label="Explorer name"><input className="input" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={2} maxLength={24} placeholder="e.g. Rowan Vale" data-testid="input-username" /></Field>}
      <Field label="Email address"><input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" data-testid="input-email" /></Field>
      {mode !== 'recover' && <div className="field">
        <label htmlFor="input-password">Password</label>
        <div className="auth-password-control">
          <input id="input-password" className="input" type={showPassword ? 'text' : 'password'} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} placeholder="At least 6 characters" data-testid="input-password" />
          <button type="button" className="auth-password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} aria-controls="input-password" title={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((visible) => !visible)} data-testid="button-toggle-password-visibility">
            {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        </div>
      </div>}
      <button className="btn" type="submit" disabled={pending} style={{ width: '100%', marginTop: 7 }} data-testid="button-auth-submit">{pending ? 'Working…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create explorer account' : 'Send recovery link'}<ArrowRight size={16} /></button>
      {mode === 'login' && <button type="button" className="btn secondary" onClick={() => void continueAsGuest()} disabled={pending} style={{ width: '100%', marginTop: 9 }} data-testid="button-continue-guest">{pending ? 'Starting guest profile…' : 'Play as guest'}<Users size={16} /></button>}
      {mode === 'login' && <p className="row-sub" style={{ textAlign: 'center', marginTop: 8 }}>Guest progress stays on this browser until you add an email in Settings.</p>}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 20, flexWrap: 'wrap', gap: 10 }}>
        <button type="button" className="auth-switch" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setSent(false); }}>{mode === 'register' ? 'Already have an account? Sign in' : 'New here? Create an account'}</button>
        {mode !== 'recover' && <button type="button" className="auth-switch" onClick={() => { setMode('recover'); setSent(false); }}>Forgot password?</button>}
        {mode === 'recover' && <button type="button" className="auth-switch" onClick={() => setMode('login')}>Back to sign in</button>}
      </div>
    </form><AuthFeatureShowcase className="auth-feature-showcase-mobile" {...featureProps} /></section>
  </div>;
}
function AuthFeatureShowcase({ className, features, loading, error, retry }: {
  className: string;
  features: LoginFeature[];
  loading: boolean;
  error: string;
  retry: () => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const imageDialogRef = useRef<HTMLDialogElement>(null);
  const [active, setActive] = useState(0);
  const [isVisible, setIsVisible] = useState(false);
  const [enlargedImage, setEnlargedImage] = useState<{ src: string; alt: string } | null>(null);
  useEffect(() => {
    const dialog = imageDialogRef.current;
    if (!dialog) return;
    if (enlargedImage && !dialog.open) dialog.showModal();
    else if (!enlargedImage && dialog.open) dialog.close();
  }, [enlargedImage]);
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const width = track.clientWidth;
        setIsVisible(width > 0);
        if (width > 0) setActive(Math.max(0, Math.min(features.length - 1, Math.round(track.scrollLeft / width))));
      });
    };
    track.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(track);
    update();
    return () => {
      cancelAnimationFrame(frame);
      track.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [features.length]);
  const goTo = (index: number) => {
    const track = trackRef.current;
    if (!track || !features.length) return;
    const target = Math.max(0, Math.min(features.length - 1, index));
    track.scrollTo({
      left: track.clientWidth * target,
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };
  return <section className={`auth-feature-showcase ${className}`} aria-label="Beast Fusion features">
    <div className="auth-feature-showcase-heading"><span>Explore Beast Fusion</span><span>Swipe to explore</span></div>
    {loading ? <div className="auth-feature-loading loading-shimmer" role="status">Loading features…</div>
      : error ? <div className="auth-feature-load-error" role="alert"><span>Feature slides could not be loaded.</span><button type="button" className="btn secondary" onClick={retry}>Try again</button></div>
        : features.length === 0 ? <div className="auth-feature-load-error">No feature slides are available yet.</div>
          : <>
            <div
              className="auth-feature-track"
              ref={trackRef}
              tabIndex={0}
              aria-roledescription="carousel"
              onKeyDown={event => {
                if (event.key === 'ArrowRight') { event.preventDefault(); goTo(active + 1); }
                if (event.key === 'ArrowLeft') { event.preventDefault(); goTo(active - 1); }
              }}
            >
              {features.map((feature, slideIndex) => <article
                className="auth-feature-slide"
                key={feature.id}
                role="group"
                aria-roledescription="slide"
                aria-label={`${slideIndex + 1} of ${features.length}: ${feature.title}`}
                aria-hidden={active !== slideIndex}
              >
                <div className="auth-feature-card">
                  <div
                    className={`auth-feature-images${feature.media.length > 1 ? ' is-grouped' : ''}`}
                    data-count={feature.media.length}
                  >
                    {feature.media.map((media, mediaIndex) => {
                      const source = loginFeatureMediaUrl(media.path);
                      const poster = loginFeatureMediaUrl(media.poster_path);
                      const alt = media.alt || `${feature.title} image ${mediaIndex + 1}`;
                      if (!source) return <div className="auth-feature-media-missing" key={`${feature.id}-${mediaIndex}`} role="img" aria-label={media.alt || 'Feature image unavailable'}>Feature image unavailable</div>;
                      return media.kind === 'video'
                        ? <video key={`${feature.id}-${mediaIndex}`} src={isVisible && active === slideIndex ? source : undefined} poster={poster || undefined} aria-label={alt} autoPlay={isVisible && active === slideIndex} muted loop playsInline preload="none" data-testid={slideIndex === 0 ? `auth-feature-video-${mediaIndex}` : undefined} />
                        : <button
                          key={`${feature.id}-${mediaIndex}`}
                          type="button"
                          className="auth-feature-media-open"
                          onClick={() => setEnlargedImage({ src: source, alt })}
                          aria-label={`Enlarge ${alt}`}
                          data-testid={`button-enlarge-login-feature-${feature.id}-${mediaIndex}`}
                        >
                          <img src={source} alt={alt} loading={slideIndex <= active + 1 ? 'eager' : 'lazy'} decoding="async" data-testid={media.path === 'builtin:auth-customize-wave-border' ? 'img-auth-customize-border' : media.path === 'builtin:auth-customize-preview' ? 'img-auth-customize-preview' : media.path === 'builtin:auth-customize-finish' ? 'img-auth-customize-finish' : undefined} />
                        </button>;
                    })}
                  </div>
                  <div className="auth-feature-card-copy">
                    <div className="eyebrow">{feature.eyebrow}</div>
                    <h2>{feature.title}</h2>
                    <p>{feature.description}</p>
                  </div>
                </div>
              </article>)}
            </div>
            <div className="auth-feature-controls">
              <button type="button" className="auth-feature-nav" onClick={() => goTo(active - 1)} disabled={active === 0} aria-label="Previous feature"><ArrowLeft size={15} /></button>
              <div className="auth-feature-count" aria-live="polite">{active + 1} / {features.length}</div>
              <button type="button" className="auth-feature-nav" onClick={() => goTo(active + 1)} disabled={active >= features.length - 1} aria-label="Next feature"><ArrowRight size={15} /></button>
            </div>
            <div className="auth-feature-dots" role="group" aria-label="Choose a login feature">
              {features.map((feature, index) => <button key={feature.id} type="button" className="auth-feature-dot" onClick={() => goTo(index)} aria-label={`Show ${feature.eyebrow || feature.title}`} aria-current={active === index} />)}
            </div>
            <dialog
              ref={imageDialogRef}
              className="auth-feature-image-dialog"
              aria-label={enlargedImage ? `Enlarged image: ${enlargedImage.alt}` : 'Enlarged feature image'}
              onClose={() => setEnlargedImage(null)}
              onClick={event => {
                if (event.target === event.currentTarget) setEnlargedImage(null);
              }}
            >
              {enlargedImage && <>
                <button type="button" className="auth-feature-image-close" autoFocus onClick={() => setEnlargedImage(null)} aria-label="Close enlarged image">
                  <X size={20} aria-hidden="true" />
                </button>
                <img src={enlargedImage.src} alt={enlargedImage.alt} />
                <span className="sr-only">{enlargedImage.alt}</span>
              </>}
            </dialog>
          </>}
  </section>;
}
function GuestMarketBlocked() {
  return <div className="page-wrap"><div className="empty-state" style={{ marginTop: 70 }}>
    <div className="empty-mark"><Coins size={23} /></div>
    <h3>Trading Market requires an email account</h3>
    <p>Guest profiles can play the rest of Beast Fusion, but trading is reserved for registered accounts. Add an email in Settings to keep this same profile and unlock trading.</p>
    <Link className="btn" href="/settings#upgrade-account" data-testid="link-guest-market-upgrade">Register this profile</Link>
  </div></div>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="field"><span>{label}</span>{children}</label>; }
function Stat({ label, value, note }: { label: string; value: string | number; note: string }) {
  return <div className="stat" data-testid={`stat-${label.toLowerCase().replaceAll(' ', '-')}`}><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-foot">{note}</div></div>;
}
function Empty({ icon: Icon, title, copy, action }: { icon: typeof Sparkles; title: string; copy: string; action?: React.ReactNode }) {
  return <div className="empty-state"><div className="empty-mark"><Icon size={23} /></div><h3>{title}</h3><p>{copy}</p>{action}</div>;
}
function CreatureIllustration({ element, fusion = false }: { element: ElementType; fusion?: boolean }) {
  const colors = element === 'Air'
    ? { main: '#426b59', light: '#d9e9cf', accent: '#b2c969' }
    : element === 'Water'
      ? { main: '#286a79', light: '#d1e9e4', accent: '#65b5ad' }
      : { main: '#725642', light: '#ead9b4', accent: '#9cab62' };
  return <svg className="creature-illustration" viewBox="0 0 180 160" aria-hidden="true">
    <ellipse cx="90" cy="137" rx="58" ry="8" fill={colors.main} opacity=".12" />
    <circle cx="90" cy="74" r="57" fill={colors.light} opacity=".56" />
    {element === 'Air' ? <>
      <path d="M37 89c18-29 38-39 59-30 15 6 23 20 46 16-12 18-30 25-51 19 13 10 25 13 38 11-18 17-39 18-57 5-14-10-24-15-35-21Z" fill={colors.main} />
      <path d="M54 78c21-10 39-8 57 7-18-1-31 4-42 16" fill="none" stroke={colors.accent} strokeWidth="7" strokeLinecap="round" />
      <path d="m139 72 17 3-14 10" fill={colors.accent} /><circle cx="119" cy="69" r="3.4" fill="#fff8df" /><circle cx="120" cy="69" r="1.8" fill="#253e38" />
      <path d="M32 120c17-4 28-2 38 6m-38-19c10-3 18-2 24 2" fill="none" stroke={colors.main} strokeWidth="3" strokeLinecap="round" opacity=".55" />
    </> : element === 'Water' ? <>
      <path d="M35 89c18-26 46-35 77-24 13 5 23 14 31 25-17 23-42 34-70 28-15-3-28-13-38-29Z" fill={colors.main} />
      <path d="m135 89 24-20v40l-24-20Z" fill={colors.accent} />
      <path d="M67 78c17 6 28 15 32 29m-49-16c7 0 13 2 17 7" fill="none" stroke={colors.accent} strokeWidth="6" strokeLinecap="round" />
      <circle cx="116" cy="81" r="4" fill="#fff8df" /><circle cx="117" cy="81" r="2" fill="#183d49" />
      <path d="M55 124c10 7 22 10 35 10m-45-2c7 4 14 6 22 6" fill="none" stroke={colors.main} strokeWidth="3" strokeLinecap="round" opacity=".48" />
    </> : <>
      <path d="m48 77-8-38 34 20c12-6 25-6 37 0l31-20-7 41c8 12 8 29-2 43-13 18-52 23-75 6-18-13-23-35-10-52Z" fill={colors.main} />
      <path d="m49 50 20 13-14 5Zm78 0-19 13 14 5Z" fill={colors.accent} />
      <path d="M68 90c8-5 15-5 22 0m14 0c7-5 14-5 21 0" fill="none" stroke="#fff4d9" strokeWidth="4" strokeLinecap="round" />
      <path d="M84 111c9-7 17-7 25 0-6 9-18 10-25 0Z" fill={colors.accent} /><path d="M97 114v8" stroke="#fff4d9" strokeWidth="3" strokeLinecap="round" />
      <path d="M42 127c10-4 18-4 26 0m48 0c9-4 17-4 25 0" fill="none" stroke={colors.main} strokeWidth="3" strokeLinecap="round" opacity=".4" />
    </>}
    {fusion && <g fill={colors.accent}><path d="m92 17 4 10 10 4-10 4-4 10-4-10-10-4 10-4Z" /><circle cx="34" cy="58" r="3" /><circle cx="147" cy="117" r="4" /></g>}
  </svg>;
}
function ProfileAvatar({ profile, style, previewable }: { profile: Profile | null; style?: React.CSSProperties; previewable?: boolean }) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    cardImageUrl(profile?.avatar_url || null).then((url) => { if (alive) setImage(url); }).catch(() => undefined);
    return () => { alive = false; };
  }, [profile?.avatar_url]);
  const size = typeof style?.width === 'number' ? style.width : 34;
  return <PlayerAvatar name={profile?.username || 'Explorer'} imageUrl={image} borderKey={profile?.avatar_border} hatKey={profile?.avatar_hat} size={size} style={style} previewable={previewable} />;
}
type CardRecipeRecord = {
  parents?: string[];
  ingredients?: Array<{ name?: string; identity?: string }>;
  special?: boolean;
  reward?: string;
};
function readCardRecipe(card: CardRecord): CardRecipeRecord | null {
  let value = card.recipe;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return null; }
  }
  return value && typeof value === 'object' ? value as CardRecipeRecord : null;
}
function isRewardFusionCard(card: CardRecord, recipe = readCardRecipe(card)) {
  return card.category === 'Fusion' && normalizeRarity(card.rarity) === 'mythical'
    && (recipe?.reward === 'blessed' || recipe?.reward === 'mythic_triad');
}
function CollectionFusionRecipe({ card }: { card: CardRecord }) {
  const recipe = readCardRecipe(card);
  if (!isRewardFusionCard(card, recipe)) return null;
  const ingredients = (recipe?.ingredients ?? [])
    .map((ingredient) => ingredient.name?.trim() || ingredient.identity?.trim())
    .filter((name): name is string => Boolean(name));
  return <div className="collection-fusion-recipe" role="note" data-testid={`text-card-ingredients-${card.id}`}>
    <strong>Ingredients used</strong>
    <span>{ingredients.length ? ingredients.join(' + ') : 'Ingredient names were not recorded for this reward.'}</span>
  </div>;
}
function CardTile({ card, onClick }: { card: CardRecord; onClick?: () => void }) {
  return <SpecimenCard
    item={card}
    artFit="cover"
    effectQuality="full"
    onClick={onClick}
    ariaLabel={`View ${card.name}, ${elementLabel(card)}, ${RARITY_LABEL[normalizeRarity(card.rarity)]}, power ${card.power}`}
    details={<>
      {card.pet_nickname && <div className="specimen-detail" data-testid={`text-card-nickname-${card.id}`}>Nicknamed: {card.pet_nickname}</div>}
      <div className="specimen-detail" data-testid={`text-card-type-ability-${card.id}`}>{collectionCardTypeLabel(card, card.copies)}</div>
      {!!card.graded_copies?.length && <div className="specimen-detail" data-testid={`text-card-grades-${card.id}`}>
        BFA grades · {card.graded_copies.slice(0, 4).map(copy => {
          const result = copy.grade_status === 'pending'
            ? copy.pending_regrade && copy.grade !== null ? `${copy.grade}/10 · regrade pending` : 'awaiting grade'
            : `${copy.grade ?? '—'}/10`;
          return `${result}${copy.in_trade ? ' (in trade)' : ''}`;
        }).join(', ')}
        {card.graded_copies.length > 4 ? ` · +${card.graded_copies.length - 4} more` : ''}
      </div>}
    </>}
    artOverlay={<PrivateArtFlag status={(card as DiscoveryCard).discovery_art_status} />}
    testId={`card-creature-${card.id}`}
  />;
}
function GoldenFinishPreview({ card }: { card?: CardRecord }) {
  const example: CardRecord = card ? { ...card, is_golden: true, is_monochrome: false } : {
    id: 'golden-finish-example', owner_id: '', name: 'Golden Example', image_path: null,
    element: 'Earth', power: 7, category: 'Animal', description: 'Golden finish preview',
    recipe: null, copies: 1, crop_x: 50, crop_y: 50, created_at: '',
    rarity: 'rare', species: 'Golden Example', art_seed: 1742, is_golden: true,
  };
  return <section className="golden-preview-panel" aria-label="Golden card example" data-testid="panel-golden-finish-preview">
    <div><div className="eyebrow">Rare finish · 1% card-pull chance</div><h2>Golden</h2><p>A metallic gold frame and animated sheen, while the card artwork stays clear. Golden is a finish, not a change to rarity or Power.</p><p className="row-sub">This is only a visual example; it does not add a card to your collection.</p></div>
    <div className="golden-preview-card"><SpecimenCard item={example} artFit="cover" status="Example · not owned as Golden" testId="card-golden-finish-example" /></div>
  </section>;
}
function MonochromeFinishPreview({ card }: { card?: CardRecord }) {
  const example: CardRecord = card ? { ...card, is_golden: false, is_monochrome: true } : {
    id: 'monochrome-finish-example', owner_id: '', name: 'Monochrome Example', image_path: null,
    element: 'Earth', power: 7, category: 'Animal', description: 'Monochrome finish preview',
    recipe: null, copies: 1, crop_x: 50, crop_y: 50, created_at: '',
    rarity: 'rare', species: 'Monochrome Example', art_seed: 1742, is_golden: false, is_monochrome: true,
  };
  return <section className="monochrome-preview-panel" aria-label="Monochrome card example" data-testid="panel-monochrome-finish-preview">
    <div><div className="eyebrow">Rare finish · 1% card-pull chance</div><h2>Monochrome</h2><p>Grayscale artwork with a soft, glossy silver sheen. Monochrome is a finish, not a change to the card’s rarity or Power.</p><p className="row-sub">This is only a visual example; it does not add a card to your collection.</p></div>
    <div className="golden-preview-card"><SpecimenCard item={example} artFit="cover" status="Example · not owned as Monochrome" testId="card-monochrome-finish-example" /></div>
  </section>;
}
function BibleQuestVisitMarker({ userId }: { userId: string }) {
  useEffect(() => {
    void recordBibleHubVisit().catch((error) => console.warn('Could not record a Bible Hub visit for quest progress.', error));
  }, [userId]);
  return null;
}

function isEasternWeekendBonusActive(now = new Date()) {
  return isDoubleWeekendActive(now);
}

function HomePage({ data, notify, refresh, accessToken, currentUserId }: {
  data: ViewData;
  notify: (text: string, tone?: 'error' | 'success') => void;
  refresh: () => void;
  accessToken: string;
  currentUserId: string;
}) {
  const xp = data.profile?.total_xp ?? 0;
  const questUserId = data.profile?.id ?? '';
  const [weekendBonusActive, setWeekendBonusActive] = useState(isEasternWeekendBonusActive);
  const [quests, setQuests] = useState<Quest[]>([]);
  const [questsLoading, setQuestsLoading] = useState(true);
  const [questsError, setQuestsError] = useState('');
  const [busyQuestId, setBusyQuestId] = useState<string | null>(null);
  const [busyChangeQuestId, setBusyChangeQuestId] = useState<string | null>(null);
  const questRequestId = useRef(0);
  const lastQuestRefreshAt = useRef(0);
  const questLoadPromise = useRef<{ ownerId: string; promise: ReturnType<typeof loadPlayerQuests> } | null>(null);
  const questOwnerId = useRef(questUserId);
  questOwnerId.current = questUserId;
  useEffect(() => {
    const refreshWeekendStatus = () => setWeekendBonusActive(isEasternWeekendBonusActive());
    refreshWeekendStatus();
    const timer = window.setInterval(refreshWeekendStatus, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const reloadQuests = useCallback(async () => {
    const requestId = ++questRequestId.current;
    lastQuestRefreshAt.current = Date.now();
    if (!questUserId) {
      setQuests([]);
      setQuestsError('');
      setQuestsLoading(false);
      return;
    }
    setQuestsLoading(true);
    try {
      const existingLoad = questLoadPromise.current;
      const activeLoad = existingLoad?.ownerId === questUserId
        ? existingLoad
        : { ownerId: questUserId, promise: loadPlayerQuests() };
      if (activeLoad !== existingLoad) {
        questLoadPromise.current = activeLoad;
        void activeLoad.promise.then(
          () => { if (questLoadPromise.current === activeLoad) questLoadPromise.current = null; },
          () => { if (questLoadPromise.current === activeLoad) questLoadPromise.current = null; },
        );
      }
      const nextQuests = await activeLoad.promise;
      if (requestId !== questRequestId.current) return;
      setQuests(nextQuests);
      setQuestsError('');
    } catch (error) {
      if (requestId === questRequestId.current) setQuestsError(messageOf(error));
    } finally {
      if (requestId === questRequestId.current) setQuestsLoading(false);
    }
  }, [questUserId]);
  useEffect(() => {
    setQuests([]);
    setQuestsError('');
    setBusyQuestId(null);
    setBusyChangeQuestId(null);
    void reloadQuests();
    return () => { questRequestId.current += 1; };
  }, [reloadQuests]);
  useEffect(() => {
    const refreshVisibleQuests = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastQuestRefreshAt.current < 3000) return;
      void reloadQuests();
    };
    document.addEventListener('visibilitychange', refreshVisibleQuests);
    window.addEventListener('focus', refreshVisibleQuests);
    return () => {
      document.removeEventListener('visibilitychange', refreshVisibleQuests);
      window.removeEventListener('focus', refreshVisibleQuests);
    };
  }, [reloadQuests]);
  const handleQuestClaim = useCallback(async (questId: string, period: Quest['period']): Promise<QuestClaimReceipt | null> => {
    const claimUserId = questUserId;
    setBusyQuestId(questId);
    try {
      const receipt = await claimPlayerQuest(questId, period);
      if (questOwnerId.current !== claimUserId) return null;
      const bonus = receipt.variant_reward;
      if (receipt.daily_completion_fusion_cell) {
        notify('All 3 daily quests claimed. You earned a Fusion Cell!', 'success');
      } else if (bonus?.kind === 'variant') {
        const name = [bonus.variant.parent_name, bonus.variant.label].filter(Boolean).join(' · ');
        notify(`${name || 'A variant'} added to your collection.`, 'success');
      } else if (bonus?.kind === 'variant_token') {
        notify('No unowned variants were available, so a Variant Token was added.', 'success');
      } else {
        notify('Quest reward added to your account.', 'success');
      }
      await reloadQuests();
      refresh();
      return receipt;
    } catch (error) {
      if (questOwnerId.current !== claimUserId) return null;
      const message = messageOf(error);
      setQuestsError(message);
      notify(message, 'error');
      return null;
    } finally {
      if (questOwnerId.current === claimUserId) setBusyQuestId(null);
    }
  }, [notify, questUserId, refresh, reloadQuests]);
  const handleQuestChange = useCallback(async (questId: string) => {
    const changeUserId = questUserId;
    setBusyChangeQuestId(questId);
    try {
      const changed = await changePlayerDailyQuest(questId);
      if (questOwnerId.current !== changeUserId) return;
      await reloadQuests();
      notify(changed ? 'Daily quest changed.' : "You have already changed a quest today.", changed ? 'success' : 'error');
    } catch (error) {
      if (questOwnerId.current !== changeUserId) return;
      const message = messageOf(error);
      setQuestsError(message);
      notify(message, 'error');
    } finally {
      if (questOwnerId.current === changeUserId) setBusyChangeQuestId(null);
    }
  }, [notify, questUserId, reloadQuests]);
  return <div className="page-wrap home-dashboard">
    <DataStatus data={data} retry={refresh} />
    {weekendBonusActive && <div className="home-weekend-bonus" role="status" data-testid="banner-home-weekend-bonus">
      <strong>Double XP and Coin Rewards Active!</strong>
      <span>Weekend Bonus</span>
    </div>}
    <div className="home-quick-links" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
      <HowToPlayButton />
      <CardEffectsToggle />
      <Link href="/announcements" className="btn secondary" data-testid="link-home-announcements">Announcements · Updates &amp; events</Link>
      <Link href="/wiki" className="btn secondary" data-testid="link-home-wiki"><BookOpen size={16} /> Wiki · Items &amp; rewards</Link>
      <Link href="/feedback" className="btn secondary" data-testid="link-home-feedback">Feedback &amp; Support</Link>
    </div>
    {questUserId && <HomeQuests quests={quests} loading={questsLoading} error={questsError} busyQuestId={busyQuestId} busyChangeQuestId={busyChangeQuestId} onClaim={handleQuestClaim} onChange={handleQuestChange} onRetry={() => void reloadQuests()} />}
    {questUserId && <HomeCommunityGoal />}
    <section className="hero-panel">
      <div className="hero-copy"><div className="eyebrow">Your field station · <Link href="/levels" className="lv-link" data-testid="link-home-level">Level {levelFor(xp)}</Link></div><h1>Every wild thing has a <span>second nature.</span></h1><p className="subhead">Collect the unusual. Find unlikely combinations. Then see what survives the turn.</p><div className="home-hero-actions" style={{ display: 'flex', gap: 10, marginTop: 22, flexWrap: 'wrap' }}><Link href="/play" className="btn"><Swords size={16} /> Enter the arena</Link><Link href="/minigames" className="btn" data-testid="link-home-minigames-tab"><Dices size={16} /> Minigames</Link><Link href="/collection" className="btn secondary">Browse collection <ArrowRight size={15} /></Link><Link href="/bible" className="btn secondary" data-testid="link-home-bible"><BookOpen size={15} /> Bible Hub</Link></div></div>
      <RaidHomePreview />
    </section>
    {data.profile?.id && <DailyFusionDiscoveryBanner userId={data.profile.id} />}
    <CardShowcaseHomePreview accessToken={accessToken} currentUserId={currentUserId} notify={notify} refresh={refresh} />
    <div className="stats-grid">
      <Stat label="Creatures" value={data.ownedCardCount} note="in your collection" />
      <Stat label="Victories" value={data.profile?.wins ?? '—'} note="earned in the arena" />
      <Stat label="Matches played" value={data.profile?.matches_played ?? '—'} note="six turns each" />
      <Link href="/levels" className="lv-link-block" data-testid="link-home-lifetime-xp" aria-label="Open level rewards"><Stat label="Lifetime XP" value={xp.toLocaleString()} note={`level ${levelFor(xp)} · ${xpForNext(xp)} XP to next · rewards`} /></Link>
    </div>
    {data.profile?.id && <div className="home-weekly-feature-grid">
      <DailySpinner userId={data.profile.id} onClaimed={refresh} notify={notify} />
      <WeeklyRaffle />
    </div>}
    <HomeEconomy />
    <div className="grid home-layout" style={{ marginTop: 20 }}>
      <section className="panel"><div className="section-head" style={{ marginTop: 0 }}><h2>Recently discovered</h2><Link className="text-link" href="/collection">All creatures <ArrowRight size={13} /></Link></div>
        {data.cards.length ? <div className="home-recent-card-rail" data-testid="home-recent-discovered-cards">{data.cards.slice(0, 3).map((card) => <CardTile key={card.id} card={card} />)}</div> : !data.loading && !data.error ? <Empty icon={BookOpen} title="A world to meet" copy="Your starter set will appear here after profile initialization." action={<button className="btn secondary" onClick={async () => { try { const { error } = await requireDb().rpc('initialize_profile'); if (error) throw error; refresh(); notify('Your field station is initialized.', 'success'); } catch (e) { notify(messageOf(e), 'error'); } }}>Initialize starter collection</button>} /> : null}
      </section>
      <div className="grid">
        <Link href="/levels" className="soft-panel lv-link-block" data-testid="link-home-next-level"><div className="eyebrow">Next field milestone · view rewards</div><h2 style={{ margin: '9px 0 0' }}>Level {levelFor(xp) + 1}</h2><div className="level-bar"><div className="level-fill" style={{ width: `${levelProgress(xp)}%` }} /></div><div className="row-sub">{xpForNext(xp)} XP until your next level</div></Link>
        {data.profile?.id && <HomePublicRoomFeed profileId={data.profile.id} username={data.profile.username} decks={data.decks} cards={data.cards} />}
      </div>
    </div>
    <WebsiteInstallCta />
  </div>;
}
function HomeEconomy() {
  const eco = useEconomy();
  const s = eco.state;
  const balance = eco.walletBalance ?? s?.balance ?? null;
  const [bestiaryCount, setBestiaryCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    let request = 0;
    const loadBestiaryCount = () => {
      const currentRequest = ++request;
      void bestiaryCatalogTotal()
        .then((count) => { if (live && currentRequest === request) setBestiaryCount(count); })
        .catch(() => { if (live && currentRequest === request) setBestiaryCount(null); });
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') loadBestiaryCount();
    };
    loadBestiaryCount();
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      live = false;
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);
  const ready = s ? [s.hourly.available && 'hourly', s.daily.available && 'daily'].filter(Boolean) : [];
  return <div className="home-eco">
    <Link href="/shop" data-testid="link-home-shop"><span className="eco-claim-icon"><Gift size={19} /></span><span className="row-main"><span className="row-title" style={{ display: 'block' }}>Trading post · {balance != null ? `${balance.toLocaleString()} coins` : 'loading balance'}</span><span className="row-sub">{ready.length ? `Your ${ready.join(' and ')} stipend is ready to claim.` : s ? `Wild Crate: ${s.crate.cost} coins for ${s.crate.card_count} animals.` : 'Claim stipends and open Wild Crates.'}</span></span><ArrowRight size={15} /></Link>
    <Link href="/minigames" data-testid="link-home-minigames"><span className="eco-claim-icon"><Dices size={19} /></span><span className="row-main"><span className="row-title" style={{ display: 'block' }}>Minigames</span><span className="row-sub">YouKnow stakes up to 30× and Blackjack bets up to 5,000 coins, solo or with friends.</span></span><ArrowRight size={15} /></Link>
    <Link href="/bestiary" data-testid="link-home-bestiary"><span className="eco-claim-icon"><PawPrint size={19} /></span><span className="row-main"><span className="row-title" style={{ display: 'block' }}>Bestiary</span><span className="row-sub" data-testid="text-home-bestiary-total">{bestiaryCount === null ? 'Browse animals, fusions, variants, and public custom cards.' : `${bestiaryCount.toLocaleString()} Bestiary entries to discover, including variants.`}</span></span><ArrowRight size={15} /></Link>
  </div>;
}
function CollectionPage({ data, refresh, notify }: { data: ViewData; refresh: () => void; notify: (text: string, tone?: 'error' | 'success') => void }) {
  const notes = useProfileNotes(data.profile?.id);
  const eco = useEconomy();
    const [search, setSearch] = useState(''); const [element, setElement] = useState('All'); const [category, setCategory] = useState<CollectionCategoryFilter>('All'); const [rarity, setRarity] = useState('All'); const [finish, setFinish] = useState('All'); const [origin, setOrigin] = useState<'all' | 'custom' | 'standard'>('all'); const [fusionArt, setFusionArt] = useState<'all' | 'uploaded' | 'generated' | 'other'>('all'); const [sort, setSort] = useState<CollectionCardSort>('newest');
  const [catalogTotal, setCatalogTotal] = useState<number | null>(null);
   const [pageSize, setPageSize] = useState<CollectionPageSize>(() => window.matchMedia('(min-width: 701px)').matches ? 21 : 20);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<CardRecord | null>(null);
  const [customizeCardId, setCustomizeCardId] = useState<string | null>(null);
   const [tab, setTab] = useState<'cards' | 'customize' | 'variants' | 'crates' | 'trophies' | 'treasures' | 'grading'>('cards');
  const [trophyState, setTrophyState] = useState<TrophyState | null>(null);
  const [trophyLoading, setTrophyLoading] = useState(false);
  const [trophyBusy, setTrophyBusy] = useState(false);
  const [trophyCraftBusy, setTrophyCraftBusy] = useState<string | null>(null);
  const [mythicPlusPackCount, setMythicPlusPackCount] = useState(0);
  const [trophyError, setTrophyError] = useState('');
  const trophyCraftRequest = useRef<{ trophyId: string; requestId: string } | null>(null);
   const [treasureState, setTreasureState] = useState<TreasureState | null>(null);
   const [treasureLoading, setTreasureLoading] = useState(false);
   const [treasureBusy, setTreasureBusy] = useState(false);
   const [treasureError, setTreasureError] = useState('');
   const treasureSaleRequest = useRef<{ key: string; requestId: string } | null>(null);
  useEffect(() => {
    let live = true;
    void bestiaryCatalogTotal().then((count) => { if (live) setCatalogTotal(count); }).catch(() => { if (live) setCatalogTotal(null); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (tab !== 'trophies' || !data.profile?.id) return;
    let live = true;
    setTrophyLoading(true);
    setTrophyError('');
    void loadTrophyState().then(value => {
      if (live) setTrophyState(value);
    }).catch(error => {
      if (live) setTrophyError(playerErrorMessage(error, 'Could not load your trophies.'));
    }).finally(() => {
      if (live) setTrophyLoading(false);
    });
    return () => { live = false; };
  }, [tab, data.profile?.id, notify]);
   useEffect(() => {
     if (tab !== 'treasures' || !data.profile?.id) return;
     let live = true;
     setTreasureLoading(true);
     setTreasureError('');
     void loadTreasureState().then(value => {
       if (live) setTreasureState(value);
     }).catch(error => {
       if (live) setTreasureError(playerErrorMessage(error, 'Could not load your treasures.'));
     }).finally(() => {
       if (live) setTreasureLoading(false);
     });
     return () => { live = false; };
   }, [tab, data.profile?.id]);
   const reloadTreasures = async () => {
     setTreasureLoading(true);
     setTreasureError('');
     try { setTreasureState(await loadTreasureState()); }
     catch (error) { setTreasureError(playerErrorMessage(error, 'Could not load your treasures.')); }
     finally { setTreasureLoading(false); }
   };
   const toggleTreasureFavorite = async (id: string) => {
     if (!treasureState || treasureBusy) return;
     const selected = treasureState.favorite_ids.includes(id);
     const next = selected ? treasureState.favorite_ids.filter(value => value !== id) : [...treasureState.favorite_ids, id];
     if (!selected && next.length > 5) {
       notify('Your profile can feature up to five treasures. Remove one first.', 'error');
       return;
     }
     setTreasureBusy(true);
     try {
       const result = await setTreasureFavorites(next);
       setTreasureState(current => current ? { ...current, favorite_ids: result.favorite_ids } : current);
       notify(selected ? 'Treasure removed from your profile showcase.' : 'Treasure added to your profile showcase.', 'success');
     } catch (error) {
       notify(playerErrorMessage(error, 'Could not save your featured treasures.'), 'error');
       try { setTreasureState(await loadTreasureState()); } catch { /* Preserve the last confirmed state for retry. */ }
     } finally { setTreasureBusy(false); }
   };
   const sellOwnedTreasure = async (item: OwnedTreasure, quantity: number) => {
     const key = `${item.id}:${quantity}`;
     const requestId = treasureSaleRequest.current?.key === key ? treasureSaleRequest.current.requestId : crypto.randomUUID();
     treasureSaleRequest.current = { key, requestId };
     setTreasureBusy(true);
     try {
       const receipt = await sellTreasure(item.id, quantity, requestId);
       const refreshed = await loadTreasureState();
       setTreasureState(refreshed);
       treasureSaleRequest.current = null;
       try { await eco.reload(); } catch { /* The sale receipt remains authoritative if wallet refresh is unavailable. */ }
       notify(receipt.already_applied
         ? `Sale recovered: ${receipt.coins_awarded.toLocaleString()} coins were already credited. Balance: ${receipt.coins_remaining.toLocaleString()}.`
         : `${receipt.quantity} ${receipt.quantity === 1 ? 'copy' : 'copies'} sold for ${receipt.coins_awarded.toLocaleString()} coins. Balance: ${receipt.coins_remaining.toLocaleString()}.`, 'success');
     } catch (error) {
       throw new Error(playerErrorMessage(error, 'The sale could not be confirmed. Retry to safely recover it.'));
     } finally { setTreasureBusy(false); }
   };
  const toggleTrophyFavorite = async (id: string) => {
    if (!trophyState || trophyBusy) return;
    const selected = trophyState.favorite_ids.includes(id);
    const next = selected ? trophyState.favorite_ids.filter(value => value !== id) : [...trophyState.favorite_ids, id];
    setTrophyBusy(true);
    try {
      await setTrophyFavorites(next);
      setTrophyState(current => current ? { ...current, favorite_ids: next } : current);
    } catch (error) {
      notify(playerErrorMessage(error, 'Could not update featured trophies.'), 'error');
      try { setTrophyState(await loadTrophyState()); } catch { /* Keep the last confirmed state visible. */ }
    } finally { setTrophyBusy(false); }
  };
  const craftTrophy = async (id: string) => {
    if (trophyCraftBusy) return false;
    const requestId = trophyCraftRequest.current?.trophyId === id
      ? trophyCraftRequest.current.requestId
      : crypto.randomUUID();
    trophyCraftRequest.current = { trophyId: id, requestId };
    setTrophyCraftBusy(id);
    try {
      const result = await craftInvaluableTrophy(id, requestId);
      setTrophyState(await loadTrophyState());
      trophyCraftRequest.current = null;
      notify(result.already_applied
        ? `${result.trophy.name} Invaluable craft recovered; no duplicates were used twice.`
        : `${result.trophy.name} is now Invaluable.`, 'success');
      return true;
    } catch (error) {
      notify(playerErrorMessage(error, 'Could not combine these trophies.'), 'error');
      return false;
    } finally { setTrophyCraftBusy(null); }
  };
  const crateOffers = eco.state?.crates?.length
    ? eco.state.crates
    : eco.state?.crate ? [{ ...eco.state.crate, element: null, available: true, unavailable_reason: null, fusion_cell_chance: eco.state.crate.fusion_cell_chance ?? 5 }] : [];
  const unopenedCrateCount = Object.values(eco.state?.crate_inventory ?? {}).reduce((total, quantity) => total + quantity, 0) + mythicPlusPackCount;
   const cards = useMemo(() => filterAndSortCollectionCards(data.cards, {
     search, element, category, rarity, finish, origin, fusionArt, sort,
   }), [data.cards, element, rarity, category, finish, origin, fusionArt, search, sort]);
  const finishPreviewCard = data.cards.find(card => !card.is_golden && !card.is_monochrome) ?? data.cards[0];
  const pageCount = Math.max(1, Math.ceil(cards.length / pageSize));
  const visibleCards = cards.slice(page * pageSize, (page + 1) * pageSize);
   const totalCopies = data.cards.reduce((sum, card) => sum + Math.max(0, card.copies || 0), 0);
    const uniqueCatalogCards = new Set(bestiaryOwnedEntryKeys(
      data.cards.filter(card => card.category !== 'Fakimal'),
      data.ownedVariantIds,
    )).size;
   const hasCardFilters = Boolean(search) || element !== 'All' || category !== 'All' || rarity !== 'All' || finish !== 'All' || origin !== 'all' || fusionArt !== 'all';
  useEffect(() => { setPage((current) => Math.min(current, pageCount - 1)); }, [pageCount]);
  return <div className="page-wrap">
    <DataStatus data={data} retry={refresh} />
     <Heading eyebrow="Field guide · your creatures" title="Collection" description="Owned includes every copy; Bestiary progress includes animals, registered fusions, public custom cards, and variants." action={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}><span className="pill" data-testid="text-collection-owned-copies"><BookOpen size={13} /> {totalCopies.toLocaleString()} owned copies</span><span className="pill" data-testid="text-collection-unique-discoveries">{uniqueCatalogCards.toLocaleString()} / {catalogTotal?.toLocaleString() ?? '…'} Bestiary entries discovered</span></div>} />
    {tab === 'cards' && <>
      <GoldenFinishPreview card={finishPreviewCard} />
      <MonochromeFinishPreview card={finishPreviewCard} />
      <CustomCardVoucherSection notify={notify} refresh={refresh} />
    </>}
    <div className="cz-tabs" role="tablist" aria-label="Collection views"><button type="button" role="tab" aria-selected={tab === 'cards'} className={tab === 'cards' ? 'on' : ''} onClick={() => setTab('cards')} data-testid="tab-collection-cards">Cards</button><button type="button" role="tab" aria-selected={tab === 'customize'} className={tab === 'customize' ? 'on' : ''} onClick={() => setTab('customize')} data-testid="tab-collection-customize">Customize</button><button type="button" role="tab" aria-selected={tab === 'variants'} className={tab === 'variants' ? 'on' : ''} onClick={() => setTab('variants')} data-testid="tab-collection-variants">Variants</button><button type="button" role="tab" aria-selected={tab === 'crates'} className={tab === 'crates' ? 'on' : ''} onClick={() => setTab('crates')} data-testid="tab-collection-crates">Packs{unopenedCrateCount > 0 ? ` · ${unopenedCrateCount}` : ''}</button><button type="button" role="tab" aria-selected={tab === 'trophies'} className={tab === 'trophies' ? 'on' : ''} onClick={() => setTab('trophies')} data-testid="tab-collection-trophies">Trophies{trophyState?.owned.length ? ` · ${trophyState.owned.length}` : ''}</button><button type="button" role="tab" aria-selected={tab === 'treasures'} className={tab === 'treasures' ? 'on' : ''} onClick={() => setTab('treasures')} data-testid="tab-collection-treasures">Treasures{treasureState?.owned.length ? ` · ${treasureState.owned.length}` : ''}</button><button type="button" role="tab" aria-selected={tab === 'grading'} className={tab === 'grading' ? 'on' : ''} onClick={() => setTab('grading')} data-testid="tab-collection-grading">BFA Grading</button></div>
    {tab !== 'cards' && tab !== 'trophies' && tab !== 'treasures' && tab !== 'grading' && <div className="toolbar"><CardEffectsToggle /></div>}
    {tab === 'grading' ? <CardGradingHub cards={data.cards} refresh={refresh} notify={notify} /> : tab === 'treasures' ? <TreasureCollectionPanel state={treasureState} loading={treasureLoading} error={treasureError} busy={treasureBusy} onRetry={() => void reloadTreasures()} onToggleFavorite={id => void toggleTreasureFavorite(id)} onSell={sellOwnedTreasure} /> : tab === 'trophies' ? trophyError ? <div className="notice error" role="alert" data-testid="error-collection-trophies">{trophyError}<button type="button" className="btn secondary" onClick={() => { setTrophyLoading(true); setTrophyError(''); void loadTrophyState().then(setTrophyState).catch(error => setTrophyError(playerErrorMessage(error, 'Could not load your trophies.'))).finally(() => setTrophyLoading(false)); }} data-testid="button-retry-collection-trophies">Retry</button></div> : <TrophyCollectionPanel trophies={trophyState?.owned ?? []} favoriteIds={trophyState?.favorite_ids ?? []} loading={trophyLoading} busy={trophyBusy} craftBusyId={trophyCraftBusy} onToggleFavorite={id => void toggleTrophyFavorite(id)} onCraftInvaluable={craftTrophy} /> : tab === 'crates' ? <CrateInventoryTab offers={crateOffers} notify={notify} userId={data.profile?.id ?? ''} onMythicPlusCountChange={setMythicPlusPackCount} /> : tab === 'variants' ? <OwnedVariantsSection cards={data.cards} refresh={refresh} notify={notify} /> : tab === 'customize' ? (data.loading && !data.cards.length ? <div className="loading-shimmer" style={{ height: 320 }} /> : <CosmeticsStudio cards={data.cards} refresh={refresh} notify={notify} initialCardId={customizeCardId} />) : <>
    <div className="toolbar">
       <label style={{ position: 'relative', flex: '1 1 210px', maxWidth: 340 }}><Search size={16} style={{ position: 'absolute', left: 12, top: 13, color: '#758175' }} /><input className="input" style={{ paddingLeft: 37 }} value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} placeholder="Find a creature, ability, or effect…" aria-label="Search collection cards and abilities" data-testid="input-card-search" /></label>
      <select className="select" style={{ width: 'auto' }} value={element} onChange={(e) => { setElement(e.target.value); setPage(0); }} aria-label="Filter by biome" data-testid="select-element-filter">{['All', ...ELEMENTS].map((v) => <option key={v}>{v}</option>)}</select>
        <select className="select" style={{ width: 'auto' }} value={category} onChange={(e) => { setCategory(e.target.value as CollectionCategoryFilter); setPage(0); }} aria-label="Filter by card type" data-testid="select-category-filter">{['All', 'Animal', 'Fusion', 'Fakimal'].map((v) => <option key={v}>{v}</option>)}</select>
       <select className="select" style={{ width: 'auto' }} value={fusionArt} onChange={(e) => { setFusionArt(e.target.value as typeof fusionArt); setPage(0); }} aria-label="Filter by fusion art source" data-testid="select-fusion-art-filter"><option value="all">All fusion art</option><option value="uploaded">Uploaded art</option><option value="generated">Generated art</option><option value="other">Other / older art</option></select>
       <select className="select" style={{ width: 'auto' }} value={origin} onChange={(e) => { setOrigin(e.target.value as typeof origin); setPage(0); }} aria-label="Filter custom cards" data-testid="select-custom-card-filter"><option value="all">All cards</option><option value="custom">Custom cards</option><option value="standard">Standard cards</option></select>
      <select className="select" style={{ width: 'auto' }} value={rarity} onChange={(e) => { setRarity(e.target.value); setPage(0); }} aria-label="Filter by rarity" data-testid="select-rarity-filter"><option value="All">All rarities</option>{CARD_RARITIES.map((r) => <option key={r} value={r}>{RARITY_LABEL[r]}</option>)}</select>
      <select className="select" style={{ width: 'auto' }} value={finish} onChange={(e) => { setFinish(e.target.value); setPage(0); }} aria-label="Filter by card finish" data-testid="select-finish-filter"><option value="All">All finishes</option><option value="standard">Standard</option><option value="golden">Golden</option><option value="monochrome">Monochrome</option><option value="graded">Graded only</option></select>
       <select className="select" style={{ width: 'auto' }} value={sort} onChange={(e) => { setSort(e.target.value as CollectionCardSort); setPage(0); }} aria-label="Sort cards" data-testid="select-card-sort"><option value="name">Name A–Z</option><option value="ability">Ability: A–Z</option><option value="power">Power: high to low</option><option value="element">Element</option><option value="rarity">Rarity: high to low</option><option value="grade">BFA Grade: high to low</option><option value="newest">Acquired: newest</option><option value="oldest">Acquired: oldest</option></select>
      <CardEffectsToggle />
       <CardPageSizeSelect value={pageSize} onChange={(size) => { setPageSize(size); setPage(0); }} sizes={[20, 21, 30, 40]} testId="select-collection-page-size-top" />
    </div>
    {notes.error && <div className="notice error" role="alert">{notes.error}<button className="btn secondary" onClick={() => void notes.reload()}>Retry favorites</button></div>}
    <p className="row-sub">{notes.state?.favorite_ids.length ?? '—'}/20 Favorite Field Notes · Favorites appear on your Profile.</p>
    {data.loading ? <div className="card-grid">{Array.from({ length: 6 }, (_, i) => <div className="loading-shimmer" key={i} />)}</div> : cards.length ? <>
      <p className="row-sub" data-testid="text-collection-range">Showing {page * pageSize + 1}–{Math.min((page + 1) * pageSize, cards.length)} of {cards.length} cards</p>
      <div className="card-grid">{visibleCards.map((card) => <div key={card.id}><CardTile card={card} onClick={() => setSelected(card)} /><CollectionFusionRecipe card={card} /><FavoriteButton card={card} notes={notes} notify={notify} /></div>)}</div>
      <div className="eco-pager" aria-label="Collection pages">
        <button className="btn secondary" disabled={page === 0} onClick={() => setPage((current) => current - 1)} data-testid="button-collection-prev-page">Previous</button>
        <span className="row-sub" data-testid="text-collection-page">Page {page + 1} of {pageCount}</span>
         <CardPageSizeSelect value={pageSize} onChange={(size) => { setPageSize(size); setPage(0); }} sizes={[20, 21, 30, 40]} testId="select-collection-page-size-bottom" />
        <button className="btn secondary" disabled={page + 1 >= pageCount} onClick={() => setPage((current) => current + 1)} data-testid="button-collection-next-page">Next</button>
      </div>
     </> : <Empty icon={hasCardFilters ? Search : BookOpen} title={hasCardFilters ? 'No cards found' : 'Your collection is quiet'} copy={hasCardFilters ? 'Try a different name, biome, rarity, card type, art source, or finish.' : 'Initialize your field station from home to receive your first twelve original animals.'} action={data.cards.length === 0 && <Link className="btn" href="/">Go to field station</Link>} />}
    </>}
    {tab === 'cards' && selected && <CardDetails card={data.cards.find((c) => c.id === selected.id) ?? selected} cards={data.cards} close={() => setSelected(null)} refresh={refresh} notify={notify} onCustomize={() => { setCustomizeCardId(selected.id); setSelected(null); setTab('customize'); }} />}
  </div>;
}
function CardDetails({ card, cards, close, refresh, notify, onCustomize }: { card: CardRecord; cards: CardRecord[]; close: () => void; refresh: () => void; notify: (text: string, tone?: 'error' | 'success') => void; onCustomize?: () => void }) {
  const [image, setImage] = useState<string | null>(null); const [preview, setPreview] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [cropX, setCropX] = useState(card.crop_x ?? 50); const [cropY, setCropY] = useState(card.crop_y ?? 50); const [cropZoom, setCropZoom] = useState(normalizeCardCropZoom(card.crop_zoom));
  const [savedImagePath, setSavedImagePath] = useState(card.image_path);
  const [retryCredits, setRetryCredits] = useState<number | null>(null);
  const [retryBusy, setRetryBusy] = useState(false);
  const [retryError, setRetryError] = useState('');
  const retryRequestId = useRef<string | null>(null);
  const recipe = readCardRecipe(card);
  const isRewardFusion = isRewardFusionCard(card, recipe);
  const isVariantCard = Boolean(card.variant_id || card.standalone_variant_id);
  const complexAbility = card.complex_ability_id
    ? ALL_COMPLEX_ABILITIES.find((ability) => ability.id === card.complex_ability_id)
    : undefined;
  const complexAbilityName = card.complex_ability_id === 'none' ? 'No ability' : complexAbility?.name ?? card.complex_ability_id?.replaceAll('_', ' ');
  const [renameState, setRenameState] = useState<RewardFusionRenameState | null>(null);
  const [renameInput, setRenameInput] = useState(card.name);
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameLoading, setRenameLoading] = useState(false);
  const [renameError, setRenameError] = useState('');
  const renameRequestId = useRef<string | null>(null);
  const pendingUploadPath = useRef<string | null>(null);
  const artPath = cardDisplayArtPath({ ...card, image_path: savedImagePath });
  useEffect(() => { let alive = true; setImage(null); cardImageUrl(artPath).then((url) => { if (alive) setImage(url); }).catch(() => undefined); return () => { alive = false; }; }, [artPath]);
  useEffect(() => { setSavedImagePath(card.image_path); }, [card.id, card.image_path]);
   useEffect(() => { setCropX(card.crop_x ?? 50); setCropY(card.crop_y ?? 50); setCropZoom(normalizeCardCropZoom(card.crop_zoom)); }, [card.id, card.crop_x, card.crop_y, card.crop_zoom]);
  useEffect(() => {
    if (card.category !== 'Fusion') return;
    let alive = true;
    void loadFusionArtRetryCredits().then(value => { if (alive) setRetryCredits(value); })
      .catch(error => { if (alive) setRetryError(playerErrorMessage(error, 'Could not check artwork retry credits.')); });
    return () => { alive = false; };
  }, [card.id, card.category]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => {
    let alive = true;
    renameRequestId.current = null;
    setRenameState(null);
    setRenameInput(card.name);
    setRenameError('');
    if (!isRewardFusion) return () => { alive = false; };
    setRenameLoading(true);
    void rewardFusionRenameState(card.id).then(value => {
      if (!alive) return;
      setRenameState(value);
      setRenameInput(value.name ?? card.name);
    }).catch(error => {
      if (!alive) return;
      setRenameError(playerErrorMessage(error, 'Could not check the name-change option.'));
    }).finally(() => { if (alive) setRenameLoading(false); });
    return () => { alive = false; };
  }, [card.id, card.name, isRewardFusion]);
  const saveRewardName = async () => {
    if (!renameInput.trim() || renameBusy) return;
    const requestId = renameRequestId.current ?? crypto.randomUUID();
    renameRequestId.current = requestId;
    setRenameBusy(true);
    setRenameError('');
    try {
      const result = await renameRewardFusion(card.id, renameInput.trim(), requestId);
      renameRequestId.current = null;
      setRenameState({ eligible: true, available: false, name: result.name });
      setRenameInput(result.name);
      notify(result.already_applied ? 'Your fusion name change was recovered.' : 'Fusion name saved. This card can only be renamed once.', 'success');
      refresh();
    } catch (error) {
      setRenameError(playerErrorMessage(error, 'Could not rename this fusion.'));
    } finally { setRenameBusy(false); }
  };
  const generateRetryArt = async () => {
    if (retryBusy || retryCredits === null || retryCredits < 1) return;
    const requestId = retryRequestId.current ?? crypto.randomUUID();
    retryRequestId.current = requestId;
    setRetryBusy(true);
    setRetryError('');
    try {
      const result = await requestFusionArtRetry(card.id, requestId);
      setSavedImagePath(result.imagePath);
      setImage(await cardImageUrl(result.imagePath));
      setPreview(null);
      setCropX(50);
      setCropY(50);
      setRetryCredits(result.credits);
      retryRequestId.current = null;
      notify('Fresh Cloudflare artwork generated and saved to this Fusion.', 'success');
      refresh();
    } catch (error) {
      setRetryError(messageOf(error));
      void loadFusionArtRetryCredits().then(setRetryCredits).catch(() => undefined);
    } finally { setRetryBusy(false); }
  };
  const upload = async (file?: File) => {
    if (!file) return;
    try { file = await validateFusionArtFile(file); }
    catch (error) { notify(messageOf(error), 'error'); return; }
    pendingUploadPath.current = null;
    setPreview(URL.createObjectURL(file));
  };
  const saveArt = async () => {
    if (!supabase) return;
    setBusy(true);
    let uploadCompleted = false;
    try {
      let path = savedImagePath;
      if (preview) {
        const fileInput = document.getElementById('art-file') as HTMLInputElement | null;
        const originalFile = fileInput?.files?.[0];
        if (!originalFile) throw new Error('Select an image to upload.');
        const file = await prepareFusionArt(originalFile);
        const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1];
        path = pendingUploadPath.current ?? `${card.owner_id}/${card.id}/uploaded/${crypto.randomUUID()}.${ext}`;
        pendingUploadPath.current = path;
        await uploadFusionArt(path, file);
        uploadCompleted = true;
      }
      await saveArtworkWithReconciliation(
        () => requireDb().from('cards').update({ image_path: path, crop_x: cropX, crop_y: cropY, crop_zoom: cropZoom }).eq('id', card.id).eq('owner_id', card.owner_id),
        async () => {
          const { data, error } = await requireDb().from('cards').select('image_path,crop_x,crop_y,crop_zoom').eq('id', card.id).eq('owner_id', card.owner_id).maybeSingle();
          if (error) throw error;
          return data?.image_path === path && data.crop_x === cropX && data.crop_y === cropY && Number(data.crop_zoom) === cropZoom;
        },
      );
      setSavedImagePath(path);
      if (preview) pendingUploadPath.current = null;
      if (preview && savedImagePath && savedImagePath !== path) {
        try { await removePersonalArtworkIfUnreferenced(savedImagePath, card.owner_id); }
        catch (cleanupError) { console.warn('Could not remove replaced, unreferenced card art.', cleanupError); }
      }
      notify('Creature art saved to your collection.', 'success'); refresh(); close();
    } catch (e) {
      if (pendingUploadPath.current && uploadCompleted && !(e instanceof ArtworkSaveUncertainError)) {
        try {
          if (await removePersonalArtworkIfUnreferenced(pendingUploadPath.current, card.owner_id)) pendingUploadPath.current = null;
        } catch (cleanupError) { console.warn('Could not clean up unreferenced card artwork.', cleanupError); }
      }
      notify(messageOf(e), 'error');
    }
    finally { setBusy(false); }
  };
  const removeArt = async () => {
    if (!supabase) return;
    setBusy(true);
    try {
      await saveArtworkWithReconciliation(
       () => requireDb().from('cards').update({ image_path: null, crop_x: 50, crop_y: 50, crop_zoom: 1 }).eq('id', card.id).eq('owner_id', card.owner_id),
        async () => {
          const { data, error } = await requireDb().from('cards').select('image_path,crop_x,crop_y,crop_zoom').eq('id', card.id).eq('owner_id', card.owner_id).maybeSingle();
          if (error) throw error;
          return data?.image_path === null && data.crop_x === 50 && data.crop_y === 50 && Number(data.crop_zoom) === 1;
        },
      );
      setSavedImagePath(null);
      if (savedImagePath) {
        try { await removePersonalArtworkIfUnreferenced(savedImagePath, card.owner_id); }
        catch (cleanupError) { console.warn('Could not remove unreferenced card art.', cleanupError); }
      }
      notify('Custom art removed.', 'success'); refresh(); close();
    } catch (e) { notify(messageOf(e), 'error'); } finally { setBusy(false); }
  };
  const ingredients = (recipe?.ingredients ?? []).map((ingredient) => ingredient.name || ingredient.identity || 'Catalog card');
  const parentNames = (recipe?.parents || []).map((id) => cards.find((item) => item.id === id)?.name || 'Unavailable card');
  const hasSharedCloudflareArt = card.category === 'Fusion' && Boolean(card.shared_image_path?.startsWith('fusion-founders/'));
  const generatedPrivatePath = savedImagePath === `${card.owner_id}/reward-fusions/${card.id}.jpg`
    || (savedImagePath?.startsWith(`${card.owner_id}/fusions/`) && savedImagePath.endsWith('.jpg'));
  const savedCloudflareCropPath = savedImagePath?.startsWith(`${card.owner_id}/${card.id}/cloudflare-crops/`) ?? false;
  const canCropCloudflareArt = hasSharedCloudflareArt && (!savedImagePath || generatedPrivatePath || savedCloudflareCropPath);
  return createPortal(<div className="overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}><div className="dialog" role="dialog" aria-modal="true" aria-labelledby="card-dialog-title">
    <div className="dialog-head"><div><div className="eyebrow">Creature record · {card.category}</div><h2 id="card-dialog-title">{card.name}</h2></div><button className="icon-btn" onClick={close} aria-label="Close card details"><X size={17} /></button></div>
    <div className="card-editor-layout">
       <div className={`creature-art ${card.element.toLowerCase()} ${borderClass(card.cosmetics)}`} style={{ height: 210, borderRadius: 16 }}><CosmeticSticker cosmetics={card.cosmetics} size="lg" />{preview || image ? <img src={preview || image || ''} alt={`${card.name} custom art`} style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${cropX}% ${cropY}%`, transform: cropZoom > 1 ? `scale(${cropZoom})` : undefined, transformOrigin: 'center' }} /> : <FallbackArt card={card} />}<CardParticles cosmetics={card.cosmetics} /><CardEffects card={card} /></div>
       <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}><RarityBadge rarity={card.rarity} fakimal={card.category === 'Fakimal'} /><ElementPills card={card} /><span className="pill">Power {card.power}/10</span>{card.category === 'Fusion' && card.fusion_bonus != null && <span className="pill" data-testid={`text-fusion-bonus-${card.id}`}>Complex Mode Bonus +{card.fusion_bonus}</span>}</div>
         {(isVariantCard || card.species) && <div className="row-sub" style={{ marginTop: 8 }}>
           {isVariantCard ? 'Variant' : 'Species'}: {isVariantCard ? (card.variant_label || card.name) : card.species}
         </div>}
         <p className="subhead" style={{ fontSize: 12, marginTop: 13 }}>{card.description || 'A field note has not been added for this creature yet.'}</p>
         {card.complex_ability_id && <section className="card-complex-ability" aria-label="Complex Mode ability" data-testid={`panel-card-complex-ability-${card.id}`}>
           <strong>Complex Mode ability · {complexAbilityName}</strong>
           <p>{card.complex_ability_id === 'none' ? 'This card has no Complex Mode ability.' : complexAbility?.description ?? 'The details for this saved Complex Mode ability are unavailable.'}</p>
         </section>}
         <div className="row-sub">Copies owned: {card.copies} · Discovered {new Date(card.created_at).toLocaleDateString()}</div>
       </div>
    </div>
     {card.is_custom_card && <CustomCardVisibilityControl cardId={card.id} onChanged={() => refresh()} />}
      {card.is_custom_card && <CustomCardComplexAbilityControl cardId={card.id} onChanged={() => refresh()} />}
    {card.category === 'Fusion' && <section className="card-fusion-recipe" aria-label="Fusion ingredients" data-testid={`panel-card-ingredients-${card.id}`}>
      <strong>{isRewardFusion ? 'Ingredients used' : `Fusion recipe${recipe?.special ? ' · special' : ''}`}</strong>
      <span>{(ingredients.length ? ingredients : parentNames).length ? (ingredients.length ? ingredients : parentNames).join(' + ') : 'Recipe not recorded'}</span>
    </section>}
    {card.category === 'Fusion' && <FusionDiscoveryCredit cardId={card.id} />}
    {isRewardFusion && !renameState && <section className="notice reward-fusion-rename" role={renameError ? 'alert' : 'status'} data-testid="panel-reward-fusion-rename">
      <strong>{renameLoading ? 'Checking your one-time name change…' : 'Could not check the name-change option'}</strong>
      {renameError && <p className="row-sub">{renameError}</p>}
      {!renameLoading && <button type="button" className="btn secondary" onClick={() => {
        setRenameLoading(true); setRenameError('');
        void rewardFusionRenameState(card.id).then(value => {
          setRenameState(value); setRenameInput(value.name ?? card.name);
        }).catch(error => setRenameError(playerErrorMessage(error, 'Could not check the name-change option.')))
          .finally(() => setRenameLoading(false));
      }} data-testid="button-retry-reward-fusion-name">Retry</button>}
    </section>}
    {isRewardFusion && renameState?.eligible && <section className="notice reward-fusion-rename" data-testid="panel-reward-fusion-rename">
      <strong>{renameState.available ? 'Rename this reward fusion once' : 'One-time name change used'}</strong>
      <p className="row-sub">{renameState.available ? 'This changes only your card name. Its random catalog ingredients and shared discovery stay the same.' : 'The new name is saved to this card; its recorded recipe is unchanged.'}</p>
      {renameState.available && <div className="reward-fusion-rename-controls">
        <input className="input" value={renameInput} maxLength={48} onChange={event => setRenameInput(event.target.value)}
          aria-label="New reward fusion name" data-testid="input-reward-fusion-name" />
        <button type="button" className="btn" disabled={renameBusy || !renameInput.trim() || renameInput.trim() === card.name}
          onClick={() => void saveRewardName()} data-testid="button-save-reward-fusion-name">
          {renameBusy ? 'Saving…' : 'Use name change'}
        </button>
      </div>}
      {renameError && <p role="alert" className="row-sub" style={{ color: '#a12828' }}>{renameError}</p>}
    </section>}
    <div style={{ borderTop: '1px solid #e0ddd1', marginTop: 20, paddingTop: 18 }}>
      <div className="section-head" style={{ margin: '0 0 10px' }}><h2 style={{ fontSize: 17 }}>Art & framing</h2><span className="row-sub">Changes apply to this card only</span></div>
      {card.category === 'Fusion' && <section className="notice" style={{ display: 'grid', gap: 9, marginBottom: 14 }} data-testid="panel-cloudflare-art-retries">
        <div><strong>Cloudflare artwork retries</strong><div className="row-sub">Use a paid retry credit to make a fresh image for this Fusion. Failed generations return the credit.</div></div>
        <div className="row-sub" role="status" data-testid="text-artwork-retry-balance">
          {retryCredits === null ? 'Checking retry credits…' : `${retryCredits} artwork ${retryCredits === 1 ? 'retry' : 'retries'} available`}
        </div>
        {retryError && <p className="row-sub" role="alert" style={{ color: '#a12828' }}>{retryError}</p>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="btn" type="button" onClick={() => void generateRetryArt()}
            disabled={retryBusy || retryCredits === null || retryCredits < 1} data-testid="button-generate-artwork-retry">
            <Sparkles size={15} />{retryBusy ? 'Generating…' : 'Generate fresh artwork'}
          </button>
          {retryCredits === 0 && <Link href="/paid-store" className="btn secondary">Get retry credits · $1</Link>}
        </div>
        {retryBusy && <FusionArtworkProgress
          message={`Generating fresh artwork for ${card.name}. The image will update here when it is ready.`}
          testId="progress-artwork-retry"
        />}
      </section>}
      {canCropCloudflareArt && <div style={{ display: 'grid', gap: 7, marginBottom: 12 }}>
        {canCropCloudflareArt
          ? <PersonalFusionArtCropper
              name={card.name}
              sharedImagePath={`shared:${card.shared_image_path}`}
              disabled={busy}
              testId={`button-crop-cloudflare-art-${card.id}`}
              onSave={async cropped => {
                setBusy(true);
                try {
                  await savePersonalCloudflareFusionCrop(card, cropped);
                  notify('Your private Cloudflare art crop is saved to this card.', 'success');
                  refresh();
                } catch (error) { notify(messageOf(error), 'error'); }
                finally { setBusy(false); }
              }}
            />
          : <p className="row-sub">Remove this card’s personal artwork first to crop its shared Cloudflare original.</p>}
        <p className="row-sub">The shared founder artwork stays unchanged; your crop is private to this card.</p>
      </div>}
      <Field label="Upload JPG/JPEG, PNG, or WebP · up to 8 MB"><input id="art-file" className="input" type="file" accept={FUSION_ART_ACCEPT} disabled={busy} onChange={(e) => void upload(e.target.files?.[0])} data-testid="input-card-art" /></Field>
      {(preview || image) && <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 15 }}>
        <Field label={`Horizontal framing · ${cropX}%`}><input type="range" min="0" max="100" value={cropX} onChange={(e) => setCropX(Number(e.target.value))} aria-label="Horizontal crop position" /></Field>
        <Field label={`Vertical framing · ${cropY}%`}><input type="range" min="0" max="100" value={cropY} onChange={(e) => setCropY(Number(e.target.value))} aria-label="Vertical crop position" /></Field>
      </div>}
      {(preview || image) && <Field label={`Art zoom · ${Math.round(cropZoom * 100)}%`}>
        <input type="range" min="1" max="2.5" step="0.05" value={cropZoom} onChange={(e) => setCropZoom(Number(e.target.value))} aria-label="Artwork zoom" data-testid="input-card-art-zoom" />
      </Field>}
    </div>
    <CardDiscoveryPanel card={card} refresh={refresh} notify={notify} />
    <CardGradingPanel card={card} refresh={refresh} notify={notify} compact />
    {onCustomize && <button className="btn secondary" style={{ width: '100%', marginTop: 16 }} onClick={onCustomize} data-testid="button-card-customize"><Palette size={15} />Customize borders, stickers &amp; name color</button>}
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginTop: 16 }}><button className="btn ghost" onClick={() => void removeArt()} disabled={busy || !card.image_path} data-testid="button-remove-card-art"><Trash2 size={15} />Remove art</button><div style={{ display: 'flex', gap: 9 }}><button className="btn secondary" onClick={close}>Close</button><button className="btn" onClick={() => void saveArt()} disabled={busy} data-testid="button-save-card-art">{busy ? 'Saving…' : 'Save art & framing'}<Check size={15} /></button></div></div>
  </div></div>, document.body);
}

function FusionArtworkProgress({
  message,
  testId,
  label = 'Generating fusion artwork',
  helperText = 'Generation can take up to two minutes.',
}: {
  message: string;
  testId: string;
  label?: string;
  helperText?: string;
}) {
  return (
    <div className="fusion-art-progress-status" role="status" data-testid={testId}>
      <strong>{message}</strong>
      <div
        className="fusion-art-progress-track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuetext={label === 'Generating fusion artwork'
          ? 'Artwork generation is in progress'
          : 'Fusion creation is in progress'}
      >
        <span className="fusion-art-progress-indicator" />
      </div>
      <small>{helperText}</small>
    </div>
  );
}

const FUSION_ARTWORK_RECOVERY_DISMISSALS_KEY = 'bf:fusion-artwork-recovery-dismissed';
function readFusionArtworkRecoveryDismissals(userId: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(`${FUSION_ARTWORK_RECOVERY_DISMISSALS_KEY}:${userId}`) ?? '[]');
    return Array.isArray(parsed) ? [...new Set(parsed.filter((id): id is string => typeof id === 'string'))] : [];
  } catch {
    return [];
  }
}

function FusionEvolutionAnimation({ ingredients }: { ingredients: CardRecord[] }) {
  const layout = ingredients.length === 2 ? 'has-two' : 'has-three';
  return (
    <div className="fusion-evolution" data-testid="animation-fusion-evolution">
      <div className={`fusion-evolution-field ${layout}`} aria-hidden="true">
        <div className="fusion-evolution-energy" />
        {ingredients.map((card, index) => (
          <div className={`fusion-evolution-ingredient ingredient-${index + 1}`} key={`${card.id}-${index}`}>
            <SpecimenCard item={card} status={`Ingredient ${index + 1}`} testId={`card-fusion-source-${index + 1}`} />
          </div>
        ))}
        <div className="fusion-evolution-core">
          <span className="fusion-evolution-core-mark">BF</span>
          <span className="fusion-evolution-core-caption">CHROMATIC FUSION</span>
        </div>
      </div>
      <p className="fusion-evolution-status" role="status" aria-live="polite">
        The cards are tracing a figure-eight fusion nucleus, then merging…
      </p>
    </div>
  );
}

function FusionRevealIngredient({ card, index }: { card: CardRecord; index: number }) {
  const [image, setImage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const artPath = cardDisplayArtPath(card);

  useEffect(() => {
    let alive = true;
    setImage(null);
    setFailed(false);
    if (artPath) {
      void cardImageUrl(artPath)
        .then(url => { if (alive) setImage(url); })
        .catch(() => { if (alive) setFailed(true); });
    }
    return () => { alive = false; };
  }, [artPath]);

  return (
    <div className="fusion-reveal-ingredient" data-testid={`fusion-reveal-ingredient-${index + 1}`}>
      <div className={`fusion-reveal-ingredient-art ${card.element.toLowerCase()}`}>
        {image && !failed
          ? <img src={image} alt="" loading="lazy" style={{ objectPosition: `${card.crop_x ?? 50}% ${card.crop_y ?? 50}%` }} />
          : <ProceduralArt species={card.species || card.name} seed={card.art_seed} element={card.element} secondary={card.secondary_element} />}
      </div>
      <span>{card.name}</span>
    </div>
  );
}

export function FusionPage({ userId, data, refresh, notify }: { userId: string; data: ViewData; refresh: () => void; notify: (text: string, tone?: 'success' | 'error') => void }) {
  const { seasonal } = useHubAppearance();
  const { state: economy, loading: economyLoading, error: economyError, reload: reloadEconomy } = useEconomy();
  const [first, setFirst] = useState(''); const [second, setSecond] = useState(''); const [third, setThird] = useState('');
  const [name, setName] = useState(''); const [fusedElement, setFusedElement] = useState<ElementType>('Air'); const [secondElement, setSecondElement] = useState<ElementType | ''>('');
  const [thirdElement, setThirdElement] = useState<ElementType | ''>('');
  const [power, setPower] = useState(0); const [mythicUpgrade, setMythicUpgrade] = useState(false);
  const [generateArtWithCloudflare, setGenerateArtWithCloudflare] = useState(true);
  const [artRecoveryDismissalUserId, setArtRecoveryDismissalUserId] = useState(userId);
  const [dismissedArtRecoveryIds, setDismissedArtRecoveryIds] = useState<string[]>(() => readFusionArtworkRecoveryDismissals(userId));
  const [showDismissedArtRecovery, setShowDismissedArtRecovery] = useState(false);
  const [artFile, setArtFile] = useState<File | null>(null);
  const [artPreview, setArtPreview] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [cells, setCells] = useState<number | null>(null); const [cellErr, setCellErr] = useState('');
  const [duplicate, setDuplicate] = useState<FusionRecipeCheck | null>(null);
  const [confirmFusion, setConfirmFusion] = useState(false);
  const [fusionAbilityRequestId, setFusionAbilityRequestId] = useState<string | null>(null);
  const [fusionAbilityOffers, setFusionAbilityOffers] = useState<ComplexFusionAbilityOffer[]>([]);
  const [selectedFusionAbilityId, setSelectedFusionAbilityId] = useState('');
  const [fusionAbilityLoading, setFusionAbilityLoading] = useState(false);
  const [fusionAbilityError, setFusionAbilityError] = useState('');
  const fusionAbilityRequestRef = useRef('');
  const [fusionReveal, setFusionReveal] = useState<CardRecord | null>(null);
  const [fusionRevealArtSource, setFusionRevealArtSource] = useState<'cloudflare' | 'uploaded' | null>(null);
  const [fusionRevealIngredients, setFusionRevealIngredients] = useState<CardRecord[]>([]);
  const [fusionAnimationStage, setFusionAnimationStage] = useState<'animating' | 'revealed'>('revealed');
  const [phase, setPhase] = useState('');
  const [craftError, setCraftError] = useState('');
  const [needsRetry, setNeedsRetry] = useState(false);
  const [randomizingRecipe, setRandomizingRecipe] = useState<{ count: 2 | 3; distinctElements: boolean } | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  useEffect(() => {
    if (!fusionReveal || fusionAnimationStage !== 'animating') return;
    const timer = window.setTimeout(() => setFusionAnimationStage('revealed'), 5200);
    return () => window.clearTimeout(timer);
  }, [fusionReveal?.id, fusionAnimationStage]);
  const [draftError, setDraftError] = useState('');
  useEffect(() => {
    setArtRecoveryDismissalUserId(userId);
    setDismissedArtRecoveryIds(readFusionArtworkRecoveryDismissals(userId));
    setShowDismissedArtRecovery(false);
  }, [userId]);
  const dismissedArtRecoverySet = new Set(artRecoveryDismissalUserId === userId ? dismissedArtRecoveryIds : []);
  const updateArtRecoveryDismissal = (cardId: string, dismissed: boolean) => {
    const current = artRecoveryDismissalUserId === userId
      ? dismissedArtRecoveryIds
      : readFusionArtworkRecoveryDismissals(userId);
    const next = dismissed
      ? [...new Set([...current, cardId])]
      : current.filter(id => id !== cardId);
    try {
      localStorage.setItem(`${FUSION_ARTWORK_RECOVERY_DISMISSALS_KEY}:${userId}`, JSON.stringify(next));
      setArtRecoveryDismissalUserId(userId);
      setDismissedArtRecoveryIds(next);
      notify(dismissed ? 'This fusion will stay without artwork and is hidden from the recovery list.' : 'This fusion is back in the artwork recovery list.', 'success');
    } catch {
      notify('Could not save this artwork recovery choice in browser storage. Check your browser settings and try again.', 'error');
    }
  };
  type PendingFusion = { input: Parameters<typeof createFusionCard>[0]; file: File | null; uploaded: boolean; submitted: boolean; generateArtWithCloudflare?: boolean; artRequestId?: ReturnType<Crypto['randomUUID']> };
  const pendingCraft = useRef<PendingFusion | null>(null);
  const loadedDraftFor = useRef('');
  const detailsLocked = busy || needsRetry || randomizingRecipe !== null;
  const pendingNeedsAiArtwork = Boolean(pendingCraft.current
    && pendingCraft.current.generateArtWithCloudflare !== false
    && !pendingCraft.current.file
    && !pendingCraft.current.input.imagePath
    && !pendingCraft.current.submitted);
  const hasPendingArtworkRecovery = Boolean(needsRetry && pendingCraft.current
    && !pendingCraft.current.file
    && !pendingCraft.current.input.imagePath
    && !pendingCraft.current.submitted);
  const pendingWillCreateWithoutArtwork = Boolean(hasPendingArtworkRecovery
    && pendingCraft.current?.generateArtWithCloudflare === false);
  const crafting = useRef(false);
  useEffect(() => { setDuplicate(null); }, [first, second, third]);
  const loadCells = useCallback(async () => { try { const s = await careState(); setCells(s.fusion_cells); setCellErr(''); } catch (e) { setCellErr(messageOf(e)); } }, []);
  useEffect(() => { void loadCells(); }, [loadCells]);
  const eligibleIngredients = useMemo(() => data.cards.filter(c =>
    isEligibleFusionIngredient(c)
  ), [data.cards]);
  const eligibleElementCount = new Set(eligibleIngredients
    .map(card => card.element?.trim().toLowerCase())
    .filter(Boolean)).size;
  const persistDraft = useCallback(async (
    pendingOverride?: PendingFusion | null,
    artworkPreference = generateArtWithCloudflare,
    artFileOverride: File | null = artFile,
  ) => {
    const pending = pendingOverride === undefined ? pendingCraft.current : pendingOverride;
    const draft: FusionDraft = {
      first, second, third, name, fusedElement, secondElement, thirdElement, mythicUpgrade, generateArtWithCloudflare: artworkPreference,
      power,
      artFile: artFileOverride, artFileName: artFileOverride?.name ?? null, artFileType: artFileOverride?.type ?? null,
      pending: pending ? {
         input: pending.input, generateArtWithCloudflare: pending.generateArtWithCloudflare !== false,
         file: pending.file, fileName: pending.file?.name ?? null,
         fileType: pending.file?.type ?? null, uploaded: pending.uploaded, submitted: pending.submitted,
          artRequestId: pending.artRequestId,
      } : null,
    };
    if (hasFusionDraftContent(draft)) await writeFusionDraft(userId, draft);
    else await clearFusionDraft(userId);
  }, [userId, first, second, third, name, fusedElement, secondElement, thirdElement, mythicUpgrade, generateArtWithCloudflare, power, artFile]);
  useEffect(() => {
    if (!userId || data.loading || data.error || loadedDraftFor.current === userId) return;
    let cancelled = false;
    setDraftReady(false);
    void readFusionDraft(userId).then(saved => {
      if (cancelled) return;
      const eligible = new Set(eligibleIngredients.map(card => card.id));
      pendingCraft.current = null;
      setNeedsRetry(false);
      if (saved) {
        const recovery = recoverFusionDraftIngredients(saved, eligible);
        const restored = recovery.draft;
        setFirst(restored.first);
        setSecond(restored.second);
        setThird(restored.third);
        setName(restored.name);
        setFusedElement((ELEMENTS.includes(restored.fusedElement as ElementType) ? restored.fusedElement : 'Air') as ElementType);
        setSecondElement((ELEMENTS.includes(restored.secondElement as ElementType) ? restored.secondElement : '') as ElementType | '');
        setThirdElement((ELEMENTS.includes(restored.thirdElement as ElementType) ? restored.thirdElement : '') as ElementType | '');
        setMythicUpgrade(restored.mythicUpgrade === true || restored.pending?.input.mythicUpgrade === true);
        setGenerateArtWithCloudflare(restored.pending
          ? restored.pending.generateArtWithCloudflare !== false
          : restored.generateArtWithCloudflare !== false);
        setPower(restored.power);
        const draftImage = restored.artFile ?? restored.pending?.file ?? null;
        if (draftImage) {
          const restoredFile = new File([draftImage], restored.artFileName ?? restored.pending?.fileName ?? 'fusion-art', {
            type: restored.artFileType ?? restored.pending?.fileType ?? draftImage.type,
          });
          setArtFile(restoredFile);
          setArtPreview(URL.createObjectURL(restoredFile));
        }
        if (restored.pending) {
          const file = restored.pending.file
            ? new File([restored.pending.file], restored.pending.fileName ?? 'fusion-art', { type: restored.pending.fileType ?? restored.pending.file.type })
            : null;
          pendingCraft.current = {
            ...restored.pending,
            generateArtWithCloudflare: restored.pending.generateArtWithCloudflare !== false,
            file,
            artRequestId: restored.pending.artRequestId ?? crypto.randomUUID(),
          };
          setNeedsRetry(true);
          setCraftError(recovery.pendingNeedsSafeReplay
            ? 'This saved request includes an ingredient that can no longer be used. Retry only to recover an already-saved result; if it was not saved, the server will reject it without spending more materials.'
            : restored.pending.submitted
            ? 'A fusion save was interrupted. Retry to recover the same request safely.'
            : restored.pending.generateArtWithCloudflare !== false && !restored.pending.file && !restored.pending.input.imagePath
               ? 'AI artwork is still needed. Your fusion has not been created and no materials were spent. Retry when you are ready.'
               : 'A fusion request was interrupted before completion. Retry to continue the saved request.');
        } else if (recovery.clearedUnsubmittedPending) {
          setCraftError('An unsent saved request used an ingredient that can no longer be used. It was removed without spending cards or materials; your other draft details were kept.');
        } else if (recovery.removedIneligibleSelection) {
          setCraftError('Fusion cards can no longer be used as ingredients. They were removed from this draft; no cards or materials were spent.');
        } else {
          setCraftError('');
        }
        if (recovery.clearedUnsubmittedPending && saved.pending?.input.imagePath) {
          void removePersonalArtworkIfUnreferenced(saved.pending.input.imagePath, userId)
            .catch(error => console.warn('Could not clean up artwork from an unsent Fusion draft.', error));
        }
      } else {
        setCraftError('');
      }
      loadedDraftFor.current = userId;
      setDraftError('');
      setDraftReady(true);
    }).catch(error => {
      if (!cancelled) setDraftError(`Could not restore the saved Fusion Lab draft: ${messageOf(error)}`);
    });
    return () => { cancelled = true; };
  }, [userId, data.loading, data.error, eligibleIngredients]);
  useEffect(() => {
    if (!draftReady) return;
    void persistDraft().then(() => setDraftError('')).catch(error => setDraftError(`Could not save the Fusion Lab draft: ${messageOf(error)}`));
  }, [draftReady, persistDraft]);
  useEffect(() => {
    if (!draftReady || busy || needsRetry) return;
    const eligible = new Set(eligibleIngredients.map(c => c.id));
    setFirst(id => eligible.has(id) ? id : '');
    setSecond(id => eligible.has(id) ? id : '');
    setThird(id => eligible.has(id) ? id : '');
  }, [eligibleIngredients, busy, needsRetry]);
  const ingredients = [first, second, third].filter(Boolean).map((id) => data.cards.find((card) => card.id === id)).filter((card): card is CardRecord => Boolean(card));
  const prepareFusionConfirmation = async () => {
    if (ingredients.length < 2 || ingredients.length > 3 || busy || !draftReady) return;
    const requestId = crypto.randomUUID();
    fusionAbilityRequestRef.current = requestId;
    setFusionAbilityRequestId(requestId);
    setFusionAbilityOffers([]);
    setSelectedFusionAbilityId('');
    setFusionAbilityError('');
    setConfirmFusion(true);
    setFusionAbilityLoading(true);
    try {
      const offers = await getComplexFusionAbilityOffers(requestId, ingredients.map(card => card.id));
      if (fusionAbilityRequestRef.current !== requestId) return;
      if (!offers.length) throw new Error('No ability choices were returned for these ingredients.');
      setFusionAbilityOffers(offers);
      setSelectedFusionAbilityId(offers[0].ability_id);
    } catch (error) {
      if (fusionAbilityRequestRef.current === requestId) {
        setFusionAbilityError(messageOf(error));
      }
    } finally {
      if (fusionAbilityRequestRef.current === requestId) setFusionAbilityLoading(false);
    }
  };
  const availableElements = fusionIngredientElements(ingredients);
  const elementPoolKey = availableElements.join(',');
  useEffect(() => {
    if (!draftReady || detailsLocked || !ingredients.length) return;
    const value = normalizeFusionElements({ element: fusedElement, secondaryElement: secondElement, tertiaryElement: thirdElement }, availableElements, ingredients.length);
    if (value.element !== fusedElement) setFusedElement(value.element);
    if (value.secondaryElement !== secondElement) setSecondElement(value.secondaryElement);
    if (value.tertiaryElement !== thirdElement) setThirdElement(value.tertiaryElement);
  }, [draftReady, detailsLocked, elementPoolKey, ingredients.length, fusedElement, secondElement, thirdElement]);
  const specialReady = ingredients.length <= 3;
  const rarityOdds = fusionRarityOdds(ingredients.map(card => card.rarity));
  const displayedRarityOdds = mythicUpgrade && ingredients.length >= 2
    ? [{ rarity: 'mythical' as const, percentage: 100 }]
    : rarityOdds;
  const walletBalance = economy?.balance ?? null;
   const walletBalanceVerified = !economyLoading && !economyError && walletBalance !== null;
  const pricingIngredientCount = needsRetry && pendingCraft.current?.input.parents.length
    ? pendingCraft.current.input.parents.length
    : ingredients.length;
  const pricedIngredientCount = Math.max(2, pricingIngredientCount);
  const baseFusionCoinCost = pricedIngredientCount * 1000;
  const mythicUpgradeFee = pricingIngredientCount === 3 ? 10000 : 5000;
  const mythicUpgradeTotalCost = baseFusionCoinCost + mythicUpgradeFee;
  const totalFusionCoinCost = baseFusionCoinCost + (mythicUpgrade && pricingIngredientCount >= 2 ? mythicUpgradeFee : 0);
   const mythicUpgradeUnavailable = walletBalanceVerified && walletBalance < mythicUpgradeTotalCost;
  useEffect(() => () => { if (artPreview) URL.revokeObjectURL(artPreview); }, [artPreview]);
  const revealCardId = fusionReveal?.id ?? null;
  const revealHasSharedCloudflareArt = Boolean(fusionReveal?.shared_image_path?.startsWith('fusion-founders/'));
  const revealHasPersonalUpload = Boolean(fusionReveal?.image_path?.startsWith(
    `${fusionReveal.owner_id}/${fusionReveal.id}/personal-uploads/`,
  ));
  useEffect(() => {
    if (!revealCardId || fusionRevealArtSource !== 'cloudflare' || revealHasSharedCloudflareArt || revealHasPersonalUpload) return;
    let active = true;
    let timer: number | undefined;
    let attempts = 0;
    const checkForSharedArt = async () => {
      attempts++;
      try {
        const { data: latest, error } = await requireDb().from('cards')
          .select('image_path,shared_image_path')
          .eq('id', revealCardId).eq('owner_id', userId).maybeSingle();
        if (error) throw error;
        if (latest?.shared_image_path?.startsWith('fusion-founders/')) {
          setFusionReveal(current => {
            if (current?.id !== revealCardId) return current;
            const hasPrivateUpload = current.image_path?.startsWith(
              `${current.owner_id}/${current.id}/personal-uploads/`,
            );
            return {
              ...current,
              image_path: hasPrivateUpload ? current.image_path : latest.image_path,
              shared_image_path: latest.shared_image_path,
            };
          });
          refresh();
          return;
        }
      } catch {
        // Keep checking while the background artwork-sharing worker is processing.
      }
      if (active && attempts < 30) timer = window.setTimeout(() => void checkForSharedArt(), 2000);
    };
    void checkForSharedArt();
    return () => { active = false; if (timer !== undefined) window.clearTimeout(timer); };
  }, [revealCardId, revealHasSharedCloudflareArt, revealHasPersonalUpload, fusionRevealArtSource, refresh, userId]);
  const applyArt = (file: File) => {
    setArtFile(file); setArtPreview(URL.createObjectURL(file));
  };
  const discardUploadedArt = async () => {
    const pending = pendingCraft.current;
    const canSwitchPendingRequest = Boolean(needsRetry && pending?.file && !pending.submitted);
    if (!artFile || (detailsLocked && !canSwitchPendingRequest)) return;

    const oldUploadPath = canSwitchPendingRequest ? pending?.input.imagePath ?? null : null;
    setBusy(true);
    setCraftError('');
    try {
      if (canSwitchPendingRequest && pending) {
        const next: PendingFusion = {
          ...pending,
          file: null,
          uploaded: false,
          submitted: false,
          generateArtWithCloudflare: true,
          input: { ...pending.input, imagePath: null },
        };
        await persistDraft(next, true, null);
        pendingCraft.current = next;
        setNeedsRetry(true);
      } else {
        await persistDraft(null, true, null);
      }
      setArtFile(null);
      setArtPreview(null);
      setGenerateArtWithCloudflare(true);
      setDraftError('');

      let cleanupFailed = false;
      if (oldUploadPath) {
        try { await removePersonalArtworkIfUnreferenced(oldUploadPath, userId); }
        catch (cleanupError) {
          cleanupFailed = true;
          console.warn('Could not clean up discarded fusion artwork.', cleanupError);
        }
      }
      notify(
        cleanupFailed
          ? 'Uploaded art was removed from your fusion draft and Cloudflare generation is selected. An unused uploaded file could not be cleaned up.'
          : canSwitchPendingRequest
            ? 'Uploaded art was removed from your saved request. Retry will generate Cloudflare artwork instead; no fusion materials have been spent.'
            : 'Uploaded art was removed. Cloudflare generation will be used when you create this fusion.',
        cleanupFailed ? 'error' : 'success',
      );
    } catch (error) {
      setDraftError(`Could not update your saved Fusion Lab draft: ${messageOf(error)}`);
    } finally {
      setBusy(false);
    }
  };
  const autoFill = () => {
    const details = automaticFusionDetails(ingredients);
    setName(details.name); setPower(details.power); setFusedElement(details.element);
    setSecondElement(details.secondaryElement ?? ''); setThirdElement(details.tertiaryElement ?? ''); setCraftError('');
  };
  const randomizeUndiscoveredRecipe = async (count: 2 | 3, distinctElements = false) => {
    if (!draftReady || detailsLocked || eligibleIngredients.length < count || (distinctElements && eligibleElementCount < count)) return;
    setRandomizingRecipe({ count, distinctElements });
    setCraftError('');
    setDuplicate(null);
    try {
      const parentIds = await findRandomUndiscoveredRecipe(eligibleIngredients, count, checkFusionRecipe, distinctElements);
      if (!parentIds) {
        const size = count === 2 ? 'pair' : 'trio';
        const constraint = distinctElements ? ` using ${count} different primary elements` : '';
        notify(`No undiscovered ${size}${constraint} was found in the recipes checked. Your current selections were left unchanged; try again or choose another recipe option.`, 'error');
        return;
      }
      setFirst(parentIds[0]);
      setSecond(parentIds[1]);
      setThird(parentIds[2] ?? '');
      setMythicUpgrade(false);
      setDuplicate(null);
      notify(`Random ${count === 2 ? 'pair' : 'trio'}${distinctElements ? ` with ${count} different primary elements` : ''} selected. The recipe was undiscovered when checked; nothing is spent until you review and confirm the fusion.`, 'success');
    } catch (error) {
      const message = `Could not check for a random undiscovered recipe: ${messageOf(error)}`;
      setCraftError(message);
      notify(message, 'error');
    } finally {
      setRandomizingRecipe(null);
    }
  };
  const updatePendingArtworkRecoveryChoice = async (generate: boolean) => {
    const current = pendingCraft.current;
    if (!hasPendingArtworkRecovery || !current || busy) return;
    const next = { ...current, generateArtWithCloudflare: generate };
    setBusy(true);
    setCraftError('');
    try {
      await persistDraft(next, generate);
      pendingCraft.current = next;
      setGenerateArtWithCloudflare(generate);
      notify(generate
        ? 'Artwork generation is enabled for this saved fusion request. Retry when you are ready.'
        : 'Artwork is skipped for this saved fusion. Choose “Create fusion without artwork” below to finish it.', 'success');
    } catch (error) {
      const message = `Could not save the artwork recovery choice: ${messageOf(error)}`;
      setCraftError(message);
      notify(message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const craft = async (confirmedDuplicate = false) => {
    if (crafting.current) return;
    const resuming = needsRetry ? pendingCraft.current : null;
    if (!draftReady || draftError) return;
    const eligibleIds = new Set(eligibleIngredients.map(card => card.id));
    const staleUnsubmittedPending = Boolean(resuming && !resuming.submitted && (
      resuming.input.parents.some(parentId => !eligibleIds.has(parentId))
      || new Set(resuming.input.parents).size !== resuming.input.parents.length
    ));
    if (resuming && staleUnsubmittedPending) {
      const recovery = recoverFusionDraftIngredients({
        first, second, third, name, fusedElement, secondElement, thirdElement,
        mythicUpgrade, generateArtWithCloudflare, power,
        artFile: artFile ?? resuming.file,
        artFileName: artFile?.name ?? resuming.file?.name ?? null,
        artFileType: artFile?.type ?? resuming.file?.type ?? null,
        pending: {
          ...resuming,
          fileName: resuming.file?.name ?? null,
          fileType: resuming.file?.type ?? null,
        },
      }, eligibleIds);
      const message = 'This unsent request included an ingredient that is no longer eligible. It was cleared without spending cards or materials; the rest of your draft was saved.';
      pendingCraft.current = null;
      setNeedsRetry(false);
      setFirst(recovery.draft.first);
      setSecond(recovery.draft.second);
      setThird(recovery.draft.third);
      const restoredFile = recovery.draft.artFile
        ? new File([recovery.draft.artFile], recovery.draft.artFileName ?? 'fusion-art', {
          type: recovery.draft.artFileType ?? recovery.draft.artFile.type,
        })
        : null;
      setArtFile(restoredFile);
      setArtPreview(restoredFile ? URL.createObjectURL(restoredFile) : '');
      setCraftError(message);
      try {
        await writeFusionDraft(userId, { ...recovery.draft, pending: null });
      } catch (error) {
        setDraftError(`Could not save the recovered Fusion Lab draft: ${messageOf(error)}`);
        return;
      }
      if (resuming.input.imagePath) {
        void removePersonalArtworkIfUnreferenced(resuming.input.imagePath, userId)
          .catch(error => console.warn('Could not clean up artwork from an unsent Fusion request.', error));
      }
      return;
    }
    if (!resuming && (ingredients.length < 2 || ingredients.length > 3 || !specialReady || !name.trim() || !cells)) return;
    if (!resuming && (!fusionAbilityRequestId || !selectedFusionAbilityId)) {
      notify('Load and select one of the offered Complex Mode abilities before creating the fusion.', 'error');
      return;
    }
    if (!resuming && mythicUpgrade && (ingredients.length < 2 || ingredients.length > 3 || mythicUpgradeUnavailable)) {
      notify(mythicUpgradeUnavailable
        ? `The Mythic upgrade needs a loaded wallet with at least ${mythicUpgradeTotalCost.toLocaleString()} coins (${baseFusionCoinCost.toLocaleString()} fusion fee plus the ${mythicUpgradeFee.toLocaleString()}-coin upgrade).`
        : 'The Mythic upgrade is available for two- or three-ingredient fusions.', 'error'); return;
    }
    const requestIngredientCount = resuming?.input.parents.length ?? ingredients.length;
    const requestHasMythicUpgrade = resuming ? Boolean(resuming.input.mythicUpgrade) : mythicUpgrade;
    const requestMythicUpgradeFee = requestIngredientCount === 3 ? 10000 : 5000;
    const requestCoinCost = requestIngredientCount * 1000 + (requestHasMythicUpgrade ? requestMythicUpgradeFee : 0);
    if (!resuming?.submitted) {
       // This is only a fast client-side warning. The transactional fusion RPC
       // remains authoritative and checks/deducts coins atomically, so a slow
       // full economy snapshot cannot block an otherwise valid fusion.
       if (walletBalanceVerified && walletBalance < requestCoinCost) {
        notify(`This fusion costs ${requestCoinCost.toLocaleString()} coins (${requestIngredientCount} ingredients at 1,000 each${requestHasMythicUpgrade ? ` plus the ${requestMythicUpgradeFee.toLocaleString()}-coin Mythic upgrade` : ''}). Your balance is ${walletBalance.toLocaleString()}.`, 'error');
        return;
      }
    }
    if (!resuming && !validFusionElements({ element: fusedElement, secondaryElement: secondElement, tertiaryElement: thirdElement }, availableElements, ingredients.length)) {
      notify('Choose distinct elements found in your ingredients. A third element needs three ingredients.', 'error'); return;
    }
    const short = ingredients.find((c) => (c.copies ?? 1) < 2);
    if (!resuming && short) { notify(`${short.name} has no spare copy. Fusion consumes 1 copy of each parent and keeps your last one.`, 'error'); refresh(); return; }
    crafting.current = true;
    setBusy(true);
    setCraftError('');
    let requestSubmitted = false;
    let saveConfirmed = false;
    try {
      // Check globally before uploading art or spending a cell. Failure never
      // silently falls through to a purchase.
      if (!resuming) {
        setPhase('Checking recipe…');
        const check = await checkFusionRecipe(ingredients.map(card => card.id));
        if (check.exists && !confirmedDuplicate) { setDuplicate(check); return; }
        setDuplicate(null);
        if (fusionAbilityRequestId !== fusionAbilityRequestRef.current) {
          throw new Error('Your saved ability choices no longer match this fusion. Close the confirmation and reopen it.');
        }
        const ownerId = ingredients[0].owner_id;
        setPhase(artFile ? 'Preparing photo…' : 'Creating fusion…');
        const file = artFile ? await prepareFusionArt(artFile) : null;
        const ext = file?.type === 'image/jpeg' ? 'jpg' : file?.type.split('/')[1];
        pendingCraft.current = {
          file, uploaded: false, submitted: false, generateArtWithCloudflare,
          artRequestId: crypto.randomUUID(), input: {
          name: name.trim(), element: fusedElement,
          secondaryElement: secondElement && secondElement !== fusedElement ? secondElement : null,
          tertiaryElement: thirdElement || null,
           mythicUpgrade: ingredients.length >= 2 && mythicUpgrade,
          power, parents: ingredients.map((card) => card.id),
          imagePath: file ? `${ownerId}/fusions/${crypto.randomUUID()}.${ext}` : null,
          confirmedDuplicate, requestId: fusionAbilityRequestId!,
          complexAbilityId: selectedFusionAbilityId,
        } };
        await persistDraft();
      }
      const pending = pendingCraft.current!;
      if (!pending.input.complexAbilityId) {
        setPhase('Restoring ability choices…');
        const offers = await getComplexFusionAbilityOffers(
          pending.input.requestId,
          pending.input.parents,
        );
        if (!offers.length) throw new Error('The saved fusion request has no available ability choice.');
        pending.input.complexAbilityId = offers[0].ability_id;
        await persistDraft(pending);
      }
      pending.artRequestId ??= crypto.randomUUID();
      if (pending.generateArtWithCloudflare !== false && !pending.file && !pending.input.imagePath) {
        await persistDraft(pending);
        setPhase('Generating artwork… (up to 2 min)');
        const artwork = await requestGeneratedFusionArt(pending.input.parents, pending.artRequestId);
        pending.input.imagePath = artwork.imagePath;
        await persistDraft(pending);
      }
      if (pending.file && !pending.uploaded) {
        setPhase('Uploading photo…');
        await uploadFusionArt(pending.input.imagePath!, pending.file, attempt => setPhase(`Retrying photo upload · ${attempt}/2…`));
        pending.uploaded = true;
        await persistDraft();
      }
      setPhase('Saving fusion…');
      const submittedPending = { ...pending, submitted: true };
      await persistDraft(submittedPending);
      pending.submitted = true;
      requestSubmitted = true;
      const created = await createFusionCard(pending.input);
      saveConfirmed = true;
      if (pending.input.imagePath) {
        const createdCardId = typeof created.card?.id === 'string' ? created.card.id : '';
        if (!createdCardId) throw new Error('The fusion was saved, but its artwork attachment could not be verified. Your recovery request is kept.');
        let attachedPath = typeof created.card?.image_path === 'string' ? created.card.image_path : null;
        if (attachedPath !== pending.input.imagePath) {
          const { data: savedCard, error: readError } = await requireDb().from('cards')
            .select('image_path').eq('id', createdCardId).eq('owner_id', userId).maybeSingle();
          if (readError) throw readError;
          attachedPath = savedCard?.image_path ?? null;
        }
        if (!attachedPath) {
          const { data: attachedCard, error: attachError } = await requireDb().from('cards')
            .update({ image_path: pending.input.imagePath })
            .eq('id', createdCardId).eq('owner_id', userId).is('image_path', null)
            .select('image_path').maybeSingle();
          if (attachError) throw attachError;
          attachedPath = attachedCard?.image_path ?? null;
        }
        if (attachedPath !== pending.input.imagePath) {
          throw new Error('The fusion was saved, but its artwork did not attach. Your recovery request is kept so you can retry safely.');
        }
      }
      const uploadedArtUsed = Boolean(pending.file || pending.uploaded);
      const revealImagePath = pending.input.imagePath;
      const showFusionReveal = Boolean(revealImagePath && (uploadedArtUsed || pending.generateArtWithCloudflare !== false));
      const revealSource = uploadedArtUsed ? 'uploaded' : 'cloudflare';
      let revealCard: CardRecord | null = null;
      if (showFusionReveal && revealImagePath) {
        const saved = created.card;
        const copies = Number(saved.copies);
        const cropX = Number(saved.crop_x);
        const cropY = Number(saved.crop_y);
        revealCard = {
          id: String(saved.id),
          owner_id: userId,
          name: typeof saved.name === 'string' ? saved.name : pending.input.name,
          image_path: revealImagePath,
          element: pending.input.element as ElementType,
          secondary_element: pending.input.secondaryElement as ElementType | null,
          tertiary_element: pending.input.tertiaryElement as ElementType | null,
          fusion_bonus: typeof saved.fusion_bonus === 'number' ? saved.fusion_bonus : null,
          power: pending.input.power,
          category: 'Fusion',
          description: typeof saved.description === 'string' ? saved.description : null,
          recipe: saved.recipe ?? { parents: pending.input.parents },
          copies: Number.isFinite(copies) && copies > 0 ? copies : 1,
          crop_x: Number.isFinite(cropX) ? cropX : 50,
          crop_y: Number.isFinite(cropY) ? cropY : 50,
          created_at: typeof saved.created_at === 'string' ? saved.created_at : new Date().toISOString(),
          rarity: normalizeRarity(typeof saved.rarity === 'string' ? saved.rarity : 'common'),
          complex_ability_id: typeof saved.complex_ability_id === 'string' ? saved.complex_ability_id : pending.input.complexAbilityId,
          discovery_identity: typeof saved.discovery_identity === 'string' ? saved.discovery_identity : null,
          shared_image_path: typeof saved.shared_image_path === 'string' ? saved.shared_image_path : null,
        };
      }
      if (pending.file || pending.uploaded) {
        const identity = typeof created.card?.discovery_identity === 'string' ? created.card.discovery_identity : '';
        if (!identity) throw new Error('Fusion saved, but its artwork approval request needs a retry because the fusion identity was missing.');
        setPhase('Publishing artwork or sending it for review…');
        let artwork = pending.file;
        if (!artwork) {
          const imagePath = pending.input.imagePath;
          if (!imagePath) throw new Error('Fusion saved, but its uploaded artwork path is missing. Retry to recover the approval request.');
          const { data, error } = await requireDb().storage.from('card-art').download(imagePath);
          if (error || !data) throw error ?? new Error('Your uploaded fusion art could not be restored for review.');
          artwork = new File([data], 'fusion-art', { type: data.type || 'image/webp' });
        }
        const artworkResult = await submitDiscoveryArt(identity, await cropDiscoveryArt(artwork), pending.artRequestId);
        if (artworkResult.kind === 'published') {
          notify(`Shared artwork for ${pending.input.name} is now public.`, 'success');
        }
      }
      try { await clearFusionDraft(userId); }
      catch (clearError) {
        setNeedsRetry(true);
        const message = `Fusion saved, but the saved draft could not be cleared. Please try again or discard the draft. ${messageOf(clearError)}`;
        setCraftError(message); notify(message, 'error'); refresh(); void loadCells(); void reloadEconomy();
        return;
      }
      if (revealCard) {
        setFusionRevealArtSource(revealSource);
        setFusionRevealIngredients(ingredients.slice());
        setFusionAnimationStage(
          ingredients.length >= 2 && document.documentElement.dataset.motionEffects !== 'reduced'
            ? 'animating'
            : 'revealed',
        );
        setFusionReveal(revealCard);
      }
      const createdRarity = typeof created.card?.rarity === 'string' ? normalizeRarity(created.card.rarity) : null;
      const createdFusionBonus = typeof created.card?.fusion_bonus === 'number'
        && Number.isInteger(created.card.fusion_bonus)
        && created.card.fusion_bonus >= 1
        && created.card.fusion_bonus <= 6
        ? created.card.fusion_bonus
        : null;
      if (!showFusionReveal) {
        const coinReceipt = typeof created.coins_spent === 'number' ? ` ${created.coins_spent.toLocaleString()} coins spent.` : '';
        const abilityName = COMPLEX_ABILITIES.find(ability => ability.id === pending.input.complexAbilityId)?.name;
        notify(`${pending.input.name} has entered your collection${createdRarity ? ` as a ${RARITY_LABEL[createdRarity]} fusion` : ''}.${abilityName ? ` Complex Mode ability: ${abilityName}.` : ''}${createdFusionBonus != null ? ` Complex Mode Fusion Bonus: +${createdFusionBonus}.` : ''}${coinReceipt} +${created.account_xp} Account XP${pending.file || pending.uploaded ? '. Artwork sent for admin approval and stays private until approved.' : ''}`, 'success');
      }
      pendingCraft.current = null; setNeedsRetry(false);
      fusionAbilityRequestRef.current = '';
      setFusionAbilityRequestId(null);
      setFusionAbilityOffers([]);
      setSelectedFusionAbilityId('');
      setFusionAbilityError('');
      setFirst(''); setSecond(''); setThird(''); setName(''); setFusedElement('Air'); setPower(0); setSecondElement(''); setThirdElement(''); setMythicUpgrade(false); setGenerateArtWithCloudflare(true); setArtFile(null); setArtPreview(null); refresh(); void loadCells(); void reloadEconomy();
    } catch (e) {
      const pending = pendingCraft.current;
      if (saveConfirmed) {
        const message = `Your fusion was saved. You can safely retry or discard this saved draft; retrying will not charge you twice. ${messageOf(e)}`;
        setNeedsRetry(true); setCraftError(message); notify(message, 'error'); refresh(); void loadCells(); void reloadEconomy();
        return;
      }
      if (isFusionNetworkError(e)) {
        if (pending) setNeedsRetry(true);
        void loadCells(); void reloadEconomy();
        const needsArtwork = Boolean(pending && pending.generateArtWithCloudflare !== false && !pending.file && !pending.input.imagePath && !pending.submitted);
        const artworkTimedOut = /timed? ?out|took too long/i.test(messageOf(e));
        const error = needsArtwork
          ? artworkTimedOut
            ? 'Artwork request timed out. Your fusion has not been created, and no ingredients, Fusion Cell, or coins were spent. Your request is saved; retry it when you are ready.'
            : 'Cloudflare could not finish the artwork. Your fusion has not been created, and no ingredients, Fusion Cell, or coins were spent. Your request is saved; retry it when you are ready.'
          : pending?.submitted
          ? 'Connection interrupted while saving. Your fusion may already be saved. Tap Retry fusion to recover the same request safely without spending materials twice.'
          : 'Connection interrupted while checking the recipe or uploading the photo. No fusion materials have been spent. Your draft is kept; tap the create/retry button to try again.';
        setCraftError(error); notify(error, 'error');
        return;
      }
      if (pending && !requestSubmitted) {
        setNeedsRetry(true);
        const needsArtwork = pending.generateArtWithCloudflare !== false && !pending.file && !pending.input.imagePath;
        const error = needsArtwork
          ? `Artwork could not be generated, so the fusion was not created. No ingredients, Fusion Cell, or coins were spent. Your request is saved; retry it when you are ready. ${messageOf(e)}`
          : `The request is still saved and no fusion was submitted. Fix the issue, then retry without losing this draft. ${messageOf(e)}`;
        setCraftError(error); notify(error, 'error');
        return;
      }
      pendingCraft.current = null; setNeedsRetry(false);
      void loadCells(); void reloadEconomy();
      try {
        await writeFusionDraft(userId, {
          first, second, third, name, fusedElement, secondElement, thirdElement, mythicUpgrade, generateArtWithCloudflare, power,
          artFile, artFileName: artFile?.name ?? null, artFileType: artFile?.type ?? null,
          pending: null,
        });
      } catch (draftSaveError) {
        setDraftError(`Could not clear the rejected request from the saved draft: ${messageOf(draftSaveError)}`);
      }
      if (pending?.input.imagePath) {
        // Only clean up after a definite rejection, never after an uncertain network response.
        try {
          const { error } = await requireDb().storage.from('card-art').remove([pending.input.imagePath]);
          if (error) console.warn('Could not clean up rejected fusion upload.', error);
        } catch (cleanupError) { console.warn('Could not clean up rejected fusion upload.', cleanupError); }
      }
      if (messageOf(e).includes('FUSION_ALREADY_CREATED')) {
        // Another player may have made it between preflight and insert. The
        // server rejected the insert before charging; ask for consent now.
        try { setDuplicate(await checkFusionRecipe(ingredients.map(card => card.id))); }
        catch (checkError) { notify(messageOf(checkError), 'error'); }
      } else { setCraftError(messageOf(e)); notify(messageOf(e), 'error'); }
    }
    finally { crafting.current = false; setBusy(false); setPhase(''); }
  };
  const discardDraft = async () => {
    if (!window.confirm('Discard this Fusion Lab draft and its saved photo?')) return;
    try {
      const pendingArtPath = pendingCraft.current?.input.imagePath ?? null;
      await clearFusionDraft(userId);
      if (pendingArtPath) {
        try { await removePersonalArtworkIfUnreferenced(pendingArtPath, userId); }
        catch (cleanupError) { console.warn('Could not clean up discarded Fusion Lab artwork.', cleanupError); }
      }
      pendingCraft.current = null; setNeedsRetry(false); setCraftError(''); setDraftError('');
      setFirst(''); setSecond(''); setThird(''); setName(''); setFusedElement('Air'); setSecondElement(''); setThirdElement(''); setMythicUpgrade(false); setGenerateArtWithCloudflare(true); setPower(0);
      setArtFile(null); setArtPreview(null);
    } catch (error) { setDraftError(`Could not discard the saved draft: ${messageOf(error)}`); }
  };
  const shortSel = ingredients.find((c) => (c.copies ?? 1) < 2);
  const missingArtFusions = useMemo(() => findMissingFusionArtwork(data.cards), [data.cards]);
  const dismissedMissingArtCount = missingArtFusions.filter(({ card }) => dismissedArtRecoverySet.has(card.id)).length;
  const visibleMissingArtFusions = missingArtFusions.filter(({ card }) => showDismissedArtRecovery || !dismissedArtRecoverySet.has(card.id));
  const [repairingArtCardId, setRepairingArtCardId] = useState<string | null>(null);
  const [generatedRecoveryArtCardId, setGeneratedRecoveryArtCardId] = useState<string | null>(null);
  const [generatedRecoveryPreview, setGeneratedRecoveryPreview] = useState<CardRecord | null>(null);
  const retryExistingFusionArtwork = async (card: CardRecord, parentIds: string[]) => {
    setRepairingArtCardId(card.id);
    setGeneratedRecoveryArtCardId(null);
    try {
      const artwork = await requestGeneratedFusionArt(parentIds, card.id);
      const { data: updated, error } = await requireDb().from('cards').update({ image_path: artwork.imagePath })
        .eq('id', card.id).eq('owner_id', userId).is('image_path', null).select('id').maybeSingle();
      if (error) throw error;
      let savedImagePath = artwork.imagePath;
      if (!updated) {
        const { data: latest, error: lookupError } = await requireDb().from('cards')
          .select('image_path').eq('id', card.id).eq('owner_id', userId).maybeSingle();
        if (lookupError) throw lookupError;
        if (!latest?.image_path) throw new Error('Artwork was generated, but this fusion could not be updated. Try again.');
        savedImagePath = latest.image_path;
        if (savedImagePath !== artwork.imagePath) {
          try { await removePersonalArtworkIfUnreferenced(artwork.imagePath, userId); }
          catch (cleanupError) { console.warn('Could not clean up unused generated fusion artwork.', cleanupError); }
        }
      }
      setGeneratedRecoveryArtCardId(card.id);
      setGeneratedRecoveryPreview({ ...card, image_path: savedImagePath, crop_x: 50, crop_y: 50 });
      notify(`Artwork generated for ${card.name}.`, 'success');
    } catch (error) {
      notify(`Could not add artwork to ${card.name}: ${messageOf(error)}`, 'error');
    } finally {
      setRepairingArtCardId(null);
    }
  };
  const closeGeneratedRecoveryPreview = () => {
    setGeneratedRecoveryPreview(null);
    setGeneratedRecoveryArtCardId(null);
    refresh();
  };
  const closeFusionReveal = () => {
    setFusionReveal(null);
    setFusionRevealArtSource(null);
    setFusionRevealIngredients([]);
    setFusionAnimationStage('revealed');
  };
  const generatingFusionArtwork = phase.startsWith('Generating artwork');
  const generatingFusionName = pendingCraft.current?.input.name || name.trim() || 'your new fusion';
  const creatingFusion = busy && Boolean(phase);
  const hasCurrentDraft = Boolean(first || second || third || name || power || fusedElement !== 'Air' || secondElement || thirdElement || !generateArtWithCloudflare || artFile || pendingCraft.current);
  return <div className={`page-wrap fusion-lab-page${seasonal ? ' fusion-lab-redesigned' : ''}`}>
    {confirmFusion && <Dialog open={confirmFusion} onOpenChange={open => {
      setConfirmFusion(open);
      if (!open) {
        fusionAbilityRequestRef.current = '';
        setFusionAbilityRequestId(null);
      }
    }}>
      <DialogContent className="dialog fusion-lab-dialog" overlayClassName="fusion-lab-modal-overlay" data-testid="dialog-confirm-fusion">
        <DialogHeader><DialogTitle>Confirm this fusion</DialogTitle></DialogHeader>
        <DialogDescription>This will consume one spare copy of each ingredient, 1 <FusionCellIcon size={15} /> Fusion Cell, and {baseFusionCoinCost.toLocaleString()} coins ({pricedIngredientCount} ingredients × 1,000 coins). Your last copy of each ingredient is kept.</DialogDescription>
        <ul className="row-sub" style={{ paddingLeft: 22 }}>{ingredients.map((card) => <li key={card.id}>{card.name}</li>)}</ul>
        <p><strong>New fusion:</strong> {name.trim() || 'Unnamed fusion'} · Power {power} · {fusedElement}{secondElement ? ` + ${secondElement}` : ''}{thirdElement ? ` + ${thirdElement}` : ''}</p>
        {mythicUpgrade && <p><strong>Additional cost:</strong> {mythicUpgradeFee.toLocaleString()} coins for the guaranteed Mythic upgrade. Total coin cost: {totalFusionCoinCost.toLocaleString()} coins.</p>}
        <p><strong>Artwork:</strong> {artFile ? 'Your uploaded artwork will go to admin review; Cloudflare generation will be skipped.' : generateArtWithCloudflare ? 'Cloudflare artwork will be generated as part of creating this fusion. If generation fails, nothing is spent and your saved request can be retried later.' : 'No artwork will be attached and no Cloudflare generation request will be made.'}</p>
        <section className="complex-fusion-ability-choice" aria-labelledby="fusion-ability-title" data-testid="panel-fusion-ability-choice">
          <div className="eyebrow">Complex Mode · permanent fusion ability</div>
          <h3 id="fusion-ability-title">Choose this fusion’s ability</h3>
          <p className="row-sub">{fusionAbilityOffers.some(offer => offer.fixed)
            ? 'This recipe already has a fixed ability. It cannot be changed.'
            : 'Each ingredient offers one randomly selected ability. You can also choose no ability. Your choice stays fixed on this fusion.'}</p>
          {fusionAbilityLoading && <p role="status" className="row-sub">Preparing your ingredient ability offers…</p>}
          {fusionAbilityError && <div className="notice error" role="alert">
            <p>Could not load the ability offers: {fusionAbilityError}</p>
            <button type="button" className="btn secondary" onClick={() => void prepareFusionConfirmation()} data-testid="button-retry-fusion-ability-offers">Retry ability offers</button>
          </div>}
          {!fusionAbilityLoading && !fusionAbilityError && fusionAbilityOffers.length > 0 && (
            <div className="complex-fusion-ability-options" role="radiogroup" aria-label="Select the permanent fusion ability">
              {fusionAbilityOffers.map(offer => (
                <label key={`${offer.parent_card_id}:${offer.ability_id}`} className={`complex-fusion-ability-option${selectedFusionAbilityId === offer.ability_id ? ' selected' : ''}`}>
                  <input type="radio" name="fusion-complex-ability" value={offer.ability_id}
                    checked={selectedFusionAbilityId === offer.ability_id}
                    onChange={() => setSelectedFusionAbilityId(offer.ability_id)}
                    data-testid={`radio-fusion-ability-${offer.ability_id}`} />
                  <span>
                    <strong>{offer.ability_name}</strong>
                    <small className="row-sub">{offer.no_ability_choice
                      ? 'Always available for this fusion.'
                      : offer.fixed
                      ? 'This recipe already has a fixed ability.'
                      : `Offered by ${offer.parent_name}.`}</small>
                    <span className="row-sub">{offer.description}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </section>
        <p className="row-sub">Fusion details and the recipe can’t be changed after creation. You can still review or cancel before anything is spent.</p>
        <div className="mg-actions">
          <button className="btn secondary" onClick={() => {
            setConfirmFusion(false);
            fusionAbilityRequestRef.current = '';
            setFusionAbilityRequestId(null);
          }} data-testid="button-cancel-fusion">Go back</button>
          <button className="btn" disabled={fusionAbilityLoading || Boolean(fusionAbilityError) || !selectedFusionAbilityId}
            onClick={() => { setConfirmFusion(false); void craft(); }} data-testid="button-confirm-fusion">{mythicUpgrade ? 'Generate Mythic fusion' : 'Generate fusion'}</button>
        </div>
      </DialogContent>
    </Dialog>}
    {duplicate && <Dialog open={Boolean(duplicate)} onOpenChange={open => { if (!open) setDuplicate(null); }}>
      <DialogContent className="dialog fusion-lab-dialog" overlayClassName="fusion-lab-modal-overlay" data-testid="dialog-duplicate-fusion">
        <DialogHeader><DialogTitle>Fusion already created</DialogTitle></DialogHeader>
        <DialogDescription>This ingredient recipe has already been made{duplicate.name ? ` as “${duplicate.name}”` : ''}{duplicate.founder_username ? ` by ${duplicate.founder_username}` : ''}.</DialogDescription>
        <p>Nothing has been spent. Creating your own version will cost <strong>1 <FusionCellIcon size={15} /> Fusion Cell, {totalFusionCoinCost.toLocaleString()} coins, and 1 spare copy of each ingredient</strong> and will not earn first-discovery credit.</p>
        <div className="mg-actions">
          <button className="btn secondary" disabled={busy} onClick={() => setDuplicate(null)} data-testid="button-cancel-duplicate-fusion">Cancel</button>
          <button className="btn" disabled={busy} onClick={() => void craft(true)} data-testid="button-confirm-duplicate-fusion">{busy ? 'Creating…' : `Create anyway · ${totalFusionCoinCost.toLocaleString()} coins + cell + copies`}</button>
        </div>
      </DialogContent>
    </Dialog>}
    {fusionReveal && <Dialog open onOpenChange={open => { if (!open) closeFusionReveal(); }}>
      <DialogContent className="dialog fusion-lab-dialog fusion-lab-result-dialog" overlayClassName="fusion-lab-modal-overlay"
        data-testid={fusionRevealArtSource === 'uploaded' ? 'dialog-uploaded-fusion-result' : 'dialog-cloudflare-fusion-result'}>
        <DialogHeader className="fusion-lab-result-header">
          <DialogTitle>{fusionAnimationStage === 'animating' ? 'Your ingredients are fusing' : 'Fusion created'}</DialogTitle>
          <DialogDescription>{fusionAnimationStage === 'animating'
             ? 'Your ingredients are combining…'
            : fusionRevealArtSource === 'uploaded'
              ? 'Added to your collection. Your art is private during review.'
              : 'Added to your collection.'}</DialogDescription>
        </DialogHeader>
        {fusionAnimationStage === 'animating' ? (
          <FusionEvolutionAnimation ingredients={fusionRevealIngredients} />
        ) : <>
          <div className="fusion-lab-result-card">
            <SpecimenCard item={fusionReveal} status="New fusion added to your collection"
              testId={fusionRevealArtSource === 'uploaded' ? 'card-uploaded-fusion-result' : 'card-cloudflare-fusion-result'} />
          </div>
          {fusionRevealIngredients.length > 0 && <section className="fusion-reveal-ingredients" aria-label="Fusion ingredients" data-testid="panel-fusion-reveal-ingredients">
            <span className="fusion-reveal-ingredients-title">Fused from</span>
            <div className="fusion-reveal-ingredients-list">
              {fusionRevealIngredients.map((ingredient, index) => (
                <FusionRevealIngredient key={`${ingredient.id}-${index}`} card={ingredient} index={index} />
              ))}
            </div>
          </section>}
          <div className="fusion-evolution-rarity" role="status" data-testid="text-fusion-reveal-rarity">
            <RarityBadge rarity={normalizeRarity(fusionReveal.rarity)} fusion compact />
            <strong>{RARITY_LABEL[normalizeRarity(fusionReveal.rarity)]} fusion revealed</strong>
          </div>
          {fusionReveal.complex_ability_id && <p className="fusion-reveal-ability" data-testid="text-fusion-reveal-ability">
            Complex Mode ability: <strong>{fusionReveal.complex_ability_id === 'none' ? 'No ability' : COMPLEX_ABILITIES.find(ability => ability.id === fusionReveal.complex_ability_id)?.name ?? fusionReveal.complex_ability_id.replaceAll('_', ' ')}</strong>
          </p>}
          {fusionReveal.fusion_bonus != null && <p className="fusion-reveal-ability" data-testid="text-fusion-reveal-bonus">
            Complex Mode Fusion Bonus: <strong>+{fusionReveal.fusion_bonus}</strong>
          </p>}
        </>}
        {fusionAnimationStage === 'revealed' && !revealHasPersonalUpload && fusionRevealArtSource === 'cloudflare' && fusionReveal.shared_image_path?.startsWith('fusion-founders/')
          ? <PersonalFusionArtCropper
              name={fusionReveal.name}
              sharedImagePath={`shared:${fusionReveal.shared_image_path}`}
              disabled={busy}
              testId={`button-crop-cloudflare-art-fusion-lab-${fusionReveal.id}`}
              onSave={async cropped => {
                setBusy(true);
                try {
                  const path = await savePersonalCloudflareFusionCrop(fusionReveal, cropped);
                  setFusionReveal(current => current?.id === fusionReveal.id
                    ? { ...current, image_path: path, crop_x: 50, crop_y: 50 }
                    : current);
                  notify('Your private Cloudflare art crop is saved to this card.', 'success');
                  refresh();
                } catch (error) { notify(messageOf(error), 'error'); }
                finally { setBusy(false); }
              }}
            />
          : fusionAnimationStage === 'revealed' && revealHasPersonalUpload
            ? <p className="row-sub" role="status">Your private artwork is saved to this fusion.</p>
            : fusionAnimationStage === 'revealed' && fusionRevealArtSource === 'uploaded'
              ? <p className="row-sub" role="status">Your uploaded art is private during review.</p>
              : fusionAnimationStage === 'revealed' && fusionRevealArtSource === 'cloudflare'
                ? <p className="row-sub" role="status">Cloudflare art is syncing. Upload opens when it finishes.</p>
                : null}
        <div className="mg-actions fusion-lab-result-actions">
          {fusionAnimationStage === 'animating' ? (
            <button className="btn secondary" onClick={() => setFusionAnimationStage('revealed')} data-testid="button-skip-fusion-reveal">
              Reveal fusion now
            </button>
          ) : <>
            <FusionResultArtUpload
              name={fusionReveal.name}
              disabled={busy || (
                fusionRevealArtSource === 'cloudflare'
                && !revealHasSharedCloudflareArt
                && !revealHasPersonalUpload
              )}
              testId={`button-upload-fusion-art-${fusionReveal.id}`}
              onSave={async file => {
                setBusy(true);
                try {
                  const path = await savePersonalFusionArtworkUpload(fusionReveal, file);
                  setFusionReveal(current => current?.id === fusionReveal.id
                    ? { ...current, image_path: path, crop_x: 50, crop_y: 50, crop_zoom: 1 }
                    : current);
                  notify('Private artwork saved to this fusion.', 'success');
                  refresh();
                } finally { setBusy(false); }
              }}
            />
            <button className="btn" onClick={closeFusionReveal}
              data-testid={fusionRevealArtSource === 'uploaded' ? 'button-close-uploaded-fusion-result' : 'button-close-cloudflare-fusion-result'}>Back to Fusion Lab</button>
          </>}
        </div>
      </DialogContent>
    </Dialog>}
    {generatedRecoveryPreview && <Dialog open onOpenChange={open => { if (!open) closeGeneratedRecoveryPreview(); }}>
      <DialogContent className="dialog fusion-lab-dialog fusion-lab-result-dialog" overlayClassName="fusion-lab-modal-overlay" data-testid="dialog-generated-recovery-art">
        <DialogHeader>
          <DialogTitle>Artwork generated!</DialogTitle>
          <DialogDescription>{generatedRecoveryPreview.name} is ready. Review the finished card below, or crop its artwork for this card.</DialogDescription>
        </DialogHeader>
        <div className="fusion-lab-result-card">
          <SpecimenCard item={generatedRecoveryPreview} status="Generated!" testId="card-generated-recovery-art" />
        </div>
        <PrivateFusionArtCropper
          name={generatedRecoveryPreview.name}
          imagePath={generatedRecoveryPreview.image_path ?? ''}
          disabled={busy || !generatedRecoveryPreview.image_path}
          testId={`button-crop-generated-recovery-art-${generatedRecoveryPreview.id}`}
          onSave={async cropped => {
            setBusy(true);
            try {
              const imagePath = await savePersonalCloudflareFusionCrop(generatedRecoveryPreview, cropped);
              setGeneratedRecoveryPreview(current => current?.id === generatedRecoveryPreview.id
                ? { ...current, image_path: imagePath, crop_x: 50, crop_y: 50 }
                : current);
              notify('Your cropped artwork is saved to this fusion.', 'success');
            } catch (error) { notify(messageOf(error), 'error'); }
            finally { setBusy(false); }
          }}
        />
        <div className="mg-actions">
          <button className="btn" onClick={closeGeneratedRecoveryPreview} data-testid="button-close-generated-recovery-art">Back to Fusion Lab</button>
        </div>
      </DialogContent>
    </Dialog>}
    <DataStatus data={data} retry={refresh} />
    <Heading eyebrow="Workshop · new lineages" title="Fusion lab" description="Choose two or three creatures and set the fusion details. New fusions generate Cloudflare artwork before creation, or you can upload art for admin review. If generation fails, your saved request stays here and you can retry or skip the art during recovery." />
    {missingArtFusions.length > 0 && <section className="panel" style={{ marginBottom: 16 }} data-testid="panel-fusions-missing-art">
      <div className="eyebrow">Artwork recovery</div>
      <h2 style={{ margin: '8px 0' }}>Fusions without artwork</h2>
      <p className="row-sub">Add artwork to older fusions, or keep a fusion without artwork and dismiss its reminder. Dismissal only hides it from this list; the card stays in your collection. Choices are saved in this browser and can be restored.</p>
      {dismissedMissingArtCount > 0 && <button className="btn secondary" style={{ marginBottom: 10 }} onClick={() => setShowDismissedArtRecovery(value => !value)} data-testid="button-toggle-dismissed-art-recovery">
        {showDismissedArtRecovery ? 'Hide dismissed' : `Show dismissed (${dismissedMissingArtCount})`}
      </button>}
      {visibleMissingArtFusions.length === 0
        ? <p className="row-sub" role="status">All fusions without artwork are dismissed from this list. Show dismissed items to restore one.</p>
        : <div className="list">{visibleMissingArtFusions.map(({ card, parentIds, parentNames }) => {
          const dismissed = dismissedArtRecoverySet.has(card.id);
          return <div className="deck-row" key={card.id}>
            <span className="row-main">
              <span className="row-title">{card.name}</span>
              <span className="row-sub" style={{ display: 'block' }}>{parentNames.join(' + ')}</span>
              {dismissed && <span className="row-sub" style={{ display: 'block' }}>Dismissed from artwork recovery; this card remains in your collection without artwork.</span>}
             {repairingArtCardId === card.id && <FusionArtworkProgress
               message={`Generating artwork for ${card.name}. A preview will open when it is ready.`}
               testId={`progress-missing-art-${card.id}`}
             />}
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button className="btn secondary" disabled={busy || repairingArtCardId !== null} onClick={() => void retryExistingFusionArtwork(card, parentIds)} data-testid={`button-generate-missing-art-${card.id}`}>
                <span aria-live="polite">{repairingArtCardId === card.id ? 'Generating…' : generatedRecoveryArtCardId === card.id ? 'Generated!' : 'Generate artwork'}</span>
              </button>
              <button className={`btn ${dismissed ? 'secondary' : 'danger'}`} disabled={busy || repairingArtCardId !== null}
                onClick={() => updateArtRecoveryDismissal(card.id, !dismissed)}
                data-testid={`${dismissed ? 'button-restore' : 'button-dismiss'}-missing-art-${card.id}`}>
                {dismissed ? 'Restore' : 'Keep without artwork'}
              </button>
            </div>
          </div>;
        })}</div>}
    </section>}
    {!draftReady && !draftError && <div className="notice" role="status">Restoring your saved Fusion Lab draft…</div>}
    {draftError && <div className="notice error" role="alert" data-testid="text-fusion-draft-error">{draftError}{draftReady && <button className="btn secondary" style={{ marginLeft: 10 }} onClick={() => void persistDraft().then(() => setDraftError('')).catch(error => setDraftError(`Could not save the Fusion Lab draft: ${messageOf(error)}`))}>Retry saving draft</button>}</div>}
    {hasPendingArtworkRecovery && <section className="panel" style={{ marginBottom: 16 }} data-testid="panel-pending-artwork-recovery">
      <div className="eyebrow">Artwork recovery · saved fusion request</div>
      <h2 style={{ margin: '8px 0' }}>{pendingWillCreateWithoutArtwork ? 'Ready to create without artwork' : 'Cloudflare artwork did not finish'}</h2>
      <p className="row-sub">{pendingWillCreateWithoutArtwork
        ? 'Artwork is set to be skipped for this saved request. The fusion has not been created and no ingredients, Fusion Cell, or coins have been spent.'
        : 'Cloudflare could not finish artwork for this saved request. The fusion has not been created and no ingredients, Fusion Cell, or coins have been spent.'} Retry artwork, or explicitly choose to finish this saved fusion without an image.</p>
      <button type="button" className={`btn ${pendingWillCreateWithoutArtwork ? 'secondary' : 'danger'}`} disabled={busy || !draftReady}
        onClick={() => void updatePendingArtworkRecoveryChoice(pendingWillCreateWithoutArtwork)}
        data-testid="button-pending-fusion-artwork-choice">
        {pendingWillCreateWithoutArtwork ? 'Retry artwork instead' : 'Do Not Generate Artwork'}
      </button>
      {pendingWillCreateWithoutArtwork && <p className="row-sub" role="status" style={{ marginBottom: 0 }}>Artwork will be skipped. Choose “Create fusion without artwork” below to finish the saved request.</p>}
    </section>}
    {draftReady && hasCurrentDraft && <button className="btn ghost" style={{ marginBottom: 14 }} disabled={busy} onClick={() => void discardDraft()} data-testid="button-discard-fusion-draft"><Trash2 size={15} />Discard saved draft</button>}
    {eligibleIngredients.length < 2 && !needsRetry ? <Empty icon={Sparkles} title="Two spare lineages needed" copy="You need at least two different creatures with 2 or more copies each. Only usable duplicates appear as ingredients; your final copy is always kept." action={<Link className="btn" href="/collection">Visit collection</Link>} /> :
      <div className="grid fusion-layout">
        <section className="panel fusion-lab-console"><div className="eyebrow">Choose the ingredients</div><h2 style={{ margin: '9px 0 18px' }}>Which traits will meet?</h2>
           <div className="deck-row fusion-random-recipe-row" data-testid="fusion-random-undiscovered-tools">
              <div className="fusion-random-recipe-copy"><span className="row-title">Find a new recipe</span><span className="row-sub">Randomly checks your spare-copy ingredients and selects a recipe not yet discovered. Use the extra buttons for different primary elements. Nothing is spent until you review and confirm.</span></div>
             <div className="fusion-random-recipe-actions">
               <button type="button" className="btn secondary" disabled={!draftReady || detailsLocked || eligibleIngredients.length < 2} onClick={() => void randomizeUndiscoveredRecipe(2)} data-testid="button-random-undiscovered-pair">
                  {randomizingRecipe?.count === 2 && !randomizingRecipe.distinctElements ? 'Checking pairs…' : 'Random pair'}
               </button>
               <button type="button" className="btn secondary" disabled={!draftReady || detailsLocked || eligibleIngredients.length < 3} onClick={() => void randomizeUndiscoveredRecipe(3)} data-testid="button-random-undiscovered-trio">
                  {randomizingRecipe?.count === 3 && !randomizingRecipe.distinctElements ? 'Checking trios…' : 'Random trio'}
                </button>
                <button type="button" className="btn secondary" disabled={!draftReady || detailsLocked || eligibleIngredients.length < 2 || eligibleElementCount < 2}
                  aria-label="Random pair with two different primary elements" title="Choose a pair whose cards have different primary elements"
                  onClick={() => void randomizeUndiscoveredRecipe(2, true)} data-testid="button-random-distinct-undiscovered-pair">
                  {randomizingRecipe?.count === 2 && randomizingRecipe.distinctElements ? 'Checking pairs…' : 'Pair · 2 different elements'}
                </button>
                <button type="button" className="btn secondary" disabled={!draftReady || detailsLocked || eligibleIngredients.length < 3 || eligibleElementCount < 3}
                  aria-label="Random trio with three different primary elements" title="Choose a trio whose cards have three different primary elements"
                  onClick={() => void randomizeUndiscoveredRecipe(3, true)} data-testid="button-random-distinct-undiscovered-trio">
                  {randomizingRecipe?.count === 3 && randomizingRecipe.distinctElements ? 'Checking trios…' : 'Trio · 3 different elements'}
               </button>
             </div>
           </div>
           <FusionIngredientPicker cards={eligibleIngredients} selected={[first, second, third]} disabled={detailsLocked} onChange={(slot, cardId) => { [setFirst, setSecond, setThird][slot](cardId); setMythicUpgrade(false); }} />
          {shortSel && <div className="notice error">{shortSel.name} has no spare copy. You need at least 2 copies so your last one stays in your collection.</div>}
            {ingredients.length >= 2 && <label className="notice" data-testid="fusion-mythic-upgrade-option" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: detailsLocked || (!mythicUpgrade && mythicUpgradeUnavailable) ? 'not-allowed' : 'pointer' }}>
              <input type="checkbox" checked={mythicUpgrade} disabled={detailsLocked || (!mythicUpgrade && mythicUpgradeUnavailable && !needsRetry)} onChange={event => setMythicUpgrade(event.target.checked)} aria-label={`Guarantee Mythic rarity for ${mythicUpgradeFee.toLocaleString()} coins`} />
              <span><strong>Upgrade this fusion to Mythic · {mythicUpgradeTotalCost.toLocaleString()} coins total</strong><small className="row-sub" style={{ display: 'block', marginTop: 4 }}>
               {needsRetry && pendingCraft.current?.input.mythicUpgrade
                  ? `This saved request already includes its one-time ${mythicUpgradeTotalCost.toLocaleString()}-coin charge; retrying it will not charge you again.`
                  : !walletBalanceVerified ? 'Balance is temporarily unavailable. The server will verify the amount before spending.'
                      : walletBalance < mythicUpgradeTotalCost ? `You need ${mythicUpgradeTotalCost.toLocaleString()} coins total: ${baseFusionCoinCost.toLocaleString()} for the ingredients and ${mythicUpgradeFee.toLocaleString()} for the Mythic upgrade. Current balance: ${walletBalance.toLocaleString()}.`
                       : <>Guarantees Mythic rarity. Total: {baseFusionCoinCost.toLocaleString()} coins for the ingredients + {mythicUpgradeFee.toLocaleString()} coins for the upgrade. Current balance: {walletBalance.toLocaleString()} coins, plus 1 <FusionCellIcon size={14} /> Fusion Cell and the ingredient copies.</>}
             </small></span>
           </label>}
             {ingredients.length >= 2 && <div className="notice">{mythicUpgrade
               ? `Mythic rarity is guaranteed for this fusion. The ${mythicUpgradeFee.toLocaleString()}-coin upgrade is charged only once, together with fusion creation.`
              : ingredients.length === 2
                ? 'Two-ingredient fusions have a 5% Mythic chance, or 25% when exactly one ingredient is Mythic. The added chance comes from Common and Uncommon odds.'
                : 'Three-ingredient fusions use the rarity odds shown below.'}</div>}
           {third && <div className="notice">Three ingredients with three different elements can create a triple-element fusion. The rarity odds above reflect the selected ingredients.</div>}
          <button type="button" className="btn secondary fusion-lab-auto" style={{ width: '100%', marginBottom: 12 }} disabled={ingredients.length < 2 || detailsLocked} onClick={autoFill} data-testid="button-fusion-auto-details"><Sparkles size={16} />Auto-fill name, Power &amp; elements</button>
          <p className="row-sub">Generate details from your ingredients, then edit anything you like before creating.</p>
          <Field label="Name this fusion"><input className="input" disabled={detailsLocked} data-testid="input-fusion-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="A name for the new lineage" maxLength={32} /></Field>
          <FusionElementFields value={{ element: fusedElement, secondaryElement: secondElement, tertiaryElement: thirdElement }}
            available={availableElements} thirdEnabled={ingredients.length === 3} disabled={detailsLocked}
            onChange={value => { setFusedElement(value.element); setSecondElement(value.secondaryElement); setThirdElement(value.tertiaryElement); }} />
          <p className="row-sub" style={{ marginTop: -4 }}>Multi-element fusions can match more of a turn’s element objectives. Scoring follows the mode’s current objectives.</p>
          <Field label={`Assign Power · ${power} of 10`}><input className="range" disabled={detailsLocked} type="range" min="0" max="10" step="1" value={power} onChange={(e) => setPower(Number(e.target.value))} aria-label="Assign fusion Power" /></Field>
          <div className="deck-row"><button className="btn secondary" disabled={detailsLocked} onClick={() => setPower(Math.floor(Math.random() * 11))}>Random Power</button><span className="row-sub">0 is a valid Power value.</span></div>
             {artFile
               ? <div className="notice fusion-uploaded-art-choice" role="status" data-testid="fusion-generate-art-choice">
                 <span>Your uploaded artwork will be sent for admin review; Cloudflare generation will be skipped.</span>
                 <button type="button" className="btn secondary" disabled={busy || !draftReady || (needsRetry && pendingCraft.current?.submitted === true)}
                   onClick={() => void discardUploadedArt()} data-testid="button-discard-fusion-art-cloudflare">
                   Discard uploaded art and use Cloudflare instead
                 </button>
               </div>
              : <label className="notice" data-testid="fusion-generate-art-choice" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: detailsLocked || !draftReady ? 'not-allowed' : 'pointer' }}>
                <input type="checkbox" checked={generateArtWithCloudflare} disabled={detailsLocked || !draftReady}
                  onChange={(event) => setGenerateArtWithCloudflare(event.target.checked)} aria-label="Generate artwork with Cloudflare" />
                <span><strong>Generate artwork with Cloudflare</strong><small className="row-sub" style={{ display: 'block', marginTop: 4 }}>
                  {generateArtWithCloudflare
                     ? 'Artwork is generated when you create the fusion. Shared ingredient art is used as a reference when available. If generation fails, your saved request stays unspent so you can retry or skip artwork.'
                    : 'Cloudflare artwork is off. This fusion will be created without generated artwork.'}
                </small></span>
              </label>}
           <Field label="Upload custom artwork · JPG/JPEG, PNG, or WebP · up to 8 MB"><FusionArtPicker key={userId} file={artFile} name={name} disabled={detailsLocked || !draftReady} onChange={applyArt} onError={error => notify(error, 'error')} /><small className="row-sub">Custom uploads go to admins for review and remain private until approved.</small></Field>
          {artPreview && <div className={`creature-art fusion-lab-uploaded-art-preview ${fusedElement.toLowerCase()}`}><img src={artPreview} alt="Fusion artwork preview" /></div>}
               <button className="btn fusion-lab-create" style={{ width: '100%' }} disabled={!draftReady || Boolean(draftError) || busy || randomizingRecipe !== null || (!needsRetry && (ingredients.length < 2 || !specialReady || !name.trim() || !cells || Boolean(shortSel) || (mythicUpgrade && mythicUpgradeUnavailable)))} onClick={() => needsRetry ? void craft() : void prepareFusionConfirmation()} data-testid="button-create-fusion">{busy ? phase || 'Combining…' : needsRetry ? pendingNeedsAiArtwork ? 'Retry artwork · then create fusion' : pendingWillCreateWithoutArtwork ? 'Create fusion without artwork' : 'Retry fusion · same saved request' : cells === 0 ? <><FusionCellIcon size={16} /> No Fusion Cells</> : <>Generate {mythicUpgrade ? 'Mythic ' : ''}fusion · {totalFusionCoinCost.toLocaleString()} coins + <FusionCellIcon size={16} /> 1 cell + {Math.max(2, ingredients.length)} copies</>}<Sparkles size={16} /></button>
           {creatingFusion && <FusionArtworkProgress
             message={generatingFusionArtwork
               ? `Generating artwork for ${generatingFusionName}. Your finished fusion will open when it is ready.`
               : phase}
             testId="progress-create-fusion-art"
             label={generatingFusionArtwork ? 'Generating fusion artwork' : 'Creating fusion'}
             helperText={generatingFusionArtwork
               ? 'Artwork generation can take up to two minutes.'
               : 'Your fusion is being prepared and saved.'}
           />}
          {craftError && <div className="notice error" role="alert" style={{ marginTop: 12 }} data-testid="text-fusion-error">{craftError}</div>}
          <div className="deck-row" data-testid="text-fusion-cells"><FusionCellIcon size={20} /><span className="row-main"><span className="row-title">Fusion Cells: {cells ?? (cellErr ? '--' : '...')}</span><span className="row-sub" style={{ display: 'block' }}>{cellErr ? cellErr : cells === 0 ? <>Each fusion costs 1 <FusionCellIcon size={14} /> cell. Earn them by chance: a care level claim can roll a cell (see the odds guide), and crates can drop one.</> : <>Each fusion costs 1 <FusionCellIcon size={14} /> Fusion Cell and 1,000 coins per ingredient: pairs cost 2,000 coins; triples cost 3,000. The server debits the fee.</>}</span></span>{cellErr ? <button className="btn secondary" onClick={() => void loadCells()}>Retry</button> : cells === 0 ? <Link className="btn secondary" href="/minigames/care">Care den</Link> : null}</div>
           <p className="row-sub" style={{ marginTop: 12 }}>Fusion consumes 1 spare copy of each ingredient, 1 <FusionCellIcon size={15} /> Fusion Cell, and 1,000 coins per ingredient (2,000 for a pair; 3,000 for a triple). A guaranteed Mythic upgrade adds 5,000 coins for a pair or 10,000 for a triple (7,000 or 13,000 total). Your last copy, its art, care level and stickers always stay. Saved decks that used those duplicates may need repair.</p>
        </section>
        <section className="soft-panel fusion-lab-specimen"><div className="eyebrow">Specimen preview · {ingredients.length || 0}/3 ingredients</div><div className="fusion-lab-ingredient-slots" style={{ marginTop: 18, display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 9, alignItems: 'center' }}>
          <PreviewSpecimen card={ingredients[0]} />
          <span style={{ font: '700 19px var(--app-font-serif)', color: '#68856f' }}>+</span>
          <PreviewSpecimen card={ingredients[1]} />
        </div>
          {ingredients[2] && <div style={{ marginTop: 14 }}><PreviewSpecimen card={ingredients[2]} /></div>}
          <div className="fusion-lab-emerging" style={{ margin: '24px 0 8px', borderTop: '1px solid #c9d4c3', paddingTop: 16 }}>
            <div className="eyebrow">Emerging lineage</div><h2 style={{ margin: '7px 0' }}>{name || 'Unnamed fusion'}</h2>
            <div className="card-meta"><span className="row-sub" style={{ fontWeight: 700 }}>Fusion card</span><ElementPills card={{ element: fusedElement, secondary_element: secondElement || null, tertiary_element: thirdElement || null }} /><strong>Power {power}/10</strong></div>
            <div className="row-sub" style={{ marginTop: 10 }}>Possible rarity for this ingredient mix:</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginTop: 7 }} data-testid="fusion-rarity-options" aria-label="Possible fusion rarities and odds">
               {displayedRarityOdds.length ? displayedRarityOdds.map(({ rarity, percentage }) =>
                <span key={rarity} aria-label={`${RARITY_LABEL[rarity]} fusion: ${percentage.toFixed(1)} percent`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 8px', borderRadius: 10, background: '#ffffffb8' }}>
                  <RarityBadge rarity={rarity} fusion compact /><span>{RARITY_LABEL[rarity]}</span><strong>{percentage.toFixed(1)}%</strong>
                </span>) : <span className="row-sub">Choose ingredients to see the rarity odds.</span>}
            </div>
             <div className="row-sub" style={{ marginTop: 8 }}>{mythicUpgrade
               ? `This ${ingredients.length === 3 ? 'three' : 'two'}-ingredient fusion is guaranteed to be Mythic. The ${mythicUpgradeFee.toLocaleString()}-coin upgrade is charged only once, together with the fusion creation.`
               : ingredients.length === 2
                 ? 'The game rolls once when the fusion is created. With no Mythic ingredients the Mythic chance is 5%; with exactly one it is 25%. The increase is taken proportionally from Common and Uncommon.'
                 : 'Each ingredient adds weight to its own rarity and lower tiers. The game rolls once when the fusion is created, using the odds shown above.'}</div>
          </div>
        </section>
      </div>}
  </div>;
}
function PreviewSpecimen({ card }: { card?: CardRecord }) {
  const [image, setImage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const artPath = card ? cardDisplayArtPath(card) : null;
  useEffect(() => {
    let alive = true;
    setImage(null);
    setFailed(false);
    if (artPath) cardImageUrl(artPath).then((url) => { if (alive) setImage(url); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [artPath]);
  const showImage = Boolean(image) && !failed;
  return <div className="specimen-slot" style={{ textAlign: 'center', minWidth: 0 }}>
    <div className={`creature-art specimen-art ${card?.element.toLowerCase() || ''}`}>
      {card ? showImage
        ? <img className="specimen-img" src={image!} alt={`Artwork of ${card.name}`} loading="lazy" style={{ objectPosition: `${card.crop_x ?? 50}% ${card.crop_y ?? 50}%` }} onError={() => setFailed(true)} data-testid={`img-fusion-ingredient-art-${card.id}`} />
        : <ProceduralArt species={card.species || card.name} seed={card.art_seed} element={card.element} secondary={card.secondary_element} />
        : <span className="row-sub">Lineage</span>}
    </div>
    <div className="row-title" style={{ marginTop: 8 }}>{card?.name || 'Choose one'}</div>
    {card ? <div style={{ marginTop: 4 }}><CardTraits card={card} power={card.power} /></div> : <div className="row-sub">Lineage</div>}
  </div>;
}

function DecksPage({ data, refresh, notify }: { data: ViewData; refresh: () => void; notify: (text: string, tone?: 'error' | 'success') => void }) {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const [editor, setEditor] = useState<Deck | 'new' | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const params = new URLSearchParams(search);
  const returnDeck = data.decks.find(deck => deck.id === params.get('deck'));
  const battleParams = new URLSearchParams();
  if (params.get('arena') === 'ranked') battleParams.set('ranked', '1');
  if (returnDeck) battleParams.set('deck', returnDeck.id);
  const battleHref = `${params.get('arena') === 'ranked' ? '/simple-mode' : '/play'}${battleParams.size ? `?${battleParams}` : ''}`;
  useEffect(() => {
    const next = new URLSearchParams(search);
    const requested = next.get('edit');
    if (!requested || data.loading || data.error) return;
    const found = data.decks.find(deck => deck.id === requested);
    next.delete('edit');
    if (found) next.set('deck', found.id);
    setLocation(`/decks${next.size ? `?${next}` : ''}`, { replace: true });
    if (found) setEditor(found);
    else notify('That deck is no longer available.', 'error');
  }, [search, data.decks, data.loading, data.error, setLocation, notify]);
  const duplicate = async (deck: Deck) => {
    const check = validateDeck(deck.card_ids, data.cards);
    if (!check.valid) { notify(`Repair this deck before duplicating: ${check.issues[0]}`, 'error'); return; }
    try { await saveDeck(`${deck.name} copy`, deck.card_ids); refresh(); notify('Deck duplicated.', 'success'); }
    catch (e) { notify(messageOf(e), 'error'); }
  };
  const remove = async () => {
    if (!deleteId) return;
    try {
      const { error } = await requireDb().from('decks').delete().eq('id', deleteId);
      if (error) throw error;
      notify('Deck removed.', 'success'); setDeleteId(null); refresh();
    } catch (e) { notify(messageOf(e), 'error'); }
  };
  return <div className="page-wrap"><DataStatus data={data} retry={refresh} />
    <Link href={battleHref} className="btn ghost" style={{ marginBottom: 14 }} data-testid="link-decks-battle"><ArrowLeft size={16} />Back to Battle</Link>
    <Heading eyebrow="Arena preparation · 12 cards" title="Your decks" description="Every battle roster holds twelve different owned cards. Extra copies stay available for Fusion." action={<button className="btn" onClick={() => setEditor('new')}><Plus size={16} />Build a deck</button>} />
    {insufficientDiversityMessage(data.cards) && <div className="notice" data-testid="text-deck-eligibility">{insufficientDiversityMessage(data.cards)}</div>}
    {!data.decks.length && !data.loading && !data.error ? <Empty icon={Layers} title="No rosters yet" copy="Build your first 12-card roster for the arena." action={<button className="btn" onClick={() => setEditor('new')} disabled={!!insufficientDiversityMessage(data.cards)}><Plus size={15} />Create a deck</button>} /> : <section className="panel">
      {data.decks.map((deck) => { const check = validateDeck(deck.card_ids, data.cards); return <div className="deck-row" key={deck.id} data-testid={`row-deck-${deck.id}`}><div className="match-icon"><Layers size={17} /></div><div className="row-main"><div className="row-title">{deck.name}{!check.valid && <span className="pill" style={{ marginLeft: 8, color: 'var(--danger, #b4472f)' }} data-testid={`status-deck-invalid-${deck.id}`}>Needs repair</span>}</div><div className="row-sub">{deck.card_ids.length} cards · edited {new Date(deck.updated_at).toLocaleDateString()}</div>{!check.valid && <div className="row-sub" style={{ color: 'var(--danger, #b4472f)' }} data-testid={`text-deck-issues-${deck.id}`}>{check.issues.join(' ')}</div>}</div><button className="icon-btn" aria-label={`Edit ${deck.name}`} onClick={() => setEditor(deck)} data-testid={`button-edit-deck-${deck.id}`}><Pencil size={15} /></button><button className="icon-btn" aria-label={`Duplicate ${deck.name}`} disabled={!check.valid} title={check.valid ? undefined : 'Repair this deck before duplicating'} onClick={() => void duplicate(deck)} data-testid={`button-duplicate-deck-${deck.id}`}><Copy size={15} /></button><button className="icon-btn" aria-label={`Delete ${deck.name}`} onClick={() => setDeleteId(deck.id)}><Trash2 size={15} /></button></div>; })}
    </section>}
    {editor && <DeckEditor deck={editor === 'new' ? null : editor} cards={data.cards} close={() => setEditor(null)} refresh={refresh} notify={notify} messageOf={messageOf} />}
    {deleteId && <ConfirmDialog title="Delete this deck?" copy="This removes the saved roster. Your creatures are not affected." confirm="Delete deck" close={() => setDeleteId(null)} onConfirm={() => void remove()} />}
  </div>;
}
function ConfirmDialog({ title, copy, confirm, close, onConfirm }: { title: string; copy: string; confirm: string; close: () => void; onConfirm: () => void }) {
  return <div className="overlay"><div className="dialog" role="dialog" aria-modal="true"><div className="dialog-head"><h2>{title}</h2><button className="icon-btn" onClick={close} aria-label="Close confirmation"><X size={17} /></button></div><p className="subhead">{copy}</p><div style={{ display: 'flex', justifyContent: 'flex-end', gap: 9 }}><button className="btn secondary" onClick={close}>Keep it</button><button className="btn danger" onClick={onConfirm}>{confirm}</button></div></div></div>;
}

function RogueliteBattleResumeLink() {
  const [resume, setResume] = useState<{ matchId: string; floor: number; opponent: string; boss: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { data, error } = await requireDb().rpc('bf_roguelite_state');
        if (error || !live) return;
        const run = (data as {
          run?: {
            status?: string;
            level?: number;
            pending_battle?: { match_id?: string | null; opponent_name?: string; boss?: boolean } | null;
          } | null;
        } | null)?.run;
        const battle = run?.pending_battle;
        if (run?.status === 'active' && battle?.match_id) {
          setResume({
            matchId: battle.match_id,
            floor: Number(run.level ?? 1),
            opponent: battle.opponent_name || 'your opponent',
            boss: Boolean(battle.boss),
          });
        }
      } catch {
        // Keep the hub available if the optional resume lookup fails.
      }
    })();
    return () => { live = false; };
  }, []);
  if (!resume) return null;
  return <Link
    href={`/complex-mode?match=${encodeURIComponent(resume.matchId)}&mode=roguelite`}
    className="btn secondary battle-mode-cta"
    title={`Continue your ${resume.boss ? 'Boss match' : 'Roguelite match'} on Floor ${resume.floor} against ${resume.opponent}.`}
    aria-label={`Continue Roguelite match on Floor ${resume.floor}${resume.boss ? ', Boss' : ''} against ${resume.opponent}`}
    data-testid="link-continue-roguelite-match"
  ><Swords size={16} />Continue Roguelite match · Floor {resume.floor}<ArrowRight size={16} /></Link>;
}

function BattleHubPage() {
  const search = useSearch();
  const [, setLocation] = useLocation();
  useEffect(() => {
    if (new URLSearchParams(search).get('ranked') === '1') {
      const query = search.replace(/^\?/, '');
      setLocation(`/simple-mode${query ? `?${query}` : ''}`);
    }
  }, [search, setLocation]);
  if (new URLSearchParams(search).get('ranked') === '1') return null;
  return <main className="battle-mode-hub page-wrap" data-testid="battle-mode-hub">
    <header className="battle-mode-heading">
      <div className="eyebrow">Battle Arena · Choose your format</div>
      <h1>Two ways to battle.</h1>
      <p className="subhead">Pick the battlefield that suits your style. Your collection comes with you.</p>
    </header>
    <div className="battle-mode-options">
      <section className="battle-mode-option battle-mode-complex" data-testid="panel-complex-mode">
        <div className="battle-mode-copy">
          <div className="eyebrow">01 / Tactical · 16 cards</div>
          <h2>Complex Mode</h2>
          <p>Build across three lanes, combine creature abilities, and outscore your rival over a deeper strategic match.</p>
          <Link href="/complex-mode" className="btn battle-mode-cta" data-testid="link-enter-complex-mode">Enter Complex Mode <ArrowRight size={16} /></Link>
          <RogueliteBattleResumeLink />
          <Link href="/complex-roguelite" className="btn secondary battle-mode-cta" data-testid="link-enter-complex-roguelite">Play Roguelite Run <ArrowRight size={16} /></Link>
        </div>
        <div className="battle-mode-art complex-art">
          <div className="battle-mode-preview-crop">
            <img src={complexModeBattlePreview} alt="Complex Mode match across three lanes." loading="lazy" />
          </div>
          <span className="battle-art-index">TACTICAL FIELD / 03 LANES</span>
        </div>
      </section>
      <section className="battle-mode-option battle-mode-simple" data-testid="panel-simple-mode">
        <div className="battle-mode-copy">
          <div className="eyebrow">02 / Quick-read · 12 cards</div>
          <h2>Simple Mode</h2>
          <p>Choose one creature each turn. Match the objective, read the reveal, and race to the highest score.</p>
          <Link href="/simple-mode" className="btn battle-mode-cta" data-testid="link-enter-simple-mode">Enter Simple Mode <ArrowRight size={16} /></Link>
        </div>
        <div className="battle-mode-art simple-art">
          <div className="battle-mode-preview-crop">
            <video src={simpleModeBattlePreview} aria-label="Simple Mode match preview." autoPlay muted loop playsInline preload="metadata" />
          </div>
          <span className="battle-art-index">LIVE MATCH / TURN BY TURN</span>
        </div>
      </section>
    </div>
  </main>;
}

function PlayPage({ data, refresh, notify }: { data: ViewData; refresh: () => void; notify: (text: string, tone?: 'error' | 'success') => void }) {
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(useSearch());
  const ranked = true;
  const [mode, setMode] = useState('1v1'); const difficulty = 'normal'; const [deckId, setDeckId] = useState(() => params.get('deck') || '');
  const [busy, setBusy] = useState(false);
  const [recovery, setRecovery] = useState<SoloRecovery | null>(null);
  const [recoveryError, setRecoveryError] = useState('');
  const [startingType, setStartingType] = useState<'ranked' | null>(null);
  const startLocked = useRef(false);
  useEffect(() => {
    let live = true;
    const check = async () => {
      try { const state = await recoverSoloMatch(); if (live) { setRecovery(state); setRecoveryError(''); } }
      catch (e) { if (live) setRecoveryError(messageOf(e)); }
    };
    const wake = () => { if (navigator.onLine && document.visibilityState === 'visible') void check(); };
    void check();
    window.addEventListener('online', wake);
    window.addEventListener('beast:offline-arena-synced', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      live = false;
      window.removeEventListener('online', wake);
      window.removeEventListener('beast:offline-arena-synced', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [data.profile?.id, data.matches]);
  const completePrevious = async () => {
    if (!recovery?.active || busy) return;
    setBusy(true);
    try {
      const sessions = data.profile?.id ? await listOfflineSessions<ArenaOfflinePayload, MatchRecord>(data.profile.id, 'arena') : [];
      const offline = sessions.find((session) => session.state?.id === recovery.active?.id && session.status === 'active');
      if (offline) {
        await requireDb().rpc('bf_solo_offline_cancel', { p_match_id: recovery.active.id, p_session_id: offline.id });
        await saveOfflineSession({ ...offline, status: 'synced' });
      }
      const state = await recoverSoloMatch(recovery.active.id, true);
      setRecovery(state); refresh(); notify('Remaining turns finished automatically. Your result is saved.', 'success');
    }
    catch (e) { notify(messageOf(e), 'error'); }
    finally { setBusy(false); }
  };
  useEffect(() => { if (!deckId && data.decks[0]) setDeckId((data.decks.find((d) => validateDeck(d.card_ids, data.cards).valid) ?? data.decks[0]).id); }, [data.decks, data.cards, deckId]);
  const deckIssue = (() => {
    const d = data.decks.find((x) => x.id === deckId);
    if (!d) return 'Select a saved deck before entering the arena.';
    const check = validateDeck(d.card_ids, data.cards);
    return check.valid ? '' : `This deck needs repair: ${check.issues.join(' ')}`;
  })();
  const ready = !deckIssue;
  const createMatch = async () => {
    if (!data.profile?.id) throw new Error('Sign in before starting a battle.');
    await syncOfflineArena(data.profile.id);
    const recovered = await recoverSoloMatch(); setRecovery(recovered);
    if (recovered.active) throw new Error('Resume your active match or choose Finish automatically below.');
    const result = await (async () => {
      const { data: match, error } = await requireDb().rpc('bf_ranked_start', { p_mode: mode, p_difficulty: difficulty, p_deck_id: deckId });
      if (error) throw new Error(error.message); return match as MatchRecord;
    })();
    const row = (Array.isArray(result) ? result[0] : result) as Record<string, unknown> | string | null;
    const matchId = typeof row === 'string' ? row : String(row?.match_id ?? row?.id ?? '');
    if (!matchId || matchId === 'undefined') throw new Error('The match started, but could not be opened. Return to Battle and try again.');
    return matchId;
  };
  const prepareOffline = async () => {
    if (!ready || !data.profile?.id || busy || startLocked.current) return;
    startLocked.current = true;
    setBusy(true); setStartingType('ranked');
    let matchId = '';
    try {
      matchId = await createMatch();
      const { data: prepared, error } = await requireDb().rpc('bf_solo_offline_prepare', { p_match_id: matchId });
      if (error) throw error;
      const session = await storePreparedArena(data.profile.id, prepared);
      setLocation(offlineArenaHref(session));
      notify('Offline match is ready. Your choices are saved, and rewards will be added when you reconnect.', 'success');
    } catch (e) {
      if (matchId) {
        setLocation(`/battle?match=${encodeURIComponent(matchId)}&deck=${encodeURIComponent(deckId)}&mode=${encodeURIComponent(mode)}&difficulty=${encodeURIComponent(difficulty)}`);
        notify(`Your match is saved, but local preparation needs to be retried before playing. ${messageOf(e)}`, 'error');
      } else notify(messageOf(e), 'error');
    } finally { startLocked.current = false; setBusy(false); setStartingType(null); refresh(); }
  };
  return <div className="page-wrap"><DataStatus data={data} retry={refresh} />
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 12 }} aria-label="Battle navigation">
      <Link href="/decks" className="btn secondary" data-testid="link-battle-decks"><Layers size={16} />Simple Mode decks</Link>
    </div>
    <OnlinePlayBanner />
    <BattleStreakChip />
    <ArenaFeatsGuide />
    {recoveryError && <div className="notice error" role="alert">{recoveryError}</div>}
    {recovery?.active && <section className="panel" style={{ marginTop: 12 }} data-testid="panel-active-solo">
      <h2>Your unfinished Simple Mode match</h2><p className="row-sub">{recovery.active.mode} · Simple Mode · {Math.min(6, Math.max(0, recovery.active.current_turn ?? (Array.isArray(recovery.active.turn_log) ? recovery.active.turn_log.length : 0)))}/6 turns played. Bot-only battles have no turn limit. Resume when you are ready, or finish automatically below.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}><Link className="btn" href={`/battle?match=${recovery.active.id}`} data-testid="button-resume-solo">Resume match</Link><button className="btn secondary" disabled={busy} onClick={() => void completePrevious()} data-testid="button-complete-solo">{busy ? 'Finishing…' : 'Finish automatically'}</button></div>
    </section>}
    {recovery?.completed && <Link href={`/results?match=${recovery.completed.id}`} className="btn secondary" style={{ marginTop: 12 }} data-testid="link-last-solo-result">View last arena result · {recovery.completed.outcome}</Link>}
    <Link href="/ranked" className="btn secondary" style={{ marginTop: 12 }} data-testid="link-home-ranked"><Trophy size={16} />Simple Mode standings &amp; rewards</Link>
    <Heading eyebrow="Simple Mode · solo against bots" title="Set up your battle" description="Choose your arena format and 12-card deck, then head into a quick tactical match." />
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
      <Link className="btn secondary" href="/arena-tutorial?ranked=1" data-testid="button-ranked-arena-tutorial"><CircleHelp size={16} />Simple Mode tutorial</Link>
    </div>
    <div className="grid play-layout arena-setup">
      <section className="panel"><div className="eyebrow">01 · Match format</div><h2 style={{ margin: '8px 0 15px' }}>Pick your arena</h2>
        <div className="choice-grid">{[
          ['1v1', 'Duel', 'You against one rival bot.'], ['2v2', '2v2 teams', 'Two teammates per side.'], ['battle-royale', 'Free for all', 'One explorer, three bots. Top two places win.'],
        ].map(([value, title, desc]) => <button type="button" key={value} className={`choice ${mode === value ? 'selected' : ''}`} onClick={() => setMode(value)} disabled={busy} aria-pressed={mode === value} data-testid={`arena-mode-${value}`}><strong>{mode === value ? '✓ ' : ''}{title}</strong><span>{desc}</span></button>)}</div>
        <p role="status" className="row-sub">Selected format: {mode === '1v1' ? 'Duel' : mode === '2v2' ? '2v2 teams' : 'Free for all'}</p>
        <div className="eyebrow" style={{ marginTop: 23 }}>02 · Reveal pace</div><p className="row-sub">Played cards stay revealed for 6.5 seconds, with a visible points breakdown. 2× reveal speed is on by default for bot matches and remembered on this device, shortening reveals to about 3.25 seconds. Element hits earn +2 points; turn 6 doubles all points.</p>
        <p className="row-sub"><strong>Simple Mode:</strong> Fusion/non-fusion objectives and league-scaled bots. Rookie bots play randomly; higher leagues increasingly pursue current objectives. Bot decks are random, never objective-tailored.</p>
      </section>
      <section className="soft-panel"><div className="eyebrow">04 · Bring a roster</div><h2 style={{ margin: '8px 0 15px' }}>Your 12-card deck</h2>
        {data.decks.length ? <><Field label="Battle deck"><select className="select" value={deckId} onChange={(e) => setDeckId(e.target.value)} disabled={busy} data-testid="select-deck-solo">{data.decks.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.card_ids.length}/12{validateDeck(d.card_ids, data.cards).valid ? '' : ' · needs repair'}</option>)}</select></Field>
          {deckId && <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}><Link href={`/decks?edit=${encodeURIComponent(deckId)}&arena=${ranked ? 'ranked' : 'casual'}`} className="btn secondary" data-testid="button-edit-selected-deck"><Pencil size={15} />Edit deck</Link></div>}
          <div className="row-sub" style={{ margin: '12px 0 20px' }}>{data.decks.find((d) => d.id === deckId)?.card_ids.map((id) => data.cards.find((c) => c.id === id)?.name || 'Unknown card').join(' · ')}</div>
          <div style={{ display: 'grid', gap: 10 }} aria-label="Start a Simple Mode battle">
            <button className="btn" style={{ width: '100%' }} disabled={!ready || busy || !!recovery?.active} onClick={() => void prepareOffline()} data-testid="button-start-ranked-solo"><Swords size={16} />{startingType === 'ranked' ? 'Preparing Simple Mode match…' : 'Play Simple Mode'}<ArrowRight size={16} /></button>
          </div>
          <div className="row-sub" style={{ marginTop: 8 }}>Bot-only battles run locally on your device, with no turn timer or ongoing match polling. Connect to prepare a match; results sync once with normal rewards and standings.</div>
          {!ready && <div className="notice error" data-testid="text-deck-repair">{deckIssue} <Link href="/decks" className="text-link" data-testid="link-repair-deck">Repair deck</Link></div>}
        </> : <Empty icon={Layers} title="No battle deck" copy="Build and save a 12-card deck before matchmaking." action={<Link href="/decks" className="btn">Prepare a deck</Link>} />}
        <div className="notice" style={{ marginTop: 22 }}>Simple Mode matches have six turns, randomized objectives, Mythic +1, double points on turn 6, and a Fusion/non-fusion category objective. Every new match includes at least one three-number Power objective and one dual-element turn.</div>
      </section>
    </div>
  </div>;
}
function BattlePage({ data, refresh, notify }: { data: ViewData; refresh: () => void; notify: (text: string, tone?: 'error' | 'success') => void }) {
  const [, setLocation] = useLocation();
  const query = new URLSearchParams(window.location.search); const matchId = query.get('match') || '';
  const offlineSessionId = query.get('offline_session') || '';
  const requestedMode = query.get('mode') || '1v1'; const requestedDifficulty = query.get('difficulty') || 'normal';
  const [turn, setTurn] = useState(0); const [selected, setSelected] = useState(''); const [busy, setBusy] = useState(false); const [reveal, setReveal] = useState<unknown>(null);
  const [fastBotReveal, setFastBotReveal] = useState(readSimpleModeFastRevealPreference);
  const [offlineSession, setOfflineSession] = useState<ArenaOfflineSession | null>(null);
  const offlineSessionRef = useRef<ArenaOfflineSession | null>(null);
  const [offlineStatus, setOfflineStatus] = useState('');
  const [used, setUsed] = useState<string[]>([]);
  const [error, setError] = useState('');
  const revealTimer = useRef<number | null>(null);
  const lastCardTap = useRef<{ id: string; at: number } | null>(null);
  const visibleMatch = useRef(matchId);
  useEffect(() => { visibleMatch.current = matchId; return () => { visibleMatch.current = ''; }; }, [matchId]);
  useEffect(() => () => { if (revealTimer.current) window.clearTimeout(revealTimer.current); }, []);
  useEffect(() => {
    if (offlineSessionId || offlineSession) return;
    const timer = window.setInterval(refresh, 5000);
    return () => { window.clearInterval(timer); if (revealTimer.current) window.clearTimeout(revealTimer.current); };
  }, [refresh, offlineSessionId, !!offlineSession]);
  const serverMatch = data.matches.find((m) => m.id === matchId);
  useEffect(() => { offlineSessionRef.current = offlineSession; }, [offlineSession]);
  useEffect(() => {
    let active = true;
    if (offlineSessionRef.current && data.profile?.id
      && offlineSessionRef.current.userId !== data.profile.id) {
      offlineSessionRef.current = null;
      setOfflineSession(null); setTurn(0); setUsed([]);
    }
    const restore = async () => {
      try {
        let found: OfflineSession<ArenaOfflinePayload, MatchRecord> | null = null;
        if (offlineSessionId) found = await getOfflineSessionById<ArenaOfflinePayload, MatchRecord>(offlineSessionId);
        else if (data.profile?.id) {
          const sessions = await listOfflineSessions<ArenaOfflinePayload, MatchRecord>(data.profile.id, 'arena');
          found = sessions.find((session) => session.state?.id === matchId) ?? null;
        }
        if ((!found || !found.payload.botChoices) && data.profile?.id && navigator.onLine && serverMatch?.status === 'active') {
          const { data: prepared, error: prepareError } = await requireDb().rpc('bf_solo_offline_prepare', { p_match_id: matchId });
          if (prepareError) throw prepareError;
          found = await storePreparedArena(data.profile.id, prepared);
        }
        if (found && data.profile?.id && found.userId !== data.profile.id) {
          setOfflineSession(null);
          offlineSessionRef.current = null;
          setTurn(0); setUsed([]);
          return;
        }
        if (!active || !found || found.game !== 'arena' || found.state?.id !== matchId
          || Date.parse(found.expiresAt) <= Date.now()) return;
        if (found.status === 'synced') { setLocation(`/results?match=${encodeURIComponent(matchId)}`); return; }
        setOfflineSession(found);
        offlineSessionRef.current = found;
        setTurn(found.payload.cardIds.length);
        setUsed([...found.payload.cardIds]);
        if (!offlineSessionId) setLocation(offlineArenaHref(found), { replace: true });
      } catch (cause) { if (active) setError(`Could not prepare local play. Retry when connected. ${messageOf(cause)}`); }
    };
    void restore();
    return () => { active = false; };
  }, [offlineSessionId, data.profile?.id, matchId, serverMatch?.id, serverMatch?.status, setLocation]);
  const savedMatch = serverMatch ?? offlineSession?.state;
  useGameVictory(matchId ? `arena:${matchId}` : undefined, savedMatch?.outcome === 'win', savedMatch?.status === 'active');
  const queueOfflineResult = useCallback(async (current: ArenaOfflineSession): Promise<ArenaOfflineSession> => {
    const stored = await getOfflineSessionById<ArenaOfflinePayload, MatchRecord>(current.id);
    if (stored?.userId === current.userId && stored.status === 'synced') return stored;
    const requestId = current.payload.requestId || current.id;
    const completed: ArenaOfflineSession = {
      ...current, status: 'completed',
      payload: { ...current.payload, requestId },
    };
    offlineSessionRef.current = completed;
    setOfflineSession(completed);
    await saveOfflineSession(completed);
    await queueOfflineCompletion({
      id: requestId, userId: completed.userId, game: 'arena', sessionId: completed.id,
      result: completed.payload, queuedAt: new Date().toISOString(),
    });
    setOfflineStatus('All six choices are saved on this device. Your rewards and standings will update when you reconnect.');
    return completed;
  }, []);
  const syncOfflineResult = useCallback(async (current: ArenaOfflineSession) => {
    try {
      const completed = current.payload.cardIds.length >= 6 && current.status === 'active'
        ? await queueOfflineResult(current)
        : current;
      if (completed.status === 'synced') {
        if (visibleMatch.current === matchId) setLocation(`/results?match=${encodeURIComponent(matchId)}`);
        return;
      }
      if (!navigator.onLine || completed.status !== 'completed') return;
      const settled = await syncOfflineArena(completed.userId);
      const latest = await getOfflineSessionById<ArenaOfflinePayload, MatchRecord>(completed.id);
      if (visibleMatch.current !== matchId) return;
      if (settled.some((result) => result.id === matchId) || (latest?.userId === completed.userId && latest.status === 'synced')) {
        refresh();
        setLocation(`/results?match=${encodeURIComponent(matchId)}`);
      } else setOfflineStatus('Your offline result is saved and will be added to your account when you reconnect.');
    } catch (cause) {
      setOfflineStatus('Your offline result is saved. It will update your account when you reconnect.');
      setError(messageOf(cause));
    }
  }, [matchId, queueOfflineResult, refresh, setLocation]);
  useEffect(() => {
    const current = offlineSession;
    if (!current || current.status === 'synced' || current.payload.cardIds.length < 6 || reveal) return;
    const sync = () => { void syncOfflineResult(current); };
    sync();
    window.addEventListener('online', sync);
    return () => window.removeEventListener('online', sync);
  }, [offlineSession, syncOfflineResult, reveal]);
  const mode = savedMatch?.mode || requestedMode; const difficulty = savedMatch?.difficulty || requestedDifficulty;
  const snapshot = savedMatch?.deck_snapshot as { participants?: { seat: number; name?: string; deck: CardRecord[] }[] } | null;
  const matchDeck = snapshot?.participants?.find((participant) => participant.seat === 0)?.deck || [];
  const deckIds = matchDeck.map((card) => card.id);
  useEffect(() => {
    if (!savedMatch || reveal) return;
    const log = Array.isArray(savedMatch.turn_log) ? savedMatch.turn_log as Record<string, unknown>[] : [];
    const loggedChoices = log.flatMap((item) => Array.isArray(item.choices) ? item.choices as { seat: number; card_id: string }[] : []);
    setTurn(old => Math.max(old, Math.min(log.length, 6)));
    const human = loggedChoices.filter((choice) => choice.seat === 0).map((choice) => choice.card_id);
    setUsed(old => human.length >= old.length ? human : old);
  }, [savedMatch?.id, savedMatch?.turn_log, reveal]);
  useEffect(() => {
    if (offlineSessionId || offlineSession || !savedMatch || savedMatch.forfeited || savedMatch.status !== 'completed' || reveal || busy) return;
    let active = true;
    finishMatch(matchId).then(() => {
      if (active) { refresh(); setLocation(`/results?match=${encodeURIComponent(matchId)}`); }
    }).catch((cause) => { if (active) notify(messageOf(cause), 'error'); });
    return () => { active = false; };
  }, [matchId, savedMatch?.status, savedMatch?.outcome, reveal, busy, refresh, setLocation, notify, offlineSessionId, !!offlineSession]);
  const leave = async () => {
    if (busy) return;
    if (revealTimer.current) window.clearTimeout(revealTimer.current);
    if (offlineSessionRef.current) {
      setLocation('/simple-mode');
      notify(offlineSessionRef.current.status === 'completed'
        ? 'Your completed offline match is saved. Rewards will be added when you reconnect.'
        : 'Your offline match is saved on this device. Resume it when you are ready.', 'success');
      return;
    }
    setBusy(true);
    try { await recoverSoloMatch(matchId, true); refresh(); setLocation('/simple-mode'); notify('Your match finished automatically. Open the last arena result to review it.', 'success'); }
    catch (e) { setError(messageOf(e)); setBusy(false); setReveal(null); refresh(); }
  };
  const forfeit = async () => {
    if (busy || !matchId) return;
    const offline = offlineSessionRef.current;
    if (offline?.status === 'completed') {
      setError('This completed offline result has not been added to your account yet, so it cannot be forfeited.');
      return;
    }
    if (offline && !navigator.onLine) {
      setError('Reconnect before forfeiting this prepared offline match.');
      return;
    }
    setBusy(true); setError('');
    try {
      if (offline) {
        const { error: cancelError } = await requireDb().rpc('bf_solo_offline_cancel', { p_match_id: matchId, p_session_id: offline.id });
        if (cancelError) throw cancelError;
        const cancelled = { ...offline, status: 'synced' as const };
        offlineSessionRef.current = cancelled; setOfflineSession(cancelled); await saveOfflineSession(cancelled);
      }
      await forfeitSoloMatch(matchId);
      if (revealTimer.current) window.clearTimeout(revealTimer.current);
      refresh(); setLocation(`/results?match=${encodeURIComponent(matchId)}`);
      notify('Match forfeited. No rewards were granted.', 'success');
    } catch (e) { setError(messageOf(e)); }
    finally { setBusy(false); }
  };
  // New rule: start with starting_hand_size (5) cards, draw 1 before turns 2-6. Legacy matches fall back to 12.
  const handSize = savedMatch ? (Number(savedMatch.starting_hand_size) > 0 ? Number(savedMatch.starting_hand_size) : 12) : 5;
  const drawnCount = Math.min(matchDeck.length, 12, handSize + Math.min(turn, 5));
  const drawn = matchDeck.slice(0, drawnCount);
  const available = drawn
    .map((card, index) => ({ card, slot: index, copy: drawn.slice(0, index).filter((other) => other.id === card.id).length }))
    .filter(({ card, copy }) => copy >= used.filter((played) => played === card.id).length);
  const highestHandPower = highestPowerInHand(available.map(({ card }) => card));
  const drawPile = Math.max(0, matchDeck.length - drawnCount);
  const seats = Array.from({ length: mode === '1v1' ? 2 : 4 }, (_, seat) => {
    if (seat === 0) return 'You';
    const storedName = snapshot?.participants?.find((participant) => participant.seat === seat)?.name;
    const name = storedName && !/\bbot\b/i.test(storedName) ? storedName : ['Otis Otterson', 'Paige Turner', 'Terry Dactyl'][seat - 1];
    return `${name} · Bot`;
  });
  const schedule = savedMatch?.schedule?.[Math.min(turn, 5)] || SCHEDULE[Math.min(turn, 5)];
  const pointMultiplier = reveal ? ((reveal as { point_multiplier?: number }).point_multiplier ?? 1) : turn >= 5 ? 2 : 1;
  const play = async (cardId = selected) => {
    if (!cardId || !matchId || busy || reveal || turn >= 6 || !savedMatch || savedMatch.status !== 'active' || offlineSession?.status === 'completed') return;
    setBusy(true); setError('');
    try {
      const offline = offlineSessionRef.current;
      if (offline?.status === 'active') {
        const cardIds = [...offline.payload.cardIds, cardId];
        const updated: ArenaOfflineSession = {
          ...offline, payload: { ...offline.payload, cardIds }, state: savedMatch,
        };
        await saveOfflineSession(updated);
        offlineSessionRef.current = updated; setOfflineSession(updated);
        setUsed(cardIds); setSelected('');
        lastCardTap.current = null;
        setOfflineStatus(`Turn ${cardIds.length} saved on this device. Rewards and standings will update after the final turn when you reconnect.`);
        const localReveal = updated.payload.botChoices ? replayOfflineArena(updated).at(-1) : null;
        const advance = async () => {
          setTurn(cardIds.length); setReveal(null);
          if (cardIds.length >= 6) {
            const completed = await queueOfflineResult(updated);
            if (navigator.onLine) await syncOfflineResult(completed);
          }
        };
        if (localReveal) {
          setReveal(localReveal);
          revealTimer.current = window.setTimeout(() => { void advance().catch(cause => setError(messageOf(cause))); }, fastBotReveal ? Math.round(ARENA_REVEAL_MS / 2) : ARENA_REVEAL_MS);
        } else await advance();
        return;
      }
      throw new Error('Offline play is still being prepared. Wait for the saved-on-device notice or try again when you reconnect.');
    } catch (e) {
      const msg = messageOf(e); setError(msg); notify(msg, 'error');
    } finally { setBusy(false); }
  };
  const tapCard = (cardId: string) => {
    if (busy || reveal) return;
    const at = Date.now();
    const previous = lastCardTap.current;
    setSelected(cardId);
    if (previous?.id === cardId && at - previous.at <= 700) {
      lastCardTap.current = null; void play(cardId);
    } else lastCardTap.current = { id: cardId, at };
  };
const revealData = reveal && typeof reveal === 'object' ? reveal as Record<string, unknown> : null;
const revealedChoices = Array.isArray(revealData?.choices) ? revealData.choices as { seat: number; card_id: string }[] : [];
const turnPoints = Array.isArray(revealData?.points) ? revealData.points as number[] : [];
const localScores = useMemo(() => offlineSession?.payload.botChoices ? replayOfflineArena(offlineSession).at(-1)?.scores : undefined, [offlineSession]);
const liveScores = Array.isArray(revealData?.scores) ? revealData.scores as number[] : localScores || savedMatch?.scores || [];
  const allCards = (snapshot?.participants || []).flatMap((participant) => participant.deck || []);
  const scheduleList = savedMatch?.schedule?.length ? savedMatch.schedule : SCHEDULE;
  const arenaBg = useArenaBackground(schedule?.biome, matchId, turn + 1);
  const canPlay = Boolean(selected) && !busy && !reveal && turn < 6 && offlineSession?.status !== 'completed' && Boolean(savedMatch) && savedMatch?.status === 'active';
  if (!matchId) return <div className="page-wrap"><Empty icon={Swords} title="No active match" copy="Start a match from Simple Mode setup. The game keeps track of each turn automatically." action={<Link href="/simple-mode" className="btn">Choose a match</Link>} /></div>;
  const turnHeader = <header className="bt-top" data-testid="arena-turn-header">
      <button className="bt-leave" style={{ background: 'transparent', border: 0 }} disabled={busy} onClick={() => void leave()} aria-label={offlineSession ? 'Save and leave offline match' : 'Finish automatically and leave match'} data-testid="link-leave-match"><ArrowLeft size={16} /></button>
      <div className="bt-turn"><span className="eyebrow">{offlineSession ? 'Offline · ' : ''}{savedMatch?.ranked ? 'Simple Mode' : 'Casual'} · {mode} · {savedMatch?.ranked ? 'League-scaled' : difficulty} bots</span><strong data-testid="text-turn">Turn {Math.min(turn + 1, 6)}<small>/6</small></strong></div>
      <ArenaForfeitButton onConfirm={forfeit} disabled={busy || savedMatch?.status !== 'active' || offlineSession?.status === 'completed' || Boolean(offlineSession && !navigator.onLine)} testId="button-solo-forfeit" />
      <div className="bt-dots" aria-hidden="true">{scheduleList.slice(0, 6).map((_, i) => <span key={i} className={i < turn ? 'done' : i === turn ? 'now' : ''} />)}</div>
    </header>;
  return <div className={`page-wrap bt-arena ${arenaBg ? 'gbg-host' : ''}`} data-testid="solo-arena">
    <GameBackdrop entry={arenaBg} tone="arena" />
    {offlineSession ? <div className="notice bt-note" role="status" data-testid="notice-offline-arena">
      {offlineStatus || (offlineSession.payload.botChoices ? 'Saved on this device. Play without a turn timer. Final rewards and standings will update when you reconnect.' : 'Saved on this device. Final scores and rewards will update when you reconnect.')}
    </div> : turnHeader}
    <ArenaAudioControls revealKey={reveal ? `${matchId}-${turn}` : undefined} cards={revealedChoices.flatMap(choice => {
      const card = snapshot?.participants?.find(p => p.seat === choice.seat)?.deck.find(item => item.id === choice.card_id);
      return card ? [card] : [];
    })} />
     {offlineSession?.payload.botChoices && <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '0 0 8px' }}>
       <button type="button" className="btn secondary" aria-pressed={fastBotReveal}
         aria-label={`2 times reveal speed ${fastBotReveal ? 'on' : 'off'}`}
         onClick={() => setFastBotReveal(value => {
           const next = !value;
           setSimpleModeFastRevealPreference(next);
           return next;
         })}
         data-testid="button-arena-fast-reveal">
         2× reveal speed · {fastBotReveal ? 'On' : 'Off'}
       </button>
     </div>}
    {error && <div className="notice error bt-note" role="alert">{error} <button className="text-link" style={{ background: 'none', border: 0 }} onClick={() => setError('')}>Dismiss</button></div>}
    {offlineSession && turnHeader}
    {schedule && <ArenaObjective challenge={schedule} multiplier={pointMultiplier} heading={reveal ? 'Turn result' : schedule.ranked ? 'Simple Mode objectives' : 'Objectives'} />}
    <div className={`bt-scores n${seats.length}`}>{seats.map((seat, i) => <div className={`bt-score ${i === 0 ? 'me' : ''}`} key={`${seat}-${i}`} data-testid={`score-seat-${i}`}><span className="bt-score-name">{i === 0 ? <ProfileAvatar profile={data.profile} style={{ width: 25, height: 25, flexShrink: 0 }} /> : <PlayerAvatar name={seat} bot size={25} />}{seat.replace(' · Bot', '')}{mode === '2v2' && <small className="pill">Team {i % 2 + 1}</small>}</span><span className="bt-score-state">{reveal ? `+${turnPoints[i] ?? 0}` : i === 0 ? (selected ? 'ready' : 'choose') : 'bot'}</span><b>{liveScores[i] ?? 0}</b></div>)}</div>
    {!reveal && turn === 0 && <ArenaPlayHint />}
    <div className="bt-stage" aria-live="polite">
      {reveal ? <div className={`bt-hand reveal n${revealedChoices.length}`} aria-label="Cards revealed this turn">{revealedChoices.map((choice, i) => {
        const card = snapshot?.participants?.find((p) => p.seat === choice.seat)?.deck.find((item) => item.id === choice.card_id) || allCards.find((item) => item.id === choice.card_id);
        const opponents = revealedChoices.flatMap(other => {
          if (other.seat === choice.seat) return [];
          const value = snapshot?.participants?.find(p => p.seat === other.seat)?.deck.find(item => item.id === other.card_id);
          return value ? [value] : [];
        });
        const foot = <><span>{i === 0 && choice.seat === 0 ? 'You' : (seats[choice.seat] || `Seat ${choice.seat + 1}`).replace(' · Bot', '')}{mode === '2v2' ? ` · Team ${choice.seat % 2 + 1}` : ''}</span><BattlePoints awarded={turnPoints[choice.seat] ?? 0} parts={card && schedule ? cardPointParts(card, schedule, turn + 1, opponents) : []} /></>;
        return card ? <ArenaCard key={`${choice.seat}-${choice.card_id}`} card={card} selected={choice.seat === 0} hit={Boolean(schedule && cardHasElement(card, schedule.biome))} style={{ animationDelay: `${i * 110}ms` }} testId={`reveal-seat-${choice.seat}`} footer={foot} />
          : <div className="bt-card" key={`${choice.seat}-${choice.card_id}`}><span className="bt-card-name">Creature revealed</span><span className="bt-card-foot">{foot}</span></div>;
      })}</div>
        : available.length ? <ArenaHand>{available.map(({ card, slot }) => <ArenaCard key={`${card.id}-${slot}`} card={card} selected={selected === card.id} hit={Boolean(schedule && cardHasElement(card, schedule.biome))} disabled={busy} onClick={() => tapCard(card.id)} footer={schedule ? <CardPointEstimate preview={cardPointPreview(card, schedule, turn + 1)} strongestInHand={highestHandPower !== null && card.power === highestHandPower} /> : undefined} testId={`button-hand-${slot}`} />)}</ArenaHand>
        : <div className="notice error">{savedMatch ? 'Your match has no playable cards. Return to battle setup.' : 'Loading your saved match...'}</div>}
    </div>
    <div className="bt-foot">
      <div className="bt-piles" data-testid="text-piles"><span><Layers size={12} />Deck {drawPile}</span><span>Played {used.length}</span><span>Hand {available.length}</span></div>
      <button className="btn bt-submit" onClick={() => void play()} disabled={!canPlay} data-testid="button-lock-in">{busy ? 'Saving turn…' : reveal ? 'Revealed' : offlineSession?.status === 'completed' ? 'Waiting for connection' : selected ? <>Lock in {available.find((a) => a.card.id === selected)?.card.name}<Eye size={15} /></> : 'Choose a card'}</button>
    </div>
    <p className="bt-rule">{offlineSession ? 'Start with ' + Math.min(handSize, 12) + ' cards and draw 1 before turns 2 to 6. Leave any time; your offline match remains saved on this device.' : 'Start with ' + Math.min(handSize, 12) + ' cards and draw 1 before turns 2 to 6. Forfeiting gives no rewards. Leaving without forfeiting finishes automatically.'}</p>
  </div>;
}

function ResultsPage({ data, refresh, notify }: { data: ViewData; refresh: () => void; notify: (text: string, tone?: 'error' | 'success') => void }) {
  const matchId = new URLSearchParams(window.location.search).get('match');
  useEffect(() => { refresh(); }, [matchId, refresh]);
  const match = matchId ? data.matches.find((m) => m.id === matchId) : data.matches[0];
  useGameVictory(match ? `arena:${match.id}` : undefined, match?.outcome === 'win', false);
  const scores = match?.scores || [];
  const place = match?.mode === 'battle-royale' ? arenaPlace(scores, 0) : null;
  const score = match?.mode === '2v2'
    ? `${(scores[0] || 0) + (scores[2] || 0)} — ${(scores[1] || 0) + (scores[3] || 0)}`
    : scores.join(' · ');
  const eco = useEconomy();
  const ecoReload = eco.reload;
  useEffect(() => { void ecoReload(); }, [matchId, match?.outcome, ecoReload]);
  const coins = coinsForMatch(eco.state, [match?.id]);
  const bonusSummary = coins ? arenaMatchBonusSummary(coins.events) : '';
  const leveledUp = match?.level_before != null && match.level_after != null && match.level_after > match.level_before;
  return <div className="page-wrap">
    {match?.outcome && !match.forfeited && <CompletionBonus source="solo" id={match.id} refresh={refresh} />}
    {match?.forfeited && <div className="notice" role="status">Match forfeited. No coins, XP, or reward cards were granted.</div>}
    {place && <div className="notice" data-testid="arena-result-placement">You placed {ordinal(place)} of 4.{place <= 2 ? ' Top two places count as a win.' : ''}</div>}
    <ResultHero
      tone={resultTone(match?.outcome, match?.forfeited)}
      eyebrow={match?.ranked ? 'Simple Mode · match report' : 'Duel · match report'}
      title={match?.forfeited ? 'Match forfeited.' : match?.outcome === 'win' ? 'A clear victory.' : match?.outcome === 'draw' ? 'A shared victory.' : match?.outcome === 'loss' ? 'Well played,' : 'Your result'}
      titleAccent={match?.forfeited ? 'No rewards earned.' : match?.outcome === 'loss' ? 'try again, explorer.' : match?.outcome ? 'explorer.' : 'is being recorded.'}
      subtitle={match?.outcome ? `Six turns complete · ${match.outcome}.` : 'The six-turn match is being added to your field log.'}
      titleTestId="text-arena-result-title"
      score={match ? score || 'Recorded' : undefined}
      scoreLabel={match?.mode === '2v2' ? 'Team score' : 'Final score'}
      rewards={match && <>
        <span className="pill">+{match.xp_awarded || 0} Account XP</span>
        {coins && <span className="pill">{coins.total > 0 ? '+' : coins.total < 0 ? '−' : ''}{Math.abs(coins.total)} Coins</span>}
        {leveledUp && <span className="pill" role="status">Level {match.level_before} → {match.level_after}</span>}
      </>}
      actions={<>
        {match?.outcome && <ArenaPlayAgain userId={data.profile?.id} source={{ matchId: match.id }} ranked={Boolean(match.ranked)} onStarted={refresh} notify={notify} />}
        {match?.ranked && <Link href="/ranked" className="btn secondary"><Trophy size={15} />Simple Mode progress &amp; rewards</Link>}
        <Link href="/" className="btn secondary">Back to station</Link>
      </>}
      testId="simple-mode-result-hero"
    />
    {match && <ArenaFeatsGuide />}
    {match ? <>{coins && <MatchCoinBreakdown events={coins.events} />}<div className="stats-grid"><Stat label="Account XP earned" value={match.xp_awarded || 0} note={bonusSummary || 'added to lifetime total'} /><Stat label="Coins earned" value={coins ? `${coins.total > 0 ? '+' : coins.total < 0 ? '−' : ''}${Math.abs(coins.total)}` : '--'} note={coins ? coins.events.map((e) => e.kind === 'level' ? 'Account level-up bonus' : 'Duel match reward').join(' + ') : eco.loading ? 'Checking coin rewards' : match.forfeited ? 'No reward · match forfeited' : 'Duel match reward is being added'} /><Stat label="Final score" value={score || 'Recorded'} note={match.mode === 'battle-royale' ? 'seat scores' : match.mode === '2v2' ? 'team totals · Team 1 — Team 2' : 'you — rival'} /><Stat label="Format" value={match.mode} note={`${match.difficulty} bot difficulty`} /><Stat label="Level" value={levelFor(data.profile?.total_xp || 0)} note={`${xpForNext(data.profile?.total_xp || 0)} XP to next`} /></div></> : <div className="notice">This result is still being added or is no longer in your recent history. Refresh the field station to check again.</div>}
  </div>;
}
function HistoryPage({ data }: { data: ViewData }) {
  const eco = useEconomy();
  const [historyTab, setHistoryTab] = useState<'matches' | 'coins'>('matches');
  const [matchPage, setMatchPage] = useState(0);
  const matchRows = data.matches.slice(0, 20);
  const matchPages = Math.max(1, Math.ceil(matchRows.length / 10));
  const visibleMatches = matchRows.slice(matchPage * 10, matchPage * 10 + 10);
  useEffect(() => { setMatchPage((page) => Math.min(page, matchPages - 1)); }, [matchPages]);
  const moveTab = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'matches' : event.key === 'End' ? 'coins'
      : historyTab === 'matches' ? 'coins' : 'matches';
    setHistoryTab(next);
    document.getElementById(`history-tab-${next}`)?.focus();
  };
  return <div className="page-wrap"><Heading eyebrow="Field log · private records" title="Match history" description="Review completed matches or check your coin activity, including shop spending." /><DataStatus data={data} retry={() => window.location.reload()} />
    <div role="tablist" aria-label="History type" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '18px 0' }}>
      <button id="history-tab-matches" type="button" role="tab" aria-selected={historyTab === 'matches'} aria-controls="history-panel-matches" tabIndex={historyTab === 'matches' ? 0 : -1} className={`btn ${historyTab === 'matches' ? '' : 'secondary'}`} onClick={() => setHistoryTab('matches')} onKeyDown={moveTab} data-testid="tab-history-matches">Match log</button>
      <button id="history-tab-coins" type="button" role="tab" aria-selected={historyTab === 'coins'} aria-controls="history-panel-coins" tabIndex={historyTab === 'coins' ? 0 : -1} className={`btn ${historyTab === 'coins' ? '' : 'secondary'}`} onClick={() => setHistoryTab('coins')} onKeyDown={moveTab} data-testid="tab-history-coins">Coin history</button>
    </div>
    <div id="history-panel-matches" role="tabpanel" aria-labelledby="history-tab-matches" hidden={historyTab !== 'matches'}>
      {historyTab === 'matches' && <>
        <OnlineHistoryPanel />
        {matchRows.length ? <section className="panel">{visibleMatches.map((match) => {
          const active = match.status === 'active' || (match.status === 'completed' && !match.outcome);
          const href = active ? `/battle?match=${encodeURIComponent(match.id)}` : `/results?match=${encodeURIComponent(match.id)}`;
          const receipt = coinsForMatch(eco.state, [match.id]);
          const coinSummary = active ? 'Shown after the match ends'
            : match.forfeited ? 'No Duel match reward · forfeited'
            : receipt ? receipt.events.map((event) => {
              const amount = `${event.amount > 0 ? '+' : event.amount < 0 ? '−' : ''}${Math.abs(event.amount)}`;
              return `${event.kind === 'level' ? 'Account level-up bonus' : 'Duel match reward'}: ${amount} Coins`;
            }).join(' · ')
            : eco.loading ? 'Checking Duel match reward' : 'Duel match reward is being added';
          return <div key={match.id} className="history-row"><div className="match-icon"><Swords size={17} /></div><div className="row-main"><div className="row-title">{match.mode} · {match.difficulty}</div><div className="row-sub">{new Date(match.created_at).toLocaleString()} · {active ? 'in progress' : match.status}</div><div className="row-sub" data-testid={`history-coin-reward-${match.id}`}>{coinSummary}</div></div><span className="pill reward-copy-case">{match.xp_awarded || 0} Account XP</span><Link className="icon-btn" href={href} aria-label={active ? 'Resume match' : 'Open match result'}>{active ? <Swords size={15} /> : <ArrowRight size={15} />}</Link></div>;
        })}
          <div className="eco-pager" aria-label="Match log pages" data-testid="pager-match-history">
            <button className="btn secondary" disabled={matchPage === 0} onClick={() => setMatchPage((page) => page - 1)} data-testid="button-match-history-prev">Previous</button>
            <span className="row-sub">Showing {matchPage * 10 + 1}–{Math.min(matchPage * 10 + 10, matchRows.length)} of {matchRows.length} most recent matches · Page {matchPage + 1} of {matchPages}</span>
            <button className="btn secondary" disabled={matchPage + 1 >= matchPages} onClick={() => setMatchPage((page) => page + 1)} data-testid="button-match-history-next">Next</button>
          </div>
        </section> : !data.loading && !data.error ? <Empty icon={Clock3} title="No field reports yet" copy="Once your first match finishes, its full record appears here." action={<Link href="/play" className="btn">Enter the arena</Link>} /> : null}
      </>}
    </div>
    <div id="history-panel-coins" role="tabpanel" aria-labelledby="history-tab-coins" hidden={historyTab !== 'coins'}>
      {historyTab === 'coins' && (data.profile?.id
        ? <CoinHistory key={data.profile.id} userId={data.profile.id} refreshToken={eco.state?.events?.[0]?.id} />
        : <div className="panel notice" role="status">Coin history is not available for this profile.</div>)}
    </div>
  </div>;
}
function AccountSignOutPanel({ onSignOut, testId }: { onSignOut: () => void; testId: string }) {
  return <section className="panel" style={{ marginTop: 18, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
    <div><div className="eyebrow">Account session</div><p className="row-sub" style={{ margin: '5px 0 0' }}>Sign out of Beast Fusion on this device.</p></div>
    <button type="button" className="btn secondary" onClick={() => void onSignOut()} data-testid={testId}><LogOut size={15} />Sign out</button>
  </section>;
}
function ProfilePage({ data, refresh, notify, signOut }: { data: ViewData; refresh: () => void; notify: (text: string, tone?: 'error' | 'success') => void; signOut: () => void }) {
  const notes = useProfileNotes(data.profile?.id);
  const [selected, setSelected] = useState<CardRecord | null>(null);
  const profile = data.profile; const xp = profile?.total_xp || 0; const rate = profile?.matches_played ? Math.round(profile.wins / profile.matches_played * 100) : 0;
  const collectionSize = data.cards.reduce((total, card) => total + card.copies, 0);
  return <div className="page-wrap"><DataStatus data={data} retry={() => window.location.reload()} />
    <Heading eyebrow="Explorer record · lifetime stats" title={<RankedName name={profile?.username || 'Explorer'} effect={profile?.username_effect} temporaryEffect={profile?.temporary_username_effect} temporaryUntil={profile?.temporary_username_effect_until} />} description="Your field progress is saved to your private profile, and follows you between sessions." action={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}><Link className="btn secondary" href="/friends"><Users size={15} />Friends</Link><Link className="btn secondary" href="/avatar-styles"><Eye size={15} />Avatar style gallery</Link><Link className="btn secondary" href="/settings"><Settings size={15} />Edit profile</Link></div>} />
      <Link href="/levels" className="soft-panel lv-link-block" style={{ marginBottom: 18, display: 'block' }} data-testid="link-profile-level"><div style={{ display: 'flex', alignItems: 'center', gap: 17 }}><ProfileAvatar profile={profile} previewable={false} style={{ width: 62, height: 62, fontSize: 19 }} /><div className="row-main"><div className="eyebrow">Level {levelFor(xp)} researcher</div><h2 style={{ margin: '5px 0' }}>{profile?.username || 'New explorer'}</h2><div className="row-sub">{xp.toLocaleString()} lifetime XP · {xpForNext(xp)} XP until level {levelFor(xp) + 1}</div></div><Crown size={26} color="#6c853c" /></div><div className="profile-level-milestones" data-testid="link-profile-level-milestones"><Crown size={15} aria-hidden="true" /><span>View Account Level Up Reward Milestones</span><ArrowRight size={15} aria-hidden="true" /></div><div className="level-bar" style={{ height: 11 }}><div className="level-fill" style={{ width: `${levelProgress(xp)}%` }} /></div><div className="row-sub">Level progress · {Math.floor(levelProgress(xp))}% · open level rewards</div></Link>
    <div className="stats-grid"><Stat label="Victories" value={profile?.wins ?? '—'} note="wins on record" /><Stat label="Defeats" value={profile?.losses ?? '—'} note="lessons for next time" /><Stat label="Matches played" value={profile?.matches_played ?? '—'} note="six turns each" /><Stat label="Win rate" value={`${rate}%`} note="of completed matches" /><Stat label="Collection size" value={collectionSize} note="owned card copies" /></div>
     <ProfileCareShowcase profileId={profile?.id} />
     <TrophyProfile profileId={profile?.id} />
    <TreasureProfileShowcase profileId={profile?.id} editable />
    <OwnBfaProfileShowcase userId={profile?.id} cards={data.cards} />
      <OwnFakimalProfileShowcase userId={profile?.id} cards={data.cards} />
    {notes.error && <div className="notice error" role="alert">{notes.error}<button className="btn secondary" onClick={() => void notes.reload()}>Retry field notes</button></div>}
    <div className="stats-grid" data-testid="stats-profile-notes">
      <Stat label="Total coins earned" value={notes.state?.coins_earned.toLocaleString() ?? '—'} note="positive recorded credits; spending and losses do not reduce this" />
      <Stat label="First discoveries" value={notes.state?.first_discoveries ?? '—'} note={notes.state ? `${notes.state.discoveries.fusions} fusions · ${notes.state.discoveries.mythicals} Mythicals · ${notes.state.discoveries.variants} variants` : 'credited first finds'} />
    </div>
    <ProfileFieldNotes userId={data.profile?.id} cards={data.cards} notes={notes} notify={notify} renderCard={card => <CardTile card={card} onClick={() => setSelected(card)} />} />
    <ProfileVerseFavorites notes={notes} notify={notify} />
    {profile?.id && <DevotionalProgress key={profile.id} userId={profile.id} />}
    <AdminAccessDiscovery userId={profile?.id} notify={notify} />
    <MinigameRecordsPanel />
    <AccountSignOutPanel onSignOut={signOut} testId="button-profile-sign-out" />
    {selected && <CardDetails card={data.cards.find(c => c.id === selected.id) ?? selected} cards={data.cards} close={() => setSelected(null)} refresh={refresh} notify={notify} />}
  </div>;
}
function SettingsPage({ data, notify, refresh, isGuest, signOut }: { data: ViewData; notify: (text: string, tone?: 'error' | 'success') => void; refresh: () => void; isGuest: boolean; signOut: () => void }) {
  const adminDiscovery = useAdminEntryDiscovery(data.profile?.id);
  const [username, setUsername] = useState(data.profile?.username || ''); const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [upgradeEmail, setUpgradeEmail] = useState(''); const [upgradePassword, setUpgradePassword] = useState(''); const [upgradeConfirm, setUpgradeConfirm] = useState(''); const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [upgradeConfirmationPending, setUpgradeConfirmationPending] = useState(false);
  const [upgradeConfirmationEmail, setUpgradeConfirmationEmail] = useState('');
  const [confirmationCooldowns, setConfirmationCooldowns] = useState<Record<string, number>>({});
  const [cooldownNow, setCooldownNow] = useState(Date.now());
  const [avatarFile, setAvatarFile] = useState<File | null>(null); const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null); const [removeAvatar, setRemoveAvatar] = useState(false);
  const pendingAvatarPath = useRef<string | null>(null);
  const [avatarBorder, setAvatarBorder] = useState<string | null>(data.profile?.avatar_border ?? null);
  const [avatarHat, setAvatarHat] = useState<string | null>(data.profile?.avatar_hat ?? null);
  const [avatarInventory, setAvatarInventory] = useState<{ border_keys: string[]; hat_keys: string[] } | null>(null);
  const [avatarInventoryLoading, setAvatarInventoryLoading] = useState(true);
  const [avatarInventoryError, setAvatarInventoryError] = useState('');
  useEffect(() => { setUsername(data.profile?.username || ''); }, [data.profile?.username]);
  useEffect(() => { setAvatarBorder(data.profile?.avatar_border ?? null); setAvatarHat(data.profile?.avatar_hat ?? null); }, [data.profile?.avatar_border, data.profile?.avatar_hat]);
  useEffect(() => {
    let alive = true;
    setAvatarInventory(null); setAvatarInventoryLoading(true); setAvatarInventoryError('');
    if (!data.profile?.id) { setAvatarInventoryLoading(false); return () => { alive = false; }; }
    loadAvatarCosmeticInventory().then((inventory) => { if (alive) setAvatarInventory(inventory); })
      .catch((e) => { if (alive) setAvatarInventoryError(messageOf(e)); })
      .finally(() => { if (alive) setAvatarInventoryLoading(false); });
    return () => { alive = false; };
  }, [data.profile?.id]);
  useEffect(() => {
    let alive = true;
    supabase?.auth.getUser().then(({ data: result }) => {
      if (!alive || !result.user) return;
      setEmail(result.user.email || '');
      if (result.user.is_anonymous && result.user.new_email) {
        const pendingEmail = result.user.new_email;
        setUpgradeEmail(pendingEmail);
        setUpgradeConfirmationEmail(pendingEmail);
        setUpgradeConfirmationPending(true);
        if (result.user.email_change_sent_at) {
          const cooldownUntil = new Date(result.user.email_change_sent_at).getTime() + 60_000;
          if (cooldownUntil > Date.now()) setConfirmationCooldowns({ [pendingEmail.trim().toLowerCase()]: cooldownUntil });
        }
      }
    }).catch((error) => console.warn('Could not check for a pending guest email confirmation.', error));
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!upgradeConfirmationPending) return;
    const timer = window.setInterval(() => setCooldownNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [upgradeConfirmationPending]);
  useEffect(() => { let alive = true; cardImageUrl(data.profile?.avatar_url || null).then((url) => { if (alive) setAvatarUrl(url); }).catch(() => undefined); return () => { alive = false; }; }, [data.profile?.avatar_url]);
  useEffect(() => () => { if (avatarPreview) URL.revokeObjectURL(avatarPreview); }, [avatarPreview]);
  const chooseAvatar = (file?: File) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { notify('Choose a PNG, JPEG, or WebP avatar.', 'error'); return; }
    if (file.size > 8 * 1024 * 1024) { notify('Avatar must be 8 MB or smaller.', 'error'); return; }
    pendingAvatarPath.current = null;
    setAvatarFile(file); setAvatarPreview(URL.createObjectURL(file)); setRemoveAvatar(false);
  };
  const updateName = async (e: React.FormEvent) => {
    e.preventDefault(); if (!data.profile || !supabase) return;
    const profileId = data.profile.id;
    if (!avatarInventory) { notify(avatarInventoryError || 'Avatar inventory is still loading. Try again shortly.', 'error'); return; }
    setBusy(true);
    let uploadCompleted = false;
    try {
      const nextUsername = username.trim();
      if (nextUsername !== data.profile.username) {
        await moderatePlayerText('username', nextUsername);
      }
      let avatarPath = removeAvatar ? null : data.profile.avatar_url;
      if (avatarFile) {
        const file = await prepareFusionArt(avatarFile);
        const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1];
        avatarPath = pendingAvatarPath.current ?? `${profileId}/avatars/${crypto.randomUUID()}.${ext}`;
        pendingAvatarPath.current = avatarPath;
        await uploadFusionArt(avatarPath, file);
        uploadCompleted = true;
      }
      const save = { username: nextUsername, avatar_url: avatarPath, avatar_border: avatarBorder, avatar_hat: avatarHat };
      await saveArtworkWithReconciliation(
        () => requireDb().from('profiles').update(save).eq('id', profileId),
        async () => {
          const { data: saved, error } = await requireDb().from('profiles').select('username,avatar_url,avatar_border,avatar_hat').eq('id', profileId).maybeSingle();
          if (error) throw error;
          return saved?.username === save.username && saved.avatar_url === save.avatar_url
            && saved.avatar_border === save.avatar_border && saved.avatar_hat === save.avatar_hat;
        },
      );
      if (avatarFile) pendingAvatarPath.current = null;
      if ((avatarFile || removeAvatar) && data.profile.avatar_url && data.profile.avatar_url !== avatarPath) {
        try { await removePersonalArtworkIfUnreferenced(data.profile.avatar_url, profileId); }
        catch (cleanupError) { console.warn('Could not remove replaced, unreferenced avatar art.', cleanupError); }
      }
      notify('Profile details and avatar cosmetics saved.', 'success'); setAvatarFile(null); setAvatarPreview(null); setRemoveAvatar(false); refresh();
    } catch (e) {
      if (pendingAvatarPath.current && uploadCompleted && !(e instanceof ArtworkSaveUncertainError)) {
        try {
          if (await removePersonalArtworkIfUnreferenced(pendingAvatarPath.current, profileId)) pendingAvatarPath.current = null;
        } catch (cleanupError) { console.warn('Could not clean up unreferenced avatar artwork.', cleanupError); }
      }
      notify(messageOf(e), 'error');
    }
    finally { setBusy(false); }
  };
  const resetPassword = async () => {
    if (!supabase || !email) { notify('No signed-in email is available for password recovery.', 'error'); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: authEmailRedirectUrl() });
    if (error) notify(messageOf(error), 'error'); else notify('Password recovery email sent.', 'success');
  };
  const registerGuestProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase || !isGuest) return;
    if (!data.profile) { notify('Your player profile is still loading. Try again in a moment.', 'error'); return; }
    if (!upgradeEmail.trim()) { notify('Enter an email address.', 'error'); return; }
    if (!upgradeConfirmationPending && upgradePassword.length < 6) { notify('Use a password with at least 6 characters.', 'error'); return; }
    if (!upgradeConfirmationPending && upgradePassword !== upgradeConfirm) { notify('Passwords do not match.', 'error'); return; }
    const profileId = data.profile.id;
    const targetEmail = upgradeEmail.trim();
    const emailKey = targetEmail.toLowerCase();
    const samePendingAddress = upgradeConfirmationPending && emailKey === upgradeConfirmationEmail.trim().toLowerCase();
    const cooldownUntil = confirmationCooldowns[emailKey] || 0;
    if (cooldownUntil > Date.now()) {
      notify(`A confirmation was recently sent to ${targetEmail}. Try again in ${Math.ceil((cooldownUntil - Date.now()) / 1000)} seconds.`, 'error');
      return;
    }
    setUpgradeBusy(true);
    try {
      const { data: active, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (active.session?.user.id !== profileId || active.session.user.is_anonymous !== true) {
        throw new Error('This guest profile no longer matches the one shown. Refresh Settings and try again.');
      }
      if (upgradeConfirmationPending && samePendingAddress) {
        const { error } = await supabase.auth.resend({
          type: 'email_change',
          email: targetEmail,
          options: { emailRedirectTo: authEmailRedirectUrl() },
        });
        if (error) throw error;
        setConfirmationCooldowns((current) => ({ ...current, [emailKey]: Date.now() + 60_000 }));
        setCooldownNow(Date.now());
        notify(`A new confirmation email was sent to ${targetEmail}.`, 'success');
      } else {
        const update = upgradeConfirmationPending
          ? await supabase.auth.updateUser({ email: targetEmail }, { emailRedirectTo: authEmailRedirectUrl() })
          : await supabase.auth.updateUser({
              email: targetEmail,
              password: upgradePassword,
              data: { username: data.profile?.username || username.trim() || undefined },
            }, { emailRedirectTo: authEmailRedirectUrl() });
        if (update.error) throw update.error;
        if (update.data.user?.id !== profileId) {
          throw new Error('We could not confirm that this is the same profile. Your existing progress has not been moved to a different account.');
        }
        setEmail(update.data.user.email || targetEmail);
        if (update.data.user.is_anonymous) {
          setUpgradeConfirmationPending(true);
          setUpgradeConfirmationEmail(targetEmail);
          setConfirmationCooldowns((current) => ({ ...current, [emailKey]: Date.now() + 60_000 }));
          setCooldownNow(Date.now());
          setUpgradePassword('');
          setUpgradeConfirm('');
          notify(upgradeConfirmationPending
            ? `A confirmation email for ${targetEmail} is on its way. Your progress remains on this guest profile.`
            : 'Confirmation email sent. It is linked to this same profile; confirm it, then sign in with that email and password.', 'success');
        } else {
          setUpgradeConfirmationPending(false);
          setUpgradeConfirmationEmail('');
          refresh();
          notify('Email and password added to this profile. Your progress is preserved and Trading Market is unlocked.', 'success');
        }
      }
    } catch (error) { notify(messageOf(error), 'error'); }
    finally { setUpgradeBusy(false); }
  };
  const currentConfirmationCooldown = Math.max(0, (confirmationCooldowns[upgradeEmail.trim().toLowerCase()] || 0) - cooldownNow);
  return <div className="page-wrap"><DataStatus data={data} retry={refresh} /><Heading eyebrow="Account · privacy & profile" title="Settings" description={isGuest ? 'Manage this guest profile. Add an email below to protect it and continue on other devices.' : 'Manage this profile and its privacy settings. Your progress stays with your account.'} action={<Link className="btn secondary" href="/profile" data-testid="link-settings-profile-view"><Eye size={15} />Profile View</Link>} />
    {isGuest && <section className="panel" id="upgrade-account" style={{ margin: '18px 0', borderColor: '#d5b860', boxShadow: '0 0 22px rgba(213,184,96,.12)' }}>
      <div className="eyebrow">Guest profile · this browser</div>
      <h2 style={{ margin: '7px 0 8px' }}>Keep this field log yours</h2>
      <p className="subhead" style={{ fontSize: 13, maxWidth: 720 }}>Add an email and password to register this exact profile. Your existing cards, progress, and username remain attached to it. If email confirmation is required, trading unlocks after you confirm the message.</p>
      {upgradeConfirmationPending && <div className="notice" role="status" data-testid="notice-guest-confirmation-pending">Confirmation is pending for {upgradeConfirmationEmail || upgradeEmail.trim()}. If the address is wrong, enter the correct one below. Your cards and progress stay on this guest profile.</div>}
      <form onSubmit={(event) => void registerGuestProfile(event)} style={{ display: 'grid', gap: 12, maxWidth: 520, marginTop: 16 }}>
        <Field label="Email address"><input className="input" type="email" autoComplete="email" value={upgradeEmail} onChange={(event) => setUpgradeEmail(event.target.value)} required placeholder="you@example.com" data-testid="input-guest-upgrade-email" /></Field>
        {!upgradeConfirmationPending && <>
          <Field label="Password"><input className="input" type="password" autoComplete="new-password" value={upgradePassword} onChange={(event) => setUpgradePassword(event.target.value)} required minLength={6} data-testid="input-guest-upgrade-password" /></Field>
          <Field label="Confirm password"><input className="input" type="password" autoComplete="new-password" value={upgradeConfirm} onChange={(event) => setUpgradeConfirm(event.target.value)} required minLength={6} data-testid="input-guest-upgrade-confirm" /></Field>
        </>}
        <div><button className="btn" type="submit" disabled={upgradeBusy || !supabase || (upgradeConfirmationPending && currentConfirmationCooldown > 0)} data-testid="button-register-guest">{upgradeBusy ? 'Sending…' : upgradeConfirmationPending ? (upgradeEmail.trim().toLowerCase() === upgradeConfirmationEmail.trim().toLowerCase() ? currentConfirmationCooldown > 0 ? `Resend in ${Math.ceil(currentConfirmationCooldown / 1000)}s` : 'Send confirmation again' : 'Update confirmation email') : 'Register this profile'}<Shield size={15} /></button></div>
      </form>
    </section>}
    <ThemeSettings />
    <BirthdaySettings notify={notify} />
    <BibleHubRecords placement="settings" />
     <div className="grid profile-layout">
      <form className="panel" onSubmit={updateName}><div className="eyebrow">Explorer identity</div><h2 style={{ margin: '7px 0 17px' }}>Profile details</h2><div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 16 }}><PlayerAvatar name={username || 'Explorer'} imageUrl={!removeAvatar ? (avatarPreview || avatarUrl) : null} borderKey={avatarBorder} hatKey={avatarHat} size={58} style={{ fontSize: 16 }} /><Field label="Profile avatar · PNG, JPEG, or WebP · up to 8 MB"><input className="input" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={(e) => chooseAvatar(e.target.files?.[0])} data-testid="input-profile-avatar" /></Field></div>{data.profile?.avatar_url && <button className="btn ghost" type="button" style={{ marginBottom: 14 }} disabled={busy} onClick={() => { setAvatarFile(null); setAvatarPreview(null); setRemoveAvatar(true); }} data-testid="button-remove-avatar">Remove avatar</button>}{avatarInventoryError && <div className="notice error" role="alert">Avatar cosmetics unavailable: {avatarInventoryError}</div>}<AvatarCosmeticsPicker name={username || 'Explorer'} imageUrl={!removeAvatar ? (avatarPreview || avatarUrl) : null} borderKey={avatarBorder} hatKey={avatarHat} ownedBorderKeys={avatarInventory?.border_keys ?? []} ownedHatKeys={avatarInventory?.hat_keys ?? []} inventoryLoading={avatarInventoryLoading || !avatarInventory} onBorder={setAvatarBorder} onHat={setAvatarHat} /><Field label="Display name"><input className="input" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={24} minLength={2} required data-testid="input-profile-name" /></Field><div className="row-sub" style={{ marginBottom: 16 }}>Email address · {email || 'signed-in account'}</div><button className="btn" type="submit" disabled={busy || avatarInventoryLoading || !avatarInventory || !username.trim()} data-testid="button-save-profile">{busy ? 'Saving…' : 'Save profile & avatar look'}<Check size={15} /></button></form>
      <section className="soft-panel"><div className="eyebrow">Access & security</div><h2 style={{ margin: '7px 0 10px' }}>Keep your account yours</h2><p className="subhead" style={{ fontSize: 12 }}>Your saved cards, decks, and match records are private to your account. Your card artwork is stored privately.</p><button className="btn secondary" onClick={() => void resetPassword()}><Shield size={15} />Send password reset</button><div style={{ borderTop: '1px solid #c9d4c3', margin: '22px 0 15px', paddingTop: 15 }}><div className="row-title">Account connection</div><div className="row-sub" style={{ lineHeight: 1.6, marginTop: 7 }}>{supabaseConfigured ? 'Your account is connected. Saved account features are available.' : 'Saved account features are temporarily unavailable. Please try again later.'}</div></div></section>
      {adminDiscovery.unlocked && <div id="admin-access"><AdminUnlockCard userId={data.profile?.id} notify={notify} /></div>}
    </div>
     <AccountSignOutPanel onSignOut={signOut} testId="button-settings-sign-out" />
  </div>;
}
function DiscoveredAdminPage({ userId, notify, onChanged }: { userId?: string | null; notify: (text: string, tone?: 'error' | 'success') => void; onChanged: () => void }) {
  const discovery = useAdminEntryDiscovery(userId);
  if (discovery.loading) return <LoadingPage label="Opening your field journal…" />;
  if (!discovery.unlocked) return <div className="page-wrap"><div className="empty-state" style={{ marginTop: 70 }}><div className="empty-mark"><CircleHelp size={23} /></div><h3>That trail goes nowhere</h3><p>The page you are looking for is not in this field log.</p><Link className="btn" href="/profile">Return to your profile</Link></div></div>;
  return <AdminPage notify={notify} onChanged={onChanged} />;
}
function NotFoundPage() {
  return <div className="page-wrap"><div className="empty-state" style={{ marginTop: 70 }}><div className="empty-mark"><CircleHelp size={23} /></div><h3>That trail goes nowhere</h3><p>The page you are looking for is not in this field log.</p><Link className="btn" href="/">Return to field station</Link></div></div>;
}

export default App;
