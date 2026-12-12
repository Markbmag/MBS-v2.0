type Words = {
  nouns: Record<string, string>;
  added: string[];
  removed: string[];
  created: string;
  baseline: string;
  saved: string;
  renamed: string;
  restored: string;
  changed: string;
};
const dictionaries: Record<string, Words> = {
  ru: {
    created: 'Создали',
    baseline: 'Как было до начала истории',
    saved: 'Сохранили',
    renamed: 'переименовали',
    restored: 'восстановили версию {n}',
    changed: 'изменили {what}',
    added: ['добавили {n} карточку', 'добавили {n} карточки', 'добавили {n} карточек'],
    removed: ['убрали {n} карточку', 'убрали {n} карточки', 'убрали {n} карточек'],
    nouns: {
      description: 'описание',
      query: 'запрос',
      tables: 'таблицы',
      'custom columns': 'вычисляемые столбцы',
      columns: 'столбцы',
      totals: 'итоги',
      grouping: 'группировку',
      filters: 'фильтры',
      sorting: 'сортировку',
      'row limit': 'число строк',
      calculations: 'расчёты',
      SQL: 'SQL',
      database: 'базу данных',
      parameters: 'параметры',
      chart: 'график',
      tabs: 'вкладки',
      layout: 'расположение карточек',
      texts: 'тексты',
      'card settings': 'настройки карточек',
      'auto-refresh': 'автообновление',
    },
  },
  en: {
    created: 'Created',
    baseline: 'As it was before history was kept',
    saved: 'Saved',
    renamed: 'renamed',
    restored: 'restored version {n}',
    changed: 'changed {what}',
    added: ['added {n} card', 'added {n} cards'],
    removed: ['removed {n} card', 'removed {n} cards'],
    nouns: {
      description: 'the description',
      query: 'the query',
      tables: 'the tables',
      'custom columns': 'the custom columns',
      columns: 'the columns',
      totals: 'the totals',
      grouping: 'the grouping',
      filters: 'the filters',
      sorting: 'the sorting',
      'row limit': 'the row limit',
      calculations: 'the calculations',
      SQL: 'the SQL',
      database: 'the database',
      parameters: 'the parameters',
      chart: 'the chart',
      tabs: 'the tabs',
      layout: 'the layout',
      texts: 'the texts',
      'card settings': 'the card settings',
      'auto-refresh': 'the auto-refresh',
    },
  },
};
export function historySummary(stored: string | null, language: string) {
  if (!stored) return '';
  let changes: unknown;
  try {
    changes = JSON.parse(stored);
  } catch {
    return stored;
  }
  if (!Array.isArray(changes)) return '';
  const locale = language.trim().toLowerCase().startsWith('ru') ? 'ru' : 'en';
  const words = dictionaries[locale];
  const phrases: string[] = [];
  for (const change of changes) {
    if (!Array.isArray(change)) continue;
    const [code, arg] = change;
    if (code === 'added' || code === 'removed') {
      const form = new Intl.PluralRules(locale).select(Number(arg));
      const forms = words[code];
      phrases.push(
        forms[form === 'one' ? 0 : form === 'few' ? 1 : forms.length - 1].replace('{n}', String(arg)),
      );
    } else if (code === 'changed' && Array.isArray(arg) && arg.length) {
      const nouns = arg.map((n) => (Object.hasOwn(words.nouns, n) ? words.nouns[n] : n));
      const what =
        nouns.length === 1
          ? nouns[0]
          : nouns.slice(0, -1).join(', ') + (locale === 'ru' ? ' и ' : ' and ') + nouns.at(-1);
      phrases.push(words.changed.replace('{what}', what));
    } else if (
      code === 'created' ||
      code === 'baseline' ||
      code === 'saved' ||
      code === 'renamed' ||
      code === 'restored'
    ) {
      phrases.push(
        words[code as 'created' | 'baseline' | 'saved' | 'renamed' | 'restored'].replace('{n}', String(arg)),
      );
    }
  }
  const text = phrases.join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
