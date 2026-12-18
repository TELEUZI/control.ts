import { load } from 'cheerio';
import { readFile, writeFile } from 'fs/promises';
import path from 'path';

interface FileInfo {
  content: string;
  relativePath: string;
}

const REPO_ROOT = path.resolve(__dirname, '../../..');
const TAGS_JSON_PATH = path.join(__dirname, 'tags.json');

const tagsScrapeURL = 'https://developer.mozilla.org/en-US/docs/Web/HTML/Element';
const tagsSelector = 'section > h2:not(#obsolete_and_deprecated_elements) + div  table > tbody > tr > td > a > code';
const tagOutsideHTMLElementTagNameMap = new Set(['portal', 'svg']);

function validateTagList(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('Tag list must be a non-empty array of tag names');
  }
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !/^[a-z][a-z0-9-]*$/i.test(item)) {
      throw new Error(`Invalid HTML tag name in tag list: ${String(item)}`);
    }
    if (!seen.has(item)) {
      seen.add(item);
      tags.push(item);
    }
  }
  return tags;
}

async function readTagsFromJson(): Promise<string[]> {
  const raw = await readFile(TAGS_JSON_PATH, 'utf8');
  return validateTagList(JSON.parse(raw) as unknown);
}

async function fetchHTMLTags(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch HTML tags from ${url}: ${response.status} ${response.statusText}`);
  }
  return response.text();
}

function parseHTMLTags(body: string, selector: string): string[] {
  const $ = load(body);
  const rawTags = $(selector)
    .filter((_, el) => $(el).text().startsWith('<') && $(el).text().endsWith('>'))
    .map((_, el) => $(el).text().slice(1, -1))
    .get()
    .filter((tag) => !tagOutsideHTMLElementTagNameMap.has(tag));
  return validateTagList(rawTags);
}

function createElementsFileContent(tags: string[], additionalCharacter: string = ''): string {
  const lines = tags.map((tagName) => {
    const exportName = tagName !== 'var' ? tagName : 'varTag';
    return `export const ${exportName}${additionalCharacter} = /* @__PURE__ */ createElementFactory${additionalCharacter}('${tagName}');`;
  });

  return `import { createElementFactory${additionalCharacter} } from './factories';\n\n${lines.join('\n')}\n`;
}

function buildGeneratedFiles(tags: string[]): FileInfo[] {
  const elementTagsContent = createElementsFileContent(tags);
  const componentTagsContent = createElementsFileContent(tags, '$');
  const reexportElementTagsContent = `export * from '@control.ts/control/element-tags';\n`;

  return [
    { content: elementTagsContent, relativePath: 'packages/control/src/element-tags.ts' },
    { content: componentTagsContent, relativePath: 'packages/min/src/component-tags.ts' },
    { content: componentTagsContent, relativePath: 'packages/signals/src/component-tags.ts' },
    { content: reexportElementTagsContent, relativePath: 'packages/min/src/element-tags.ts' },
    { content: reexportElementTagsContent, relativePath: 'packages/signals/src/element-tags.ts' },
  ];
}

async function writeGeneratedFiles(filesInfo: FileInfo[]): Promise<void> {
  await Promise.all(
    filesInfo.map(({ content, relativePath }) => writeFile(path.join(REPO_ROOT, relativePath), content, 'utf8')),
  );
}

async function checkGeneratedFiles(filesInfo: FileInfo[]): Promise<string[]> {
  const drifted: string[] = [];
  await Promise.all(
    filesInfo.map(async ({ content, relativePath }) => {
      const targetPath = path.join(REPO_ROOT, relativePath);
      try {
        const existing = await readFile(targetPath, 'utf8');
        if (existing !== content) {
          drifted.push(relativePath);
        }
      } catch {
        drifted.push(relativePath);
      }
    }),
  );
  return drifted;
}

async function run(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const shouldFetch = args.has('--fetch');
  const shouldCheck = args.has('--check');

  if (shouldFetch && shouldCheck) {
    throw new Error('Cannot combine --fetch and --check');
  }

  let tags: string[];
  if (shouldFetch) {
    const html = await fetchHTMLTags(tagsScrapeURL);
    tags = parseHTMLTags(html, tagsSelector);
    await writeFile(TAGS_JSON_PATH, `${JSON.stringify(tags, null, 2)}\n`, 'utf8');
  } else {
    tags = await readTagsFromJson();
  }

  const filesInfo = buildGeneratedFiles(tags);

  if (shouldCheck) {
    const drifted = await checkGeneratedFiles(filesInfo);
    if (drifted.length > 0) {
      console.error(`Generated tag files are out of date:\n${drifted.map((f) => ` - ${f}`).join('\n')}`);
      process.exitCode = 1;
      return;
    }
    console.log('Generated tag files are up to date.');
    return;
  }

  await writeGeneratedFiles(filesInfo);
  console.log(`Generated ${filesInfo.length} tag files from ${tags.length} HTML tags.`);
}

run().catch((error: unknown) => {
  console.error('Failed to process HTML tags:', error);
  process.exitCode = 1;
});
