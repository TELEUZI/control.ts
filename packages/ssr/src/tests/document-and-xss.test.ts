import { BaseComponent } from '@control.ts/control';
import { div } from '@control.ts/min';
import { describe, expect, it, vi } from 'vitest';

import {
  escapeAttr,
  escapeComment,
  escapeHtml,
  escapeRawText,
  escapeScriptJson,
  isValidAttrName,
  isValidTagName,
  lazy,
  notFound,
  redirect,
  SsrNotFoundError,
  SsrRedirectError,
} from '../index';
import {
  renderDocument,
  renderEventReplayScript,
  renderHead,
  renderIsland,
  renderToString,
  serializeSsrData,
} from '../server';

describe('Document rendering, XSS hardening, and universal helpers', () => {
  it('escapes HTML text, attributes, comments, styles, and rejects invalid attribute names', () => {
    expect(escapeHtml('<script>alert("x")</script> & ok')).toBe('&lt;script&gt;alert("x")&lt;/script&gt; &amp; ok');
    expect(escapeAttr('a"b\'c<d>e&f')).toBe('a&quot;b&#39;c&lt;d&gt;e&amp;f');

    const safeComment = escapeComment('x --> <script>alert(1)</script> --!> ---- -');
    expect(safeComment).not.toContain('-->');
    expect(safeComment).not.toContain('--!>');
    expect(safeComment).not.toContain('--');

    expect(isValidAttrName('data-user-id')).toBe(true);
    expect(isValidAttrName('foo" onclick="alert(1)')).toBe(false);
    expect(isValidAttrName('bad=name')).toBe(false);
    expect(isValidAttrName('')).toBe(false);

    const { html } = renderToString(() => {
      const el = div({
        txt: '<img src=x onerror=alert(1)>',
        title: 'hi" onclick="alert(1)',
        style: { color: 'red" onmouseover="alert(1)' },
        onclick: () => {
          throw new Error('must never serialize handler');
        },
      });
      (el as unknown as Record<string, unknown>)._internalSecret = 'hidden';
      el.setAttribute('bad"attr', 'evil');
      return el;
    });

    expect(html).toBe(
      '<div title="hi&quot; onclick=&quot;alert(1)" style="color: red&quot; onmouseover=&quot;alert(1)">&lt;img src=x onerror=alert(1)&gt;</div>',
    );
  });

  it('escapes raw script/style text and JSON script payloads cleanly', () => {
    const payload = {
      xss: '</script><script>alert(1)</script><!--',
      separators: 'line1\u2028line2\u2029line3',
      amp: 'a & b',
    };
    const escaped = escapeScriptJson(JSON.stringify(payload));
    expect(escaped).not.toContain('</script>');
    expect(escaped).not.toContain('<');
    expect(escaped).not.toContain('>');
    expect(escaped).not.toContain('&');
    expect(escaped).not.toContain('\u2028');
    expect(escaped).not.toContain('\u2029');
    expect(JSON.parse(escaped)).toEqual(payload);

    const scriptTag = serializeSsrData(payload, { id: 'ssr-data' });
    expect(scriptTag.startsWith('<script id="ssr-data" type="application/json">')).toBe(true);
    expect(scriptTag.endsWith('</script>')).toBe(true);
    expect(scriptTag.match(/<\/script>/gi)?.length).toBe(1);

    const safeScript = escapeRawText('const s = "</SCRIPT><!--";', 'script');
    expect(safeScript).not.toMatch(/<\/script/i);
    expect(safeScript).toContain('<!--');

    const safeStyle = escapeRawText('a::after { content: "</style><!--"; }', 'style');
    expect(safeStyle).not.toMatch(/<\/style/i);
    expect(safeStyle).toContain('<!--');
  });

  it('renders head tags, document shell immune to $&/$$ replacement patterns, and event replay script', () => {
    const headHtml = renderHead({
      title: 'A < B & C',
      meta: [{ name: 'description', content: 'Quote "test"' }],
      links: [{ rel: 'canonical', href: 'https://example.com/' }],
      styles: [{ content: 'body { color: black; }</style>' }],
      scripts: [{ attrs: { defer: true, 'data-x': '1' }, content: 'console.log("</script>");' }],
      tags: [{ tag: 'meta', attrs: { property: 'og:title', content: 'OG' } }],
    });
    expect(headHtml).toContain('<title>A &lt; B &amp; C</title>');
    expect(headHtml).toContain('<meta name="description" content="Quote &quot;test&quot;">');
    expect(headHtml).toContain('<link rel="canonical" href="https://example.com/">');
    expect(headHtml).toContain('<style>body { color: black; }<\\/style></style>');
    expect(headHtml).toContain('<script defer data-x="1">console.log("<\\/script>");</script>');
    expect(headHtml).toContain('<meta property="og:title" content="OG">');

    const replay = renderEventReplayScript(['click', 'submit']);
    expect(replay).toContain('__CONTROL_EVENT_QUEUE__');
    expect(replay).toContain('["click","submit"]');
    expect(renderEventReplayScript([])).toBe('');

    const specialHtml = '<div>Price: $$100 and $& and $1</div>';
    const doc = renderDocument({
      html: specialHtml,
      head: { title: 'Prices $&' },
      data: { path: '/pricing', note: '$$ $&' },
      eventReplay: ['click', 'submit'],
      styles: ['/app.css'],
      scripts: ['/entry.js'],
    });
    expect(doc).toContain(specialHtml);
    expect(doc).toContain('<title>Prices $&amp;</title>');
    expect(doc).toContain('__CONTROL_SSR_DATA__');
    expect(doc).toContain('__CONTROL_EVENT_QUEUE__');
    expect(doc).toContain('<link rel="stylesheet" href="/app.css">');
    expect(doc).toContain('<script type="module" src="/entry.js"></script>');
  });

  it('supports redirect(), notFound(), and lazy() helpers', async () => {
    expect(() => redirect('/new', 301)).toThrow(SsrRedirectError);
    try {
      redirect('/login');
    } catch (error) {
      expect(error).toBeInstanceOf(SsrRedirectError);
      expect((error as SsrRedirectError).location).toBe('/login');
      expect((error as SsrRedirectError).status).toBe(302);
    }

    expect(() => notFound('Gone')).toThrow(SsrNotFoundError);
    try {
      notFound();
    } catch (error) {
      expect(error).toBeInstanceOf(SsrNotFoundError);
      expect((error as SsrNotFoundError).status).toBe(404);
    }

    let calls = 0;
    const component = lazy(
      async () => {
        calls++;
        return {
          render: (label: string) => new BaseComponent({ tag: 'div', txt: label }),
        };
      },
      (mod) => mod.render,
    );

    expect(component.isLoaded()).toBe(false);
    expect(() => component.render('too-early')).toThrow(/preload/);

    await Promise.all([component.preload(), component.preload()]);
    expect(calls).toBe(1);
    expect(component.isLoaded()).toBe(true);

    const { html } = renderToString(() => component.render('ready'));
    expect(html).toBe('<div>ready</div>');
  });

  it('validates tag names, attribute names with <, head tag allowlist, and island wrapper tags', () => {
    expect(isValidAttrName('bad<name')).toBe(false);
    expect(isValidTagName('div')).toBe(true);
    expect(isValidTagName('my-widget')).toBe(true);
    expect(isValidTagName('div onclick="x"')).toBe(false);
    expect(isValidTagName('fe:blend', 'svg')).toBe(true);
    expect(isValidTagName('fe:blend', 'html')).toBe(false);

    expect(() =>
      renderHead({
        tags: [{ tag: 'img' as unknown as 'meta', attrs: { src: 'x', onerror: 'alert(1)' } }],
      }),
    ).toThrow(/Invalid head tag/);

    expect(() => renderIsland('bad', () => div({}), { tag: 'input' })).toThrow(/Invalid island wrapper tag/);
    expect(() => renderIsland('bad', () => div({}), { tag: 'br' })).toThrow(/Invalid island wrapper tag/);
    expect(() => renderIsland('bad', () => div({}), { tag: 'script' })).toThrow(/Invalid island wrapper tag/);
    expect(() => renderIsland('bad', () => div({}), { tag: 'textarea' })).toThrow(/Invalid island wrapper tag/);
    expect(() => renderIsland('bad', () => div({}), { tag: 'title' })).toThrow(/Invalid island wrapper tag/);

    expect(() => renderToString(() => document.createElement('div><script'))).toThrow(/Invalid tag name/);
  });

  it('uses single-pass template substitution immune to markers inside injected HTML and applies lang/head attrs on custom templates', () => {
    const template = '<html lang="en"><head><meta charset="utf-8"></head><body><!--ssr-outlet--></body></html>';
    const injectedHtml = '<pre>literal <!--ssr-data--> and <!--ssr-scripts--> and </body></pre>';
    const doc = renderDocument({
      template,
      lang: 'fr',
      html: injectedHtml,
      head: { title: 'Bonjour', htmlAttrs: { dir: 'ltr' }, bodyAttrs: { class: 'app-shell' } },
      data: { ok: true },
      scripts: ['/client.js'],
      eventReplay: ['click'],
    });

    expect(doc).toContain('<html dir="ltr" lang="fr">');
    expect(doc).toContain('<body class="app-shell">');
    expect(doc).toContain('<title>Bonjour</title>\n</head>');
    expect(doc).toContain(injectedHtml);
    expect(doc.endsWith('<script type="module" src="/client.js"></script>\n</body></html>')).toBe(true);

    expect(() => renderDocument({ template: '<html><body></body></html>', html: '<p>x</p>' })).toThrow(/ssr-outlet/);
  });

  it('exposes cleanup stop hook, paused flag, and optional nonce in renderEventReplayScript', () => {
    const script = renderEventReplayScript(['click', 'input'], { nonce: 'abc"123' });
    expect(script).toContain('<script nonce="abc&quot;123">');
    expect(script).toContain('window.__CONTROL_EVENT_REPLAY__={queue:q,paused:false,stop:function()');
    expect(script).toContain('document.removeEventListener');
  });

  it('clears pending promise and retries cleanly when lazy() rejects synchronously or asynchronously', async () => {
    let attempts = 0;
    const comp = lazy(
      () => {
        attempts++;
        if (attempts === 1) {
          throw new Error('sync load failure');
        }
        if (attempts === 2) {
          return Promise.reject(new Error('async load failure'));
        }
        return Promise.resolve({ render: () => new BaseComponent({ tag: 'p', txt: 'recovered' }) });
      },
      (mod) => mod.render,
    );

    await expect(comp.preload()).rejects.toThrow('sync load failure');
    await expect(comp.preload()).rejects.toThrow('async load failure');
    await comp.preload();
    expect(attempts).toBe(3);
    expect(comp.isLoaded()).toBe(true);
    expect(renderToString(() => comp.render()).html).toBe('<p>recovered</p>');
  });

  it('handles serializers returning undefined safely in serializeSsrData and renderIsland', () => {
    const undefSerializer = {
      stringify: () => undefined as unknown as string,
      parse: JSON.parse,
    };
    const dataTag = serializeSsrData(undefined, { serializer: undefSerializer });
    expect(dataTag).toBe('<script id="__CONTROL_SSR_DATA__" type="application/json">null</script>');

    const island = renderIsland('empty-props', () => div({ txt: 'ok' }), {
      props: { skipped: true },
      serializer: undefSerializer,
    });
    expect(island.html).not.toContain('data-island-props');
  });

  it('preserves receiver (`this`) when calling custom serializer.stringify', () => {
    const statefulSerializer = {
      prefix: 'custom:',
      stringify(value: unknown): string {
        return JSON.stringify({ prefix: this.prefix, value });
      },
      parse: JSON.parse,
    };

    const dataTag = serializeSsrData('hello', { serializer: statefulSerializer });
    expect(dataTag).toContain('"prefix":"custom:"');
    expect(dataTag).toContain('"value":"hello"');

    const island = renderIsland('recv', () => div({ txt: 'ok' }), {
      props: { name: 'world' },
      serializer: statefulSerializer,
    });
    expect(island.html).toContain(
      'data-island-props="{&quot;prefix&quot;:&quot;custom:&quot;,&quot;value&quot;:{&quot;name&quot;:&quot;world&quot;}}"',
    );
  });

  it('uses quote-aware opening-tag and attribute merging for html/body attrs', () => {
    const template =
      '<html lang="en" data-note="choose lang now" data-theme="light" data-theme-color="blue"><head></head><body title="a > b" class=\'old\'><!--ssr-outlet--></body></html>';
    const doc = renderDocument({
      template,
      lang: 'fr',
      html: '<p>ok</p>',
      head: {
        htmlAttrs: { 'data-theme': 'dark' },
        bodyAttrs: { class: 'new' },
      },
    });

    expect(doc).toContain('<html data-note="choose lang now" data-theme-color="blue" data-theme="dark" lang="fr">');
    expect(doc).toContain('<body title="a > b" class="new">');

    const removed = renderDocument({
      template: '<html data-theme="light" data-theme-color="blue"><head></head><body><!--ssr-outlet--></body></html>',
      html: '<p>ok</p>',
      head: {
        htmlAttrs: { 'data-theme': false },
      },
    });
    expect(removed).toContain('<html data-theme-color="blue">');
  });

  it('throws clear errors when requested head, data, or scripts lack an insertion point', () => {
    expect(() =>
      renderDocument({
        template: '<div><!--ssr-outlet--></div>',
        html: '<p>ok</p>',
        head: { title: 'Missing head' },
      }),
    ).toThrow(/ssr-head|<\/head>/);

    expect(() =>
      renderDocument({
        template: '<div><!--ssr-outlet--></div>',
        html: '<p>ok</p>',
        data: { a: 1 },
      }),
    ).toThrow(/ssr-data|<\/body>/);

    expect(() =>
      renderDocument({
        template: '<div><!--ssr-outlet--></div>',
        html: '<p>ok</p>',
        scripts: ['/entry.js'],
      }),
    ).toThrow(/ssr-scripts|<\/body>/);

    const explicitMarkers = renderDocument({
      template: '<!--ssr-head--><!--ssr-outlet--><!--ssr-data--><!--ssr-scripts-->',
      html: '<p>ok</p>',
      head: { title: 'Explicit' },
      data: { ok: true },
      scripts: ['/entry.js'],
    });
    expect(explicitMarkers).toContain('<title>Explicit</title>');
    expect(explicitMarkers).toContain('__CONTROL_SSR_DATA__');
    expect(explicitMarkers).toContain('<script type="module" src="/entry.js"></script>');
  });

  it('handles Turkish İ expansion, skips comments/script/style in findOpeningTag, and honors case-insensitive lang precedence', () => {
    const template = [
      '<!DOCTYPE html>',
      '<!-- İstanbul <html lang="fake"> <body class="fake"> -->',
      '<html lang="en">',
      '<head>',
      '<style>/* <body class="in-style"> */</style>',
      '<script>const fake = "<html lang=\\"x\\"><body class=\\"in-script\\">";</script>',
      '</head>',
      '<body><!--ssr-outlet--></body>',
      '</html>',
    ].join('\n');

    const doc = renderDocument({
      template,
      lang: 'fr',
      html: '<p>ok</p>',
      head: {
        htmlAttrs: { LANG: 'de' },
        bodyAttrs: { class: 'real-body' },
      },
    });

    expect(doc).toContain('<html LANG="de">');
    expect(doc).not.toContain('lang="fr"');
    expect(doc).toContain('<body class="real-body">');
    expect(doc).toContain('<!-- İstanbul <html lang="fake"> <body class="fake"> -->');
    expect(doc).toContain('const fake = "<html lang=\\"x\\"><body class=\\"in-script\\">";');

    const undefLangDoc = renderDocument({
      template: '<html lang="en"><head></head><body><!--ssr-outlet--></body></html>',
      lang: 'es',
      html: '<p>hola</p>',
      head: { htmlAttrs: { LANG: undefined } },
    });
    expect(undefLangDoc).toContain('<html lang="es">');
  });

  it('rejects empty or double-dash island names with RangeError before boundary construction', () => {
    expect(() => renderIsland('', () => div({ txt: 'x' }))).toThrow(RangeError);
    expect(() => renderIsland('hero--v2', () => div({ txt: 'x' }))).toThrow(RangeError);
    expect(() => renderIsland('bad name', () => div({ txt: 'x' }))).toThrow(RangeError);
  });

  it('supports instanceof branding for SsrRedirectError and SsrNotFoundError across reloaded module copies', async () => {
    let thrownRedirect: unknown;
    let thrownNotFound: unknown;
    try {
      redirect('/target', 307);
    } catch (err) {
      thrownRedirect = err;
    }
    try {
      notFound('missing');
    } catch (err) {
      thrownNotFound = err;
    }

    vi.resetModules();
    const freshErrors = await import('../shared/errors.js');
    expect(thrownRedirect).toBeInstanceOf(freshErrors.SsrRedirectError);
    expect(thrownNotFound).toBeInstanceOf(freshErrors.SsrNotFoundError);
    expect(new freshErrors.SsrRedirectError('/other')).toBeInstanceOf(SsrRedirectError);
    expect(new freshErrors.SsrNotFoundError('gone')).toBeInstanceOf(SsrNotFoundError);
  });

  it('skips comments, <script>, and <style> when locating closing </head> and </body> tags', () => {
    const template = [
      '<html>',
      '<head>',
      '<!-- </head> -->',
      '<style>/* </head> */</style>',
      '<script>const text = "</head>";</script>',
      '</head>',
      '<body>',
      '<!-- </body> -->',
      '<style>/* </body> */</style>',
      '<script>const x = "</body>";</script>',
      '<!--ssr-outlet-->',
      '</body>',
      '</html>',
    ].join('\n');

    const doc = renderDocument({
      template,
      html: '<main>ok</main>',
      head: { title: 'Safe' },
      data: { ok: true },
      scripts: ['/app.js'],
    });

    expect(doc).toContain('<script>const text = "</head>";</script>\n<title>Safe</title>\n</head>');
    expect(doc).toContain('<script>const x = "</body>";</script>\n<main>ok</main>\n<script id="__CONTROL_SSR_DATA__"');
    expect(doc.endsWith('<script type="module" src="/app.js"></script>\n</body>\n</html>')).toBe(true);
  });

  it('ignores placeholders inside script/style/attributes and closing tags inside quoted attributes', () => {
    const template = [
      '<html>',
      '<head>',
      '<meta name="trap" content="</head>">',
      '<meta name="outlet-trap" content="<!--ssr-outlet-->">',
      '<style>/* <!--ssr-outlet--> */</style>',
      '<script>const x = "<!--ssr-outlet-->";</script>',
      '</head>',
      '<body>',
      '<div data-end="</body>">header</div>',
      '<div id="app"><!--ssr-outlet--></div>',
      '</body>',
      '</html>',
    ].join('\n');

    const doc = renderDocument({
      template,
      html: '<main>REAL</main>',
      head: { title: 'ContextAware' },
      data: { ok: true },
      scripts: ['/entry.js'],
    });

    expect(doc).toContain('<meta name="trap" content="</head>">');
    expect(doc).toContain('<script>const x = "<!--ssr-outlet-->";</script>\n<title>ContextAware</title>\n</head>');
    expect(doc).toContain('<div data-end="</body>">header</div>');
    expect(doc).toContain('<div id="app"><main>REAL</main></div>');
    expect(doc.endsWith('<script type="module" src="/entry.js"></script>\n</body>\n</html>')).toBe(true);
  });

  it('does not treat apostrophes inside unquoted attribute values as opening quoted strings', () => {
    const template = "<div title=it's></div><!--ssr-outlet-->";
    const doc = renderDocument({
      template,
      html: '<main>OK</main>',
    });
    expect(doc).toBe("<div title=it's></div><main>OK</main>");
  });

  it('ignores placeholders and closing tags inside <textarea> and <title>', () => {
    const template = [
      '<html>',
      '<head>',
      '<title><!--ssr-outlet--> </head></title>',
      '</head>',
      '<body>',
      '<textarea><!--ssr-outlet--> </body></textarea>',
      '<div id="app"><!--ssr-outlet--></div>',
      '</body>',
      '</html>',
    ].join('\n');

    const doc = renderDocument({
      template,
      html: '<main>REAL</main>',
      head: { meta: [{ name: 'test', content: '1' }] },
      data: { ok: true },
      scripts: ['/entry.js'],
    });

    expect(doc).toContain('<title><!--ssr-outlet--> </head></title>');
    expect(doc).toContain('<textarea><!--ssr-outlet--> </body></textarea>');
    expect(doc).toContain('<meta name="test" content="1">\n</head>');
    expect(doc).toContain('<div id="app"><main>REAL</main></div>');
    expect(doc.endsWith('<script type="module" src="/entry.js"></script>\n</body>\n</html>')).toBe(true);
  });

  it('uses the same template boundaries for attributes, markers and fallback tags', () => {
    const fake = '<html><body><!--ssr-head--><!--ssr-outlet--><!--ssr-data--><!--ssr-scripts--></head></body>';
    const prefix = `<svg><![CDATA[${fake}]]><title/><foreignObject><iframe/>${fake}</iframe></foreignObject></svg>`;
    const template = `${prefix}<HTML><head></head><body><!--ssr-outlet--><!--ssr-outlet--></body></HTML>`;
    const doc = renderDocument({
      template,
      html: '<main>OK</main>',
      lang: 'en',
      head: { title: 'Real', bodyAttrs: { id: 'real' } },
      data: { ok: true },
      scripts: ['/client.js'],
    });
    expect(doc.startsWith(prefix)).toBe(true);
    expect(doc).toContain('<html lang="en"><head><title>Real</title>\n</head>');
    expect(doc).toContain('<body id="real"><main>OK</main><!--ssr-outlet-->');
    expect(doc).toContain('{"ok":true}</script>\n<script type="module" src="/client.js"></script>\n</body>');
  });

  it('encodes island scope segments unambiguously to prevent name/instanceId collisions', () => {
    const build = () => div({ txt: 'x' });
    const a = renderIsland('Card', build, { instanceId: 'a:0' });
    const b = renderIsland('Card:x', build);
    const scopeA = /data-island-scope="([^"]+)"/.exec(a.html)?.[1];
    const scopeB = /data-island-scope="([^"]+)"/.exec(b.html)?.[1];
    expect(scopeA).toBeTruthy();
    expect(scopeB).toBeTruthy();
    expect(scopeA).not.toBe(scopeB);
  });

  it('handles self-closing SVG/MathML <title/>, <style/>, and <script/> before ssr-outlet', () => {
    for (const tag of ['title', 'style', 'script'] as const) {
      const svgTemplate = `<html><body><svg><${tag}/></svg><div><!--ssr-outlet--></div></body></html>`;
      expect(renderDocument({ template: svgTemplate, html: '<main>App</main>' })).toBe(
        `<html><body><svg><${tag}/></svg><div><main>App</main></div></body></html>`,
      );
      const mathTemplate = `<html><body><math><${tag}/></math><div><!--ssr-outlet--></div></body></html>`;
      expect(renderDocument({ template: mathTemplate, html: '<main>App</main>' })).toBe(
        `<html><body><math><${tag}/></math><div><main>App</main></div></body></html>`,
      );
    }
  });
});
