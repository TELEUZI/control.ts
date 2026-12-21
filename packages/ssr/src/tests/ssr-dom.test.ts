import { clipPath, defs, g, linearGradient, path, stop, svg } from '@control.ts/control/svg';
import { a, br, button, div, form, img, input, label, optgroup, option, select, span, textarea } from '@control.ts/min';
import { $, div$, li$, syncKeyedList, ul$ } from '@control.ts/signals';
import { describe, expect, it, vi } from 'vitest';

import {
  createId,
  getActiveSsrContext,
  hydrationBoundary,
  isServer,
  setClientSsrContextProvider,
  setServerSsrContextProvider,
} from '../index';
import { renderIsland, renderToString, SsrDocument, SsrHtmlElement, SsrNode, SVG_NAMESPACE } from '../server';
import { getServerSsrContextProvider } from '../shared/context';

describe('SsrDocument & DOM parity (pure Node)', () => {
  it('never defines globalThis.window and reports isServer() === true', () => {
    const result = renderToString(() => {
      expect(typeof window).toBe('undefined');
      expect(isServer()).toBe(true);
      return div({ txt: 'server-only' });
    });
    expect(result.html).toBe('<div>server-only</div>');
    expect(result.nodeCount).toBe(1);
    expect(typeof window).toBe('undefined');
  });

  it('reflects standard HTML, aliased, boolean, and enumerated boolean properties', () => {
    const { html } = renderToString(() =>
      form(
        { noValidate: true, action: '/submit', method: 'post', role: 'search' },
        label({ htmlFor: 'email-input', txt: 'Email' }),
        input({
          id: 'email-input',
          name: 'email',
          type: 'email',
          placeholder: 'you@example.com',
          value: 'ada@example.com',
          required: true,
          disabled: false,
          readOnly: true,
          tabIndex: 2,
          maxLength: 100,
          minLength: 3,
          inputMode: 'email',
          enterKeyHint: 'send',
          draggable: false,
          spellcheck: false,
        }),
        input({ type: 'checkbox', name: 'agree', checked: true }),
        input({ type: 'checkbox', name: 'optOut', checked: false }),
        input({ type: 'file', name: 'avatar', value: 'C:\\secret.txt' }),
        a({ href: '/docs', target: '_blank', rel: 'noopener', txt: 'Docs' }),
        img({ src: '/logo.png', alt: 'Logo', width: 120, height: 40, loading: 'lazy' }),
        br({}),
        button({ type: 'submit', disabled: true, txt: 'Send' }),
      ),
    );

    expect(html).toContain('<form novalidate action="/submit" method="post" role="search">');
    expect(html).toContain('<label for="email-input">Email</label>');
    expect(html).toContain('type="email"');
    expect(html).toContain('value="ada@example.com"');
    expect(html).toContain(' required');
    expect(html).not.toMatch(/<input id="email-input"[^>]*\bdisabled\b/);
    expect(html).toContain(' readonly');
    expect(html).toContain('tabindex="2"');
    expect(html).toContain('maxlength="100"');
    expect(html).toContain('minlength="3"');
    expect(html).toContain('inputmode="email"');
    expect(html).toContain('enterkeyhint="send"');
    expect(html).toContain('draggable="false"');
    expect(html).toContain('spellcheck="false"');
    expect(html).toContain('<input type="checkbox" name="agree" checked>');
    expect(html).toContain('<input type="checkbox" name="optOut">');
    expect(html).toContain('<input type="file" name="avatar">');
    expect(html).not.toContain('secret.txt');
    expect(html).toContain('<a href="/docs" target="_blank" rel="noopener">Docs</a>');
    expect(html).toContain('<img src="/logo.png" alt="Logo" width="120" height="40" loading="lazy">');
    expect(html).toContain('<br>');
    expect(html).not.toContain('</br>');
    expect(html).not.toContain('</img>');
    expect(html).not.toContain('</input>');
    expect(html).toContain('<button type="submit" disabled>Send</button>');
  });

  it('serializes textarea.value as escaped inner text and select.value as matching option[selected]', () => {
    const { html } = renderToString(() =>
      div(
        {},
        textarea({ name: 'bio', rows: 4, cols: 40, value: '<b>hello</b> & "world"' }),
        select(
          { name: 'role', value: 'admin' },
          option({ value: 'viewer', txt: 'Viewer' }),
          optgroup({ label: 'Privileged' }, option({ value: 'admin', txt: 'Admin' })),
          option({ value: 'guest', selected: true, txt: 'Guest' }),
        ),
      ),
    );

    expect(html).toContain('<textarea name="bio" rows="4" cols="40">&lt;b&gt;hello&lt;/b&gt; &amp; "world"</textarea>');
    expect(html).not.toContain('<textarea name="bio" value=');
    expect(html).not.toContain('<select name="role" value=');
    expect(html).toContain('<option value="viewer">Viewer</option>');
    expect(html).toContain('<option value="admin" selected>Admin</option>');
    expect(html).toContain('<option value="guest">Guest</option>');
  });

  it('supports SsrStyleDeclaration camelCase, kebab-case deduplication, and custom properties', () => {
    const { html } = renderToString(() => {
      const el = div({
        style: {
          backgroundColor: 'red',
          fontWeight: '600',
          '--accent-color': '#09f',
          webkitLineClamp: '2',
        },
      });
      el.style.setProperty('background-color', 'blue');
      el.style.setProperty('--remove-me', 'gone');
      el.style.removeProperty('--remove-me');
      expect(el.style.getPropertyValue('--accent-color')).toBe('#09f');
      expect(el.style.getPropertyValue('background-color')).toBe('blue');
      expect(el.style.getPropertyValue('--remove-me')).toBe('');
      return el;
    });

    expect(html).toContain('background-color: blue');
    expect(html).not.toContain('background-color: red');
    expect(html).toContain('font-weight: 600');
    expect(html).toContain('--accent-color: #09f');
    expect(html).toContain('-webkit-line-clamp: 2');
    expect(html).not.toContain('--remove-me');
  });

  it('supports classList, dataset, textContent clearing, and compareDocumentPosition', () => {
    const doc = new SsrDocument();
    const root = doc.createElement('div');
    const aEl = doc.createElement('span');
    const bEl = doc.createElement('span');
    const nested = doc.createElement('em');
    const detached = doc.createElement('p');

    root.classList.add('one', 'two');
    root.classList.toggle('two');
    root.classList.toggle('three', true);
    expect(root.classList.contains('one')).toBe(true);
    expect(root.classList.contains('two')).toBe(false);
    expect(root.className).toBe('one three');

    root.dataset.userId = '42';
    expect(root.getAttribute('data-user-id')).toBe('42');
    expect(root.dataset.userId).toBe('42');
    delete root.dataset.userId;
    expect(root.hasAttribute('data-user-id')).toBe(false);

    aEl.textContent = 'non-empty';
    expect(aEl.childNodes.length).toBe(1);
    aEl.textContent = '';
    expect(aEl.childNodes.length).toBe(0);

    aEl.appendChild(nested);
    root.append(aEl, bEl);

    expect(root.contains(nested)).toBe(true);
    expect(root.contains(detached)).toBe(false);
    expect(aEl.compareDocumentPosition(aEl)).toBe(0);
    expect(aEl.compareDocumentPosition(bEl) & SsrNode.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(bEl.compareDocumentPosition(aEl) & SsrNode.DOCUMENT_POSITION_PRECEDING).not.toBe(0);
    expect(root.compareDocumentPosition(nested) & SsrNode.DOCUMENT_POSITION_CONTAINED_BY).not.toBe(0);
    expect(nested.compareDocumentPosition(root) & SsrNode.DOCUMENT_POSITION_CONTAINS).not.toBe(0);
    expect(root.compareDocumentPosition(detached) & SsrNode.DOCUMENT_POSITION_DISCONNECTED).not.toBe(0);
  });

  it('preserves SVG tag/attr casing, emits root xmlns, and always emits closing tags', () => {
    const { html } = renderToString(() => {
      const wrapper = div({});
      wrapper.append(
        svg(
          { viewBox: '0 0 100 100', preserveAspectRatio: 'xMidYMid meet', className: 'icon' },
          defs(
            {},
            linearGradient(
              { id: 'grad', gradientUnits: 'userSpaceOnUse' },
              stop({ offset: '0%', 'stop-color': '#fff' }),
            ),
            clipPath({ id: 'clip', clipPathUnits: 'objectBoundingBox' }),
          ),
          g({ 'clip-path': 'url(#clip)' }, path({ d: 'M0 0 L10 10' })),
        ),
      );
      return wrapper;
    });

    expect(html).toContain(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" class="icon">',
    );
    expect(html).toContain('<linearGradient id="grad" gradientUnits="userSpaceOnUse">');
    expect(html).toContain('</linearGradient>');
    expect(html).toContain('<clipPath id="clip" clipPathUnits="objectBoundingBox"></clipPath>');
    expect(html).toContain('<path d="M0 0 L10 10"></path>');
    expect(html).not.toContain('/>');
  });

  it('renders signals, conditional branches, hydration markers, createId, and syncKeyedList', () => {
    const items = $([
      { id: 1, name: 'Alpha' },
      { id: 2, name: 'Beta' },
    ]);
    const showBanner = $(true);
    const title = $('Hello');

    const { html } = renderToString(
      () => {
        const list = hydrationBoundary('p:list', () => {
          const ul = ul$({});
          syncKeyedList(ul, {
            items,
            key: (item) => item.id,
            render: (item) => li$({ 'data-key': item.id, txt: item.name }),
          });
          return ul;
        });

        const fieldId = createId('name');
        return div$(
          { 'data-testid': 'app' },
          span({ id: fieldId, txt: title.value }),
          () => (showBanner.value ? div$({ txt: 'Banner!' }) : null),
          list,
        );
      },
      { hydrate: true },
    );

    expect(html).toContain('id="name-0"');
    expect(html).toContain('<!--ch:');
    expect(html).toContain('Banner!');
    expect(html).toContain('<ul data-ch="p%3Alist:0">');
    expect(html).toContain('<li data-ch="p%3Alist:1" data-key="1">Alpha</li>');
    expect(html).toContain('<li data-ch="p%3Alist:2" data-key="2">Beta</li>');
  });

  it('renders Astro-style islands with scoped markers and escaped props', () => {
    const { html } = renderIsland('counter', () => button({ txt: '0' }), {
      hydrate: 'visible',
      media: '(min-width: 768px)',
      props: { label: 'Clicks "here" & <now>', initial: 5 },
    });

    expect(html).toContain(
      '<div data-control-island="counter" data-island-scope="i:counter:a:0" data-hydrate="visible"',
    );
    expect(html).toContain('data-hydrate-media="(min-width: 768px)"');
    expect(html).toContain(
      'data-island-props="{&quot;label&quot;:&quot;Clicks \\&quot;here\\&quot; &amp; &lt;now&gt;&quot;,&quot;initial&quot;:5}"',
    );
    expect(html).toContain('<button data-ch="i:counter:a:0:0">0</button>');
  });

  it('generates unique scopes and IDs for repeated islands (per-document, standalone, and explicit instanceId)', () => {
    const buildCard = () => {
      const id = createId('field');
      return div({}, label({ htmlFor: id, txt: 'Name' }), input({ id, type: 'text' }));
    };

    const inDoc = renderToString(
      () => {
        const wrapper = div({});
        const first = renderIsland('Card', buildCard);
        const second = renderIsland('Card', buildCard);
        wrapper.setAttribute('data-first', first.html);
        wrapper.setAttribute('data-second', second.html);
        expect(first.html).toContain('data-island-scope="i:Card:a:0"');
        expect(first.html).toContain('id="i:Card:a:0:field-0"');
        expect(second.html).toContain('data-island-scope="i:Card:a:1"');
        expect(second.html).toContain('id="i:Card:a:1:field-0"');
        return wrapper;
      },
      { hydrate: true },
    );
    expect(inDoc.html).toContain('data-first=');

    // Standalone calls without context are pure/deterministic.
    const s1 = renderIsland('StandaloneCard', buildCard).html;
    const s2 = renderIsland('StandaloneCard', buildCard).html;
    expect(s1).toContain('data-island-scope="i:StandaloneCard:a:0"');
    expect(s1).toContain('id="i:StandaloneCard:a:0:field-0"');
    expect(s2).toContain('data-island-scope="i:StandaloneCard:a:0"');
    expect(s2).toContain('id="i:StandaloneCard:a:0:field-0"');

    const explicit = renderIsland('StandaloneCard', buildCard, { instanceId: 'hero' }).html;
    expect(explicit).toContain('data-island-scope="i:StandaloneCard:x:hero"');
    expect(explicit).toContain('id="i:StandaloneCard:x:hero:field-0"');
    expect(() => renderIsland('StandaloneCard', buildCard, { instanceId: 'bad scope' })).toThrow(RangeError);
  });

  it('serializes defaultValue, defaultChecked, and defaultSelected properly with live values taking precedence', () => {
    const { html } = renderToString(() =>
      div(
        {},
        input({ type: 'text', defaultValue: 'def-text' }),
        input({ type: 'text', defaultValue: 'def-overridden', value: 'live-text' }),
        input({ type: 'file', defaultValue: 'C:\\secret.txt' }),
        input({ type: 'checkbox', defaultChecked: true }),
        input({ type: 'checkbox', defaultChecked: true, checked: false }),
        input({ type: 'checkbox', checked: true, defaultChecked: false }),
        textarea({ defaultValue: 'def-area' }),
        textarea({ defaultValue: 'def-area-ignored', value: 'live-area' }),
        select(
          {},
          option({ value: 'a', defaultSelected: true, txt: 'A' }),
          option({ value: 'b', defaultSelected: true, selected: false, txt: 'B' }),
          option({ value: 'c', selected: true, defaultSelected: false, txt: 'C' }),
        ),
      ),
    );

    expect(html).not.toContain('defaultvalue');
    expect(html).not.toContain('defaultchecked');
    expect(html).not.toContain('defaultselected');
    expect(html).toContain('<input type="text" value="def-text">');
    expect(html).toContain('<input type="text" value="live-text">');
    expect(html).toContain('<input type="file">');
    expect(html).not.toContain('secret.txt');
    expect(html).toContain('<input type="checkbox" checked>');
    expect(html).toContain('<textarea>def-area</textarea>');
    expect(html).toContain('<textarea>live-area</textarea>');
    expect(html).toContain('<option value="a" selected>A</option>');
    expect(html).toContain('<option value="b">B</option>');
    expect(html).toContain('<option value="c" selected>C</option>');
  });

  it('composes nested hydrationBoundary scopes hierarchically and rejects invalid scopes', () => {
    const { html } = renderToString(
      () =>
        hydrationBoundary('page', () => {
          const outerId = createId('x');
          const inner = hydrationBoundary('sidebar', () => {
            const innerId = createId('y');
            return span({ id: innerId, txt: 'nested' });
          });
          return div({ id: outerId }, inner);
        }),
      { hydrate: true },
    );

    expect(html).toContain('<div data-ch="page:0" id="page:x-0">');
    expect(html).toContain('<span data-ch="page/sidebar:0" id="page/sidebar:y-0">nested</span>');

    const doc = new SsrDocument();
    expect(() => doc.runInBoundary('', () => undefined)).toThrow(RangeError);
    expect(() => doc.runInBoundary('bad scope', () => undefined)).toThrow(RangeError);
    expect(() => doc.runInBoundary('bad\nscope', () => undefined)).toThrow(RangeError);
    expect(() => doc.runInBoundary('card--featured', () => undefined)).toThrow(RangeError);
    expect(() => renderToString(() => hydrationBoundary('card--featured', () => div({})))).toThrow(RangeError);
  });

  it('ignores comment nodes in textContent, supports insertBefore(node, undefined), dataset `in`, classList.replace dedupe, textarea/select value, and SVG raw style', () => {
    const doc = new SsrDocument();
    const el = doc.createElement('div');
    const first = doc.createTextNode('hello ');
    const comment = doc.createComment('ch:0');
    const second = doc.createTextNode('world');
    el.insertBefore(first, undefined);
    el.insertBefore(comment, null);
    el.appendChild(second);
    expect(el.textContent).toBe('hello world');

    el.dataset.userId = '7';
    expect('userId' in el.dataset).toBe(true);
    expect('missingKey' in el.dataset).toBe(false);

    el.classList.add('a', 'b', 'c');
    expect(el.classList.replace('a', 'c')).toBe(true);
    expect(el.className).toBe('b c');

    const ta = doc.createElement('textarea');
    ta.textContent = 'initial text';
    expect(ta.value).toBe('initial text');
    ta.value = 'override';
    expect(ta.value).toBe('override');

    const sel = doc.createElement('select');
    const opt1 = doc.createElement('option');
    opt1.setAttribute('value', 'first');
    const opt2 = doc.createElement('option');
    opt2.setAttribute('value', 'second');
    opt2.selected = true;
    sel.append(opt1, opt2);
    expect(sel.value).toBe('second');

    const svgStyle = doc.createElementNS(SVG_NAMESPACE, 'style');
    svgStyle.textContent = 'g > path { fill: red; }</style>';
    expect(svgStyle.outerHTML).toBe('<style>g &gt; path { fill: red; }&lt;/style&gt;</style>');
  });

  it('escapes HTML inside SVG style and script elements to prevent XSS', () => {
    const doc = new SsrDocument();
    const payload = '<img src=x onerror=alert(1)>';

    const svgStyle = doc.createElementNS(SVG_NAMESPACE, 'style');
    svgStyle.textContent = payload;
    expect(svgStyle.outerHTML).toBe('<style>&lt;img src=x onerror=alert(1)&gt;</style>');

    const svgScript = doc.createElementNS(SVG_NAMESPACE, 'script');
    svgScript.textContent = payload;
    expect(svgScript.outerHTML).toBe('<script>&lt;img src=x onerror=alert(1)&gt;</script>');
  });

  it('preserves leading newline, CRLF, and CR in textarea and keeps normal values unchanged', () => {
    const leadingNewline = renderToString(() => textarea({ value: '\nhello' }));
    expect(leadingNewline.html).toBe('<textarea>\n\nhello</textarea>');

    const leadingCrlf = renderToString(() => textarea({ value: '\r\nhello' }));
    expect(leadingCrlf.html).toBe('<textarea>\n\r\nhello</textarea>');

    const leadingCr = renderToString(() => textarea({ value: '\rhello' }));
    expect(leadingCr.html).toBe('<textarea>\n\rhello</textarea>');

    const plain = renderToString(() => textarea({ value: 'hello' }));
    expect(plain.html).toBe('<textarea>hello</textarea>');

    const doc = new SsrDocument();
    const ta = doc.createElement('textarea');
    ta.textContent = '\nfrom-child';
    expect(ta.outerHTML).toBe('<textarea>\n\nfrom-child</textarea>');
  });

  it('handles SsrNode.replaceWith when argument list includes this', () => {
    const doc = new SsrDocument();
    const parent = doc.createElement('div');
    const aEl = doc.createElement('span');
    aEl.textContent = 'a';
    const selfEl = doc.createElement('span');
    selfEl.textContent = 'self';
    const bEl = doc.createElement('span');
    bEl.textContent = 'b';

    parent.appendChild(selfEl);
    selfEl.replaceWith(selfEl);
    expect(parent.childNodes).toEqual([selfEl]);
    expect(selfEl.parentNode).toBe(parent);

    selfEl.replaceWith(aEl, selfEl, bEl);
    expect(parent.childNodes).toEqual([aEl, selfEl, bEl]);
    expect(aEl.parentNode).toBe(parent);
    expect(selfEl.parentNode).toBe(parent);
    expect(bEl.parentNode).toBe(parent);
    expect(parent.outerHTML).toBe('<div><span>a</span><span>self</span><span>b</span></div>');
  });

  it('strips CSS comments and supports setProperty priority / getPropertyPriority', () => {
    const doc = new SsrDocument();
    const el = doc.createElement('div');

    el.style.cssText = '/* theme */ color: red; background: blue';
    expect(el.style.getPropertyValue('color')).toBe('red');
    expect(el.style.getPropertyValue('background')).toBe('blue');

    el.style.cssText = 'content: "/* not a comment */"; color: /* inline */ green; /* unclosed';
    expect(el.style.getPropertyValue('content')).toBe('"/* not a comment */"');
    expect(el.style.getPropertyValue('color')).toBe('green');

    el.style.cssText = 'color: red !important; content: "a !important"; margin: 0';
    expect(el.style.getPropertyValue('color')).toBe('red');
    expect(el.style.getPropertyPriority('color')).toBe('important');
    expect(el.style.getPropertyValue('content')).toBe('"a !important"');
    expect(el.style.getPropertyPriority('content')).toBe('');
    expect(el.style.toCssText()).toContain('color: red !important');
    expect(el.style.toCssText()).not.toContain('a !important !important');

    el.style.setProperty('color', 'blue');
    expect(el.style.getPropertyValue('color')).toBe('blue');
    expect(el.style.getPropertyPriority('color')).toBe('');
    expect(el.style.toCssText()).toContain('color: blue;');
    expect(el.style.toCssText()).not.toContain('color: blue !important');

    el.style.setProperty('--accent', '#09f', 'IMPORTANT');
    expect(el.style.getPropertyPriority('--accent')).toBe('important');
    expect(el.style.toCssText()).toContain('--accent: #09f !important');

    el.style.removeProperty('--accent');
    expect(el.style.getPropertyPriority('--accent')).toBe('');

    el.style.cssText = 'border: 1px/*c*/solid red';
    expect(el.style.getPropertyValue('border')).toBe('1px solid red');
    expect(el.style.toCssText()).toBe('border: 1px solid red');
  });

  it('supports float twin, drops stale !important on direct assignment, and keeps vendor twin getPropertyValue consistent with toCssText()', () => {
    const { html } = renderToString(() => {
      const el = div({ style: { float: 'left' } });
      expect(el.style.getPropertyValue('float')).toBe('left');
      expect(el.style.removeProperty('float')).toBe('left');
      expect(el.style.getPropertyValue('float')).toBe('');
      expect(el.style.cssText).toBe('');

      el.style.setProperty('float', 'right', 'important');
      expect(el.style.getPropertyValue('float')).toBe('right');
      expect(el.style.getPropertyPriority('float')).toBe('important');
      el.style.float = 'none';
      expect(el.style.getPropertyValue('float')).toBe('none');
      expect(el.style.getPropertyPriority('float')).toBe('');
      expect(el.style.cssText).toBe('float: none');

      el.style.setProperty('color', 'red', 'important');
      expect(el.style.getPropertyPriority('color')).toBe('important');
      el.style.color = '';
      expect(el.style.getPropertyPriority('color')).toBe('');
      expect(el.style.cssText).not.toContain('!important');

      el.style.setProperty('color', 'red', 'important');
      el.style.color = 'green';
      expect(el.style.getPropertyPriority('color')).toBe('');
      expect(el.style.cssText).toContain('color: green');
      expect(el.style.cssText).not.toContain('!important');

      el.style.setProperty('-webkit-transform', 'scale(1)');
      el.style.webkitTransform = 'scale(2)';
      expect(el.style.getPropertyValue('-webkit-transform')).toBe('scale(2)');
      expect(el.style.cssText).toContain('-webkit-transform: scale(2)');

      return el;
    });

    expect(html).toContain('float: none');
    expect(html).toContain('color: green');
    expect(html).toContain('-webkit-transform: scale(2)');
    expect(html).not.toContain('!important');
  });

  it('shares ambient runtime, ALS store, and constructors across reloaded module copies', async () => {
    const docGetterBefore = Object.getOwnPropertyDescriptor(globalThis, 'document')?.get;
    vi.resetModules();
    const freshServer = await import('../server.js');

    expect(freshServer.SsrDocument).toBe(SsrDocument);
    expect(freshServer.SsrNode).toBe(SsrNode);
    expect(freshServer.SsrHtmlElement).toBe(SsrHtmlElement);

    freshServer.ensureAmbientSsrDom();
    const docGetterAfter = Object.getOwnPropertyDescriptor(globalThis, 'document')?.get;
    expect(docGetterAfter).toBe(docGetterBefore);

    let crossCopyDoc: unknown;
    let activeGlobalDoc: unknown;
    renderToString(() => {
      crossCopyDoc = freshServer.getActiveSsrDocument();
      activeGlobalDoc = document;
      freshServer.ensureAmbientSsrDom();
      return div({ txt: 'shared' });
    });
    expect(crossCopyDoc).toBe(activeGlobalDoc);
    expect(crossCopyDoc).toBeInstanceOf(SsrDocument);
    expect(Object.getOwnPropertyDescriptor(globalThis, 'document')?.get).toBe(docGetterBefore);
  });

  it('keeps reflected HTML properties synced with setAttribute/getAttribute/hasAttribute/removeAttribute and ignores on*/object expandos', () => {
    const doc = new SsrDocument();
    const link = doc.createElement('a');
    link.setAttribute('href', '/initial');
    expect(link.href).toBe('/initial');
    link.href = '/updated';
    expect(link.getAttribute('href')).toBe('/updated');
    expect(link.hasAttribute('href')).toBe(true);
    link.removeAttribute('href');
    expect(link.hasAttribute('href')).toBe(false);
    expect(link.href).toBe('');

    const ownProps = link as unknown as Record<string, unknown>;
    ownProps.onclick = 'alert(1)';
    ownProps.onmouseover = 'evil()';
    ownProps.meta = { nested: true };
    const html = link.outerHTML;
    expect(html).not.toContain('onclick');
    expect(html).not.toContain('onmouseover');
    expect(html).not.toContain('[object Object]');
  });

  it('hardens SsrStyleDeclaration for vendor prefixes, cssFloat, prototype safety, case-insensitivity, and data: URIs', () => {
    const doc = new SsrDocument();
    const el = doc.createElement('div');
    el.style.WebkitTransform = 'scale(1)';
    el.style.MozAppearance = 'none';
    el.style.MsFlex = '1';
    el.style.OTransform = 'rotate(0deg)';
    el.style.cssFloat = 'left';
    el.style.setProperty('COLOR', 'rebeccapurple');
    el.style.setProperty('-webkit-line-clamp', '3');
    el.style.setProperty('to-css-text', 'safe');
    el.style.setProperty('constructor', 'safe');

    expect(typeof el.style.toCssText).toBe('function');
    expect(el.style.getPropertyValue('color')).toBe('rebeccapurple');
    expect(el.style.getPropertyValue('float')).toBe('left');
    expect(el.style.getPropertyValue('to-css-text')).toBe('safe');

    const css = el.style.toCssText();
    expect(css).toContain('-webkit-transform: scale(1)');
    expect(css).not.toContain('--webkit-transform');
    expect(css).toContain('-moz-appearance: none');
    expect(css).toContain('-ms-flex: 1');
    expect(css).toContain('-o-transform: rotate(0deg)');
    expect(css).toContain('float: left');
    expect(css).toContain('color: rebeccapurple');
    expect(css).toContain('-webkit-line-clamp: 3');

    el.style.cssText = 'background-image: url("data:image/svg+xml;utf8,<svg></svg>"); color: green';
    expect(el.style.getPropertyValue('background-image')).toBe('url("data:image/svg+xml;utf8,<svg></svg>")');
    expect(el.style.getPropertyValue('color')).toBe('green');
  });

  it('supports mixed jsdom-like configurable globalThis.HTMLElement and globalThis.document', async () => {
    const g = globalThis as Record<string, unknown>;
    const prevHtmlDesc = Object.getOwnPropertyDescriptor(g, 'HTMLElement');
    const prevDocDesc = Object.getOwnPropertyDescriptor(g, 'document');
    const fakeOriginalDoc = { nodeName: '#fake-doc' };
    class FakeHtmlElement {}

    Object.defineProperty(g, 'HTMLElement', {
      value: FakeHtmlElement,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(g, 'document', {
      value: fakeOriginalDoc,
      configurable: true,
      writable: true,
    });

    try {
      vi.resetModules();
      const freshServer = await import('../server.js');
      let insideInstanceof = false;
      let insideDocWasSsr = false;

      freshServer.renderToString(() => {
        const el = document.createElement('div');
        insideInstanceof = el instanceof HTMLElement;
        insideDocWasSsr = document instanceof freshServer.SsrDocument;
        return el;
      });

      expect(insideInstanceof).toBe(true);
      expect(insideDocWasSsr).toBe(true);
      expect(globalThis.HTMLElement).toBe(FakeHtmlElement);
      expect(globalThis.document).toBe(fakeOriginalDoc);
    } finally {
      if (prevHtmlDesc) Object.defineProperty(g, 'HTMLElement', prevHtmlDesc);
      else delete g.HTMLElement;
      if (prevDocDesc) Object.defineProperty(g, 'document', prevDocDesc);
      else delete g.document;
    }
  });

  it('keeps server and client context providers separate and never reports isServer() === true for client-only browser context', () => {
    const g = globalThis as Record<string, unknown>;
    const prevWindowDesc = Object.getOwnPropertyDescriptor(g, 'window');
    const prevServerProvider = getServerSsrContextProvider();
    Object.defineProperty(g, 'window', { value: {}, configurable: true, writable: true });

    try {
      setServerSsrContextProvider(undefined);
      setClientSsrContextProvider(() => ({
        isServer: false,
        createId: (prefix = 'c') => `client-${prefix}`,
        runInBoundary: (_scope, render) => render(),
      }));

      expect(getActiveSsrContext()).toBeDefined();
      expect(isServer()).toBe(false);
      expect(createId('btn')).toBe('client-btn');
      expect(new SsrDocument().createElement('div')).toBeInstanceOf(SsrHtmlElement);
    } finally {
      setClientSsrContextProvider(undefined);
      setServerSsrContextProvider(prevServerProvider);
      if (prevWindowDesc) Object.defineProperty(g, 'window', prevWindowDesc);
      else delete g.window;
    }
  });

  it('keeps globalThis.HTMLElement undefined outside SSR in pure Node and respects late global assignment', () => {
    const g = globalThis as Record<string, unknown>;
    const prevHtml = g.HTMLElement;
    class LateHtmlElement {}

    expect(typeof globalThis.HTMLElement).toBe('undefined');

    let insideWithoutLate = false;
    renderToString(() => {
      insideWithoutLate = document.createElement('div') instanceof HTMLElement;
      return div({ txt: 'pure' });
    });
    expect(insideWithoutLate).toBe(true);
    expect(typeof globalThis.HTMLElement).toBe('undefined');

    try {
      g.HTMLElement = LateHtmlElement;
      expect(globalThis.HTMLElement).toBe(LateHtmlElement);

      let insideWithLate = false;
      renderToString(() => {
        insideWithLate = document.createElement('div') instanceof HTMLElement;
        return div({ txt: 'late' });
      });
      expect(insideWithLate).toBe(true);
      expect(globalThis.HTMLElement).toBe(LateHtmlElement);
    } finally {
      g.HTMLElement = prevHtml;
    }
    expect(typeof globalThis.HTMLElement).toBe('undefined');
  });

  it('re-registers server context provider in renderToString after setServerSsrContextProvider(undefined)', () => {
    setServerSsrContextProvider(undefined);
    let insideId = '';
    renderToString(() => {
      insideId = createId('recovered');
      return div({ id: insideId });
    });
    expect(insideId).toBe('recovered-0');
    expect(getServerSsrContextProvider()).toBeDefined();
  });
});
