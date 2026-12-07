import { useState } from 'react';
import { ChakraProvider } from '@chakra-ui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import KanbanApp from './kanban/KanbanApp';
import { theme } from './theme';
export default function KanbanPage() {
  const [cache] = useState(() => new QueryClient({defaultOptions:{queries:{retry:1}}}));
  return <ChakraProvider theme={theme} resetCSS={false}><QueryClientProvider client={cache}><KanbanApp/></QueryClientProvider></ChakraProvider>;
}
