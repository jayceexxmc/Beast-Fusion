import { Router, type Request } from 'express';
import { GameError, miniRpc, miniUser } from '../lib/minigames-service';
import { miniAvatarUrl } from '../lib/minigame-avatars';
import {
  GetLeaderboardPlayerProfileQueryParams,
  GetLeaderboardPlayerProfileResponse,
} from '@workspace/api-zod';

const router = Router();
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
type AvatarRow = { user_id: string; avatar_path: string | null; avatar_border: string | null; avatar_hat: string | null };
type FriendState = {
  friends?: { user_id?: string }[];
  incoming?: { user_id?: string }[];
  outgoing?: { user_id?: string }[];
};
type MarketAvatarState = { listings?: { seller_id?: string | null }[] };
type PublicUsername = { id: string; username: string };
type PublicBfaShowcaseEntry = {
  grade_copy_id: string;
  grade: number;
  card: {
    id: string;
    name: string;
    species: string | null;
    art_seed: number | null;
    element: 'Air' | 'Water' | 'Earth';
    secondary_element: 'Air' | 'Water' | 'Earth' | null;
    category: 'Animal' | 'Fusion' | 'Fakimal';
    shared_image_path: string;
    crop_x: number | null;
    crop_y: number | null;
  };
  crop: { x: number; y: number; zoom: number } | null;
};
type PublicFakimalShowcaseEntry = {
  card: {
    id: string;
    name: string;
    species: string | null;
    art_seed: number | null;
    element: 'Air' | 'Water' | 'Earth';
    secondary_element: 'Air' | 'Water' | 'Earth' | null;
    tertiary_element: 'Air' | 'Water' | 'Earth' | null;
    power: number;
    category: 'Fakimal';
    rarity: string | null;
    shared_image_path: string;
    crop_x: number | null;
    crop_y: number | null;
    crop_zoom: number | null;
    is_golden: boolean;
    is_monochrome: boolean;
    cosmetics: Record<string, unknown>;
  };
};
const visibleCache = new Map<string, { expires: number; ids: Set<string> }>();
const visibleRequests = new Map<string, Promise<Set<string>>>();
const LEADERBOARDS = new Set(['ranked', 'youknow', 'blackjack', 'chess', 'checkers', 'beastdoku', 'animalquiz']);

