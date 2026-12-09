export const MAIN_CHAT_ID = '1i0v9d8jawby25l';

export function pinMainChat<T extends { id: string }>(groups: T[]): T[] {
  return [...groups.filter(group => group.id === MAIN_CHAT_ID), ...groups.filter(group => group.id !== MAIN_CHAT_ID)];
}
