import { requireDb } from './beast-db';

export async function sendRoomFriendInvite(roomType: 'minigame' | 'raid' | 'online', roomId: string, friendId: string) {
  const args = roomType === 'online'
    ? { p_room: roomId, p_friend: friendId }
    : { p_room_type: roomType, p_room: roomId, p_friend: friendId };
  const { data, error } = await requireDb().rpc(
    roomType === 'online' ? 'bf_online_friend_room_invite' : 'bf_friend_room_invite',
    args,
  );
  if (error) throw new Error(error.message);
  return data as { id: string; sent: boolean; already_sent: boolean };
}

export async function sendMiniRematchInvite(previousRoomId: string, rematchRoomId: string) {
  const { data, error } = await requireDb().rpc('bf_mini_rematch_invite', {
    p_previous_room: previousRoomId,
    p_rematch_room: rematchRoomId,
  });
  if (error) throw new Error(error.message);
  return data as { id: string; sent: boolean; already_sent: boolean; opponent_name: string };
}
