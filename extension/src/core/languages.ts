// Every language LeetCode offers, and how far Clippy can check it on the device.
// "parser" languages get real syntax checks. The rest get random-typing checks, and bracket
// checks where quotes and brackets can be read safely without a grammar.

export type ParserId =
  'python' | 'javascript' | 'typescript' | 'java' | 'cpp' | 'php' | 'rust' | 'go' | 'elixir';

export type Language = {
  id: string;
  name: string;
  parser?: ParserId;
  /** line comments, then block comment pairs */
  line: string[];
  block?: [string, string];
  /** multi-line raw strings */
  raw?: string[];
  /** how a single quote is used: a string, one character, or not a quote at all */
  quote: 'string' | 'char' | 'none';
  brackets: boolean;
  /** has /regular expressions/ */
  regex?: boolean;
  /** statements end with a semicolon */
  semicolons?: boolean;
  /** a stray bare word is never a useful statement */
  plainWords?: boolean;
};

const c = { line: ['//'], block: ['/*', '*/'] as [string, string] };
const sql = {
  line: ['--'],
  block: ['/*', '*/'] as [string, string],
  quote: 'string' as const,
  brackets: true,
};
const TRIPLE = ['"""'];

const LANGUAGES: Language[] = [
  {
    id: 'python',
    name: 'Python',
    parser: 'python',
    line: ['#'],
    raw: ['"""', "'''"],
    quote: 'string',
    brackets: true,
    plainWords: true,
  },
  {
    id: 'javascript',
    name: 'JavaScript',
    parser: 'javascript',
    ...c,
    raw: ['`'],
    quote: 'string',
    brackets: true,
    regex: true,
    plainWords: true,
  },
  {
    id: 'typescript',
    name: 'TypeScript',
    parser: 'typescript',
    ...c,
    raw: ['`'],
    quote: 'string',
    brackets: true,
    regex: true,
    plainWords: true,
  },
  {
    id: 'java',
    name: 'Java',
    parser: 'java',
    ...c,
    raw: TRIPLE,
    quote: 'char',
    brackets: true,
    semicolons: true,
  },
  { id: 'c', name: 'C', parser: 'cpp', ...c, quote: 'char', brackets: true, semicolons: true },
  { id: 'cpp', name: 'C++', parser: 'cpp', ...c, quote: 'char', brackets: true, semicolons: true },
  {
    id: 'php',
    name: 'PHP',
    parser: 'php',
    line: ['//', '#'],
    block: ['/*', '*/'],
    quote: 'string',
    brackets: true,
    semicolons: true,
  },
  {
    id: 'rust',
    name: 'Rust',
    parser: 'rust',
    ...c,
    quote: 'char',
    brackets: true,
    semicolons: true,
  },
  { id: 'go', name: 'Go', parser: 'go', ...c, raw: ['`'], quote: 'char', brackets: true },
  {
    id: 'elixir',
    name: 'Elixir',
    parser: 'elixir',
    line: ['#'],
    raw: TRIPLE,
    quote: 'string',
    brackets: false,
  },
  { id: 'csharp', name: 'C#', ...c, raw: TRIPLE, quote: 'char', brackets: true },
  { id: 'kotlin', name: 'Kotlin', ...c, raw: TRIPLE, quote: 'char', brackets: true },
  { id: 'swift', name: 'Swift', ...c, raw: TRIPLE, quote: 'none', brackets: true },
  { id: 'dart', name: 'Dart', ...c, raw: ['"""', "'''"], quote: 'string', brackets: true },
  { id: 'scala', name: 'Scala', ...c, raw: TRIPLE, quote: 'char', brackets: true },
  { id: 'ruby', name: 'Ruby', line: ['#'], quote: 'string', brackets: false },
  {
    id: 'racket',
    name: 'Racket',
    line: [';'],
    block: ['#|', '|#'],
    quote: 'none',
    brackets: true,
  },
  { id: 'erlang', name: 'Erlang', line: ['%'], quote: 'string', brackets: false },
  { id: 'bash', name: 'Bash', line: ['#'], quote: 'string', brackets: false },
  { id: 'mysql', name: 'MySQL', ...sql, line: ['--', '#'] },
  { id: 'mssql', name: 'SQL Server', ...sql },
  { id: 'oracle', name: 'Oracle SQL', ...sql },
  { id: 'postgresql', name: 'PostgreSQL', ...sql },
];

const ALIAS: Record<string, string> = {
  python3: 'python',
  pythondata: 'python',
  pandas: 'python',
  js: 'javascript',
  javascriptreact: 'javascript',
  react: 'javascript',
  ts: 'typescript',
  typescriptreact: 'typescript',
  'c++': 'cpp',
  cs: 'csharp',
  'c#': 'csharp',
  golang: 'go',
  scheme: 'racket',
  shell: 'bash',
  shellscript: 'bash',
  sh: 'bash',
  sql: 'mysql',
  oraclesql: 'oracle',
  pgsql: 'postgresql',
  postgres: 'postgresql',
};

const BY_ID = new Map(LANGUAGES.map((l) => [l.id, l]));
export const LANGUAGE_IDS = [...BY_ID.keys()];

/** The editor's language id → what we know about it. Unknown ids give null. */
export function findLanguage(id: string | null): Language | null {
  const key = id?.trim().toLowerCase() ?? '';
  return BY_ID.get(ALIAS[key] ?? key) ?? null;
}
