import { useState } from 'react';
import { Button, HStack, Input, Link, Spinner, Text, VStack, useToast } from '@chakra-ui/react';
import { Link as RouterLink } from 'react-router-dom';
import { library, useQuestions } from '../library/api';
import { LoadError } from '../components/LoadError';
import { PageHeader } from '../components/PageHeader';
import { apiErrorMessage } from '../api';
import { t } from '../i18n/index.ts';

export default function SavedQuestions() {
  const [filter, setFilter] = useState('');
  const list = useQuestions({ q: filter.trim() || undefined });
  const toast = useToast();
  return (
    <VStack align="stretch" spacing={4}>
      <PageHeader title={t('Saved questions')} />
      <Input
        aria-label={t('Search')}
        placeholder={t('Search')}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {list.isPending && <Spinner />}
      {list.isError && <LoadError error={list.error} onRetry={() => void list.refetch()} />}
      {list.data?.length === 0 && <Text>{t('Nothing found.')}</Text>}
      {list.data?.map((q) => (
        <HStack key={q.id} justify="space-between" p={3} borderRadius="lg" bg="panelBg">
          <Link as={RouterLink} to={'/questions/' + q.id}>
            {q.name}
          </Link>
          <Button
            size="xs"
            variant="subtle"
            onClick={() =>
              void library
                .favorite(q.id, !q.favorite)
                .catch((err) =>
                  toast({ status: 'error', title: apiErrorMessage(err, t('Could not change favourites')) }),
                )
            }
          >
            {t(q.favorite ? 'Remove from favourites' : 'Add to favourites')}
          </Button>
        </HStack>
      ))}
    </VStack>
  );
}
