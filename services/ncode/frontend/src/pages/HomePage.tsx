import { useEffect } from 'react';
import { Button, Link, SimpleGrid, Skeleton, VStack } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { InlineHint } from '../components/InlineHint';
import { LoadError } from '../components/LoadError';
import { ActivityIcon, LayoutIcon } from '../icons';
import { useHome } from '../home/api';
import { rememberChecklist } from '../home/checklist';
import { EverythingSection, ItemList, Panel } from '../home/HomeSections';
import { useWorkspace } from '../workspace/useWorkspace';
import { t, tn } from '../i18n/index.ts';


/**
 * The home page per person (M11): first steps for newcomers, the admins' "Start here" collection,
 * what you opened last, your dashboards - then everything Ncode can do, in plain words.
 */
export default function HomePage() {
  const { user, isAdmin, connections, loaded, connectionsError, reloadConnections } = useWorkspace();
  const home = useHome();
  const data = home.data;
  useEffect(() => {
    if (data) rememberChecklist(data.checklist); // the other pages then tick steps without asking first
  }, [data]);
  return (
    <VStack align="stretch" spacing={6}>
      <PageHeader
        title={t('Hello, {name}', { name: user.username })}
        subtitle={loaded && !connectionsError ? tn(connections.length, '{n} database available to you', '{n} databases available to you') : ' '}
      />
      {connectionsError !== null && <LoadError error={connectionsError} title={t('Could not load your databases')} onRetry={reloadConnections} />}
      {home.isError && <LoadError compact error={home.error} title={t('Could not load your home page')} onRetry={() => void home.refetch()} />}
      {home.isPending && <Skeleton h="180px" borderRadius="2xl" />}

      {data && (
        <>
          <SimpleGrid columns={{ base: 1, lg: 2 }} spacing={4} alignItems="start">
            <Panel title={t('Recently viewed')} testId="home-recent">
              <ItemList
                items={data.recent}
                empty={
                  <InlineHint icon={<ActivityIcon boxSize={4} />} example={t('a dashboard you check every morning')}>
                    {t('Questions and dashboards you open show up here, so you can get back to them in one click.')}
                  </InlineHint>
                }
              />
            </Panel>
            <Panel
              title={t('Your dashboards')}
              subtitle={t('Starred first, then the ones you opened or made.')}
              actions={
                <Link as={RouterLink} to="/dashboards" fontSize="xs">
                  {t('All dashboards')}
                </Link>
              }
              testId="home-dashboards"
            >
              <ItemList
                items={data.dashboards}
                empty={
                  <InlineHint
                    icon={<LayoutIcon boxSize={4} />}
                    action={
                      <Button as={RouterLink} to="/dashboards" size="sm" variant="subtle">
                        {t('Open dashboards')}
                      </Button>
                    }
                  >
                    {t('Starred first, then the ones you opened or made.')}
                  </InlineHint>
                }
              />
            </Panel>
          </SimpleGrid>
        </>
      )}

      <EverythingSection isAdmin={isAdmin} />
    </VStack>
  );
}
