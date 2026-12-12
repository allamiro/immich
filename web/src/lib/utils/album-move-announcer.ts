export const albumMoveAnnouncerId = 'album-move-announcer';

const getAnnouncer = () => {
  const existing = document.querySelector<HTMLElement>(`#${albumMoveAnnouncerId}`);
  if (existing) {
    return existing;
  }

  const announcer = document.createElement('div');
  announcer.id = albumMoveAnnouncerId;
  announcer.className = 'sr-only';
  announcer.setAttribute('role', 'status');
  announcer.setAttribute('aria-live', 'polite');
  document.body.append(announcer);
  return announcer;
};

export const announceAlbumMove = (message: string) => {
  const announcer = getAnnouncer();
  announcer.textContent = '';
  requestAnimationFrame(() => {
    announcer.textContent = message;
  });
};
