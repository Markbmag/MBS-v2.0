import { useState } from 'react';
import { Box, Button, Flex, Heading, Link, Select, Spinner, Text, VStack } from '@chakra-ui/react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { http } from '../api';
import { LoadError } from '../components/LoadError';
import { PageHeader } from '../components/PageHeader';
import { versions, useVersions } from '../library/versionsApi';
import { savedLine } from '../library/versions';
import type { VersionCard, VersionQuestion } from '../library/versions';
import { t } from '../i18n/index.ts';

type Collection = 'questions' | 'dashboards';
interface Definition {
  name: string;
  description: string | null;
  spec?: Record<string, unknown>;
  cards?: (VersionCard & { question?: VersionQuestion })[];
}

export default function SavedItem({ kind }: { kind: Collection }) {
  const { id } = useParams();
  return <Reader key={kind + id} kind={kind} id={Number(id)} />;
}

function Reader({ kind, id }: { kind: Collection; id: number }) {
  const [selected, setSelected] = useState(0);
  const historyKind = kind === 'questions' ? 'question' : 'dashboard';
  const current = useQuery({
    queryKey: ['saved-definition', kind, id],
    queryFn: async () => (await http.get<Definition>(`/api/${kind}/${id}`)).data,
  });
  const history = useVersions(historyKind, id);
  const revision = useQuery({
    queryKey: ['saved-definition', kind, id, selected],
    enabled: selected > 0,
    queryFn: () => versions.get<Definition>(historyKind, id, selected),
  });
  const visible = selected ? revision.data?.data : current.data;
  const query = selected ? revision : current;
  return (
    <VStack align="stretch" spacing={4}>
      {history.data && (
        <Select
          aria-label={t('Version history')}
          value={selected}
          onChange={(e) => setSelected(Number(e.target.value))}
        >
          <option value={0}>{t('Current version')}</option>
          {history.data.versions.map((v) => (
            <option key={v.version} value={v.version}>
              #{v.version} · {v.summary} · {savedLine(v)}
            </option>
          ))}
        </Select>
      )}
      {history.isError && (
        <LoadError
          compact
          title={t('Version history')}
          error={history.error}
          onRetry={() => void history.refetch()}
        />
      )}
      {query.isError && (
        <LoadError title={t('Could not load')} error={query.error} onRetry={() => void query.refetch()} />
      )}
      {query.isPending && <Spinner />}
      {visible && (
        <>
          <PageHeader title={visible.name} subtitle={visible.description ?? ''} />
          {visible.spec && (
            <Box as="pre" overflowX="auto" p={4} bg="panelBg" borderRadius="lg">
              {typeof visible.spec.sql === 'string'
                ? visible.spec.sql
                : JSON.stringify(visible.spec, null, 2)}
            </Box>
          )}
          {visible.cards?.map((card) => {
            const q = selected ? revision.data?.questions?.[String(card.question_id)] : card.question;
            if (card.kind === 'heading')
              return (
                <Heading key={card.key} size="sm">
                  {card.text}
                </Heading>
              );
            if (card.kind === 'text')
              return (
                <Text key={card.key} whiteSpace="pre-wrap">
                  {card.text}
                </Text>
              );
            return (
              <Flex key={card.key} p={3} bg="panelBg" borderRadius="lg">
                {q?.id ? (
                  <Link as={RouterLink} to={'/questions/' + q.id}>
                    {card.title || q.name}
                  </Link>
                ) : (
                  <Text>{card.title || t('A question that is not shared with you')}</Text>
                )}
              </Flex>
            );
          })}
          {visible.cards?.length === 0 && <Text color="mutedText">{t('No cards yet')}</Text>}
          <Button
            alignSelf="start"
            as={RouterLink}
            to={kind === 'dashboards' ? '/dashboards' : '/search-engine'}
          >
            {t('Back')}
          </Button>
        </>
      )}
    </VStack>
  );
}
