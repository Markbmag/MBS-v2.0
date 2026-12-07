import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { kanbanKeys } from './api';

// Poll through the authenticated MBS HTTP endpoint, including on installations without a WS proxy.
export function useBoardSocket(boardId: number) {
  const cache = useQueryClient();
  const [live, setLive] = useState('connecting');
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (document.hidden) return;
      await cache.invalidateQueries({queryKey: kanbanKeys.board(boardId)});
      await cache.invalidateQueries({queryKey: ['kanban', 'card']});
      if (active) setLive(cache.getQueryState(kanbanKeys.board(boardId))?.status === 'success' ? 'live' : 'offline');
    };
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => {active = false; clearInterval(timer);};
  }, [boardId, cache]);
  return live;
}