async function usernamesForMatchPlayers(ids: string[]) {
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key || !ids.length) return new Map<string, string>();
  const query = new URLSearchParams({ select: 'id,username', id: `in.(${ids.join(',')})` });
  const response = await fetch(`${base}/rest/v1/profiles?${query}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new GameError('Player names are temporarily unavailable', 503);
  const profiles = await response.json() as PublicUsername[];
  return new Map(profiles.map((profile) => [profile.id, profile.username]));
}

function boardContext(req: Request) {
  if (req.query.week != null && typeof req.query.week !== 'string') throw new GameError('Invalid leaderboard week');
  if (req.query.game != null && typeof req.query.game !== 'string') throw new GameError('Invalid leaderboard game');
  const week = typeof req.query.week === 'string' ? req.query.week : '';
  const game = typeof req.query.game === 'string' ? req.query.game : '';
  const timestamp = week ? Date.parse(`${week}T00:00:00Z`) : 0;
  if (week && (!/^\d{4}-\d{2}-\d{2}$/.test(week) || Number.isNaN(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== week)) throw new GameError('Invalid leaderboard week');
  if (game && !LEADERBOARDS.has(game)) throw new GameError('Invalid leaderboard game');
  return { week, game };
}
function leaderboardPlayers(week: string, game: string, authorization: string): Promise<Set<string>> {
  const key = `${game || 'shared'}:${week || 'current'}`;
  const cached = visibleCache.get(key);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.ids);
  const pending = visibleRequests.get(key);
  if (pending) return pending;
  type Board = { leaderboard?: { user_id?: string }[] };
  const weekArgs = week ? { p_week: week } : {};
  const requests = game === 'ranked' ? [miniRpc<Board>('bf_ranked_state', {}, authorization)]
    : game === 'youknow' ? [miniRpc<Board>('bf_youknow_weekly_state', weekArgs, authorization)]
    : game ? [miniRpc<Board>('bf_minigame_weekly_state', { p_game: game, ...weekArgs }, authorization)]
    : [miniRpc<Board>('bf_ranked_state', {}, authorization), miniRpc<Board>('bf_youknow_weekly_state', weekArgs, authorization)];
  const request = Promise.all(requests).then(boards => {
    const ids = new Set(boards.flatMap(board => board.leaderboard ?? []).map(entry => entry.user_id).filter((id): id is string => !!id));
    if (visibleCache.size >= 40) visibleCache.clear();
    visibleCache.set(key, { expires: Date.now() + 60_000, ids });
    return ids;
  }).finally(() => visibleRequests.delete(key));
  visibleRequests.set(key, request);
  return request;
}

router.get('/beast/player-avatars', async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const authorization = req.get('authorization') || '';
    const viewer = await miniUser(authorization);
    const raw = typeof req.query.ids === 'string' ? req.query.ids : '';
    const ids = [...new Set(raw.split(',').filter(Boolean))];
    if (!raw || ids.length > 100 || ids.some((id) => !UUID.test(id))) throw new GameError('Choose up to 100 valid player profiles');
    const scope = typeof req.query.scope === 'string' ? req.query.scope : '';
    const { week: requestedWeek, game } = boardContext(req);
    const matchId = typeof req.query.match_id === 'string' ? req.query.match_id : '';
    if (matchId && !UUID.test(matchId)) throw new GameError('Invalid match');
    let visibleIds: Set<string>;
    if (scope === 'self') {
      if (matchId || requestedWeek || game || ids.some((id) => id !== viewer)) throw new GameError('Self avatar requests may only include your own profile');
      visibleIds = new Set([viewer]);
    } else if (scope === 'market') {
      if (matchId || requestedWeek || game) throw new GameError('Market avatar requests cannot include a match or leaderboard');
      const market = await miniRpc<MarketAvatarState>('bf_trade_market_state', {}, authorization);
      visibleIds = new Set([
        viewer,
        ...(market.listings ?? []).map((listing) => listing.seller_id).filter((id): id is string => !!id),
      ]);
    } else if (scope === 'friends') {
      if (matchId || requestedWeek || game) throw new GameError('Friend avatar requests cannot include a match or leaderboard');
      const friends = await miniRpc<FriendState>('bf_friends_state', {}, authorization);
      visibleIds = new Set([
        ...(friends.friends ?? []),
        ...(friends.incoming ?? []),
        ...(friends.outgoing ?? []),
      ].map((profile) => profile.user_id).filter((id): id is string => !!id));
    } else if (!scope) {
      if (matchId && (game || requestedWeek)) throw new GameError('Match avatar requests cannot include a leaderboard');
      visibleIds = matchId
        ? new Set(await miniRpc<string[]>('bf_online_avatar_players', { p_match_id: matchId, p_viewer: viewer }))
        : await leaderboardPlayers(requestedWeek, game, authorization);
    } else {
      throw new GameError('Invalid avatar lookup scope');
    }
    if (ids.some((id) => !visibleIds.has(id))) throw new GameError('Avatar details are only available for friends, visible leaderboard players, or match players');
    const [rows, usernames] = await Promise.all([
      miniRpc<AvatarRow[]>('bf_player_avatar_profiles', { p_user_ids: ids }),
      matchId ? usernamesForMatchPlayers(ids).catch((error) => {
        req.log.warn({ message: error instanceof Error ? error.message : 'Unknown error' }, 'Match player names unavailable');
        return new Map<string, string>();
      }) : Promise.resolve(new Map<string, string>()),
    ]);
    const avatars = await Promise.all(rows.map(async (row) => ({
      user_id: row.user_id,
      ...(usernames.has(row.user_id) ? { username: usernames.get(row.user_id) } : {}),
      avatar_url: await miniAvatarUrl(row.avatar_path, row.user_id),
      avatar_border: row.avatar_border,
      avatar_hat: row.avatar_hat,
    })));
    res.json({ avatars });
  } catch (error) {
    if (!(error instanceof GameError)) req.log.warn({ message: error instanceof Error ? error.message : 'Unknown error' }, 'Player avatar lookup failed');
    res.status(error instanceof GameError ? error.status : 503).json({ error: error instanceof GameError ? error.message : 'Player avatars are temporarily unavailable.' });
  }
});

router.get('/beast/player-profile', async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const authorization = req.get('authorization') || '';
    const viewer = await miniUser(authorization);
    const parsed = GetLeaderboardPlayerProfileQueryParams.safeParse(req.query);
    if (!parsed.success) throw new GameError('Invalid player profile or leaderboard');
    const userId = parsed.data.user_id;
    const { week, game } = boardContext(req);
    if (!game) throw new GameError('Choose a leaderboard');
    if (userId !== viewer && !(await leaderboardPlayers(week, game, authorization)).has(userId)) throw new GameError('This player is not on the selected leaderboard', 404);
    // Public game progress only: never select email, balances, private cards, or account settings.
    const base = process.env.VITE_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!base || !key) throw new GameError('Player profiles are temporarily unavailable', 503);
    const query = new URLSearchParams({
      select: 'id,username,level,total_xp,wins,losses,matches_played',
      id: `eq.${userId}`, limit: '1',
    });
    const [response, avatars, bfaGradedCards, fakimalShowcase] = await Promise.all([
      fetch(`${base}/rest/v1/profiles?${query}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) }),
      miniRpc<AvatarRow[]>('bf_player_avatar_profiles', { p_user_ids: [userId] }),
      miniRpc<PublicBfaShowcaseEntry[]>('bf_profile_bfa_showcase_visible', { p_profile: userId }),
      miniRpc<PublicFakimalShowcaseEntry[]>('bf_profile_fakimal_showcase_visible', { p_profile: userId }),
    ]);
    if (!response.ok) throw new GameError('Player profiles are temporarily unavailable', 503);
    const rows = await response.json() as { id: string; username: string; level: number; total_xp: number; wins: number; losses: number; matches_played: number }[];
    const profile = rows.find(row => row.id === userId);
    if (!profile) throw new GameError('Player profile unavailable', 404);
    const avatar = avatars.find(row => row.user_id === userId);
    res.json(GetLeaderboardPlayerProfileResponse.parse({ profile: {
      user_id: userId, username: profile.username, level: profile.level, total_xp: profile.total_xp,
      wins: profile.wins, losses: profile.losses, matches_played: profile.matches_played,
      avatar_url: await miniAvatarUrl(avatar?.avatar_path, userId),
      avatar_border: avatar?.avatar_border ?? null, avatar_hat: avatar?.avatar_hat ?? null,
       bfa_graded_cards: bfaGradedCards, fakimal_showcase: fakimalShowcase,
    } }));
  } catch (error) {
    if (!(error instanceof GameError)) req.log.warn({ message: error instanceof Error ? error.message : 'Unknown error' }, 'Public leaderboard profile lookup failed');
    res.status(error instanceof GameError ? error.status : 503).json({ error: error instanceof GameError ? error.message : 'Player profiles are temporarily unavailable.' });
  }
});

export default router;
