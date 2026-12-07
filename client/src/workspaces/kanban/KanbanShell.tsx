import { Box, Flex, Link, Input } from '@chakra-ui/react';
import { Link as RouterLink, Outlet, useSearchParams } from 'react-router-dom';
import { OfflineSync, KanbanOfflineBanner } from './offline/OfflineSync';
export default function KanbanShell() {
  const [params, setParams] = useSearchParams();
  function filter(value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set('q', value);
    else next.delete('q');
    setParams(next, {replace:true});
  }
  return <Flex direction="column" height="calc(100dvh - 60px)" bg="boardBg" color="bodyText">
    <Flex as="nav" bg="sidebarBg" px={5} py={3} gap={6} align="center">
      <Link as={RouterLink} to="/kanban" fontWeight="bold">MBS Kanban</Link>
      <Link as={RouterLink} to="/kanban/my">Задачи команды</Link>
      <Input type="search" aria-label="Поиск по доскам и задачам" placeholder="Поиск" maxW="300px"
        value={params.get('q') || ''} onChange={e => filter(e.target.value)}/>
    </Flex>
    <KanbanOfflineBanner/><OfflineSync user="MBS"/>
    <Box flex={1} minH={0} position="relative"><Outlet/></Box>
  </Flex>;
}
