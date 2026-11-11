// Keeps the overrides off the LibGuides *editor* chrome (admin_c.php: the Publish bar, the box edit menus and pencils, "Add / Reorder",
// the editor popups) while still styling the page being edited (prose, side navigation, tabs, boxes), so the page and the tool used to edit it
// stay visually distinct.
//
// How: the whole bundle is wrapped in a CSS scope with a "donut hole":  @scope (:root) to (<editor chrome>) { ... }
// Rules inside it apply everywhere under <html> except inside the chrome. Specificity is unchanged (the scope root adds none), so no selector in
// the source files has to change. Three things cannot live inside @scope and are hoisted out unchanged:
//   - @font-face / @keyframes / @page / @property (not allowed in a scope),
//   - rules for `html` / `:root` (the scope root is not inside its own scope; this is where the --rvt-* custom properties live),
//   - and the text properties the chrome would otherwise inherit from our `body` rule (font, size, line-height, colour), restored to the
//     editor's own values (Arial 12px / 21px / #212529) on the chrome roots.
// Needs @scope (Chrome/Edge 118, Safari 17.4, Firefox 128).

// Elements whose subtree is editor UI. The popups sit directly under <body> and are only treated as chrome when the page is the editor.
const EDITOR = '#s-lg-guide-mini-cmd-bar'; // exists only on admin_c.php (Last Updated / Publish / Preview / Exit Builder)
const ROOTS = [
  '#s-lg-guide-mini-cmd-bar',
  '#s-lg-guide-tabs-title-bar',               // Page URL / Page Settings bar
  '.s-lib-box-title .float-end',              // edit pencil, edit menu and close button in every box title
  '.s-lg-edit-link',
  '.s-lg-edit-icon',                          // pencil next to Guide URL, Type/Group, Subjects, Tags
  '.s-lg-admin-addbox',                       // "Add Box - Column 1"
  '[id^="s-lg-admin-"]',
  '.s-lg-add-content-drop',
  '.pt-2:has(> .btn-group > .s-lg-add-content-drop)', // the "Add / Reorder" button group inside a box
  '.editable-container',
  '.editableform',
];
const POPUPS = [
  '.modal', '.modal-backdrop',                // Bootstrap modals ("Edit Profile Selection", "Add Database", ...)
  '.ui-dialog', '.ui-widget-overlay',         // jQuery UI dialogs (the Rich Text Editor window)
  '.select2-container', '.select2-drop', '.select2-drop-mask', '.select2-results',
  '.chosen-container', '.chosen-drop',
  '.popover', '.tooltip', '.dropdown-menu',
  '.minicolors-panel', '.cke', '[class^="cke_"]',
];
const POPUP_LIST = `:is(${POPUPS.join(', ')})`;
const LIMIT = `${ROOTS.join(', ')}, :scope:has(${EDITOR}) ${POPUP_LIST}`;

// Text the chrome inherits from our `body` / content rules, restored to the editor's own values (measured on admin_c.php with no overrides loaded:
// Arial, 12px, line-height 1.75, #212529). `:where()` gives these zero specificity, so the editor's own rules (which set sizes / colours on many of these
// elements) still win; this only fills in what they leave to inheritance.
const RESTORE_ROOTS = [
  '#s-lg-guide-mini-cmd-bar',
  '#s-lg-guide-tabs-title-bar',
  '.s-lg-admin-addbox',
  '[id^="s-lg-admin-"]',
  '.pt-2:has(> .btn-group > .s-lg-add-content-drop)',
  '.editable-container',
  '.editableform',
  `html:has(${EDITOR}) ${POPUP_LIST}`,
];
const RESTORE = `:where(${RESTORE_ROOTS.join(',\n')}) {
  color: rgb(33, 37, 41);
  font-family: Arial, Helvetica, Verdana;
  font-size: 12px;
  font-weight: 400;
  letter-spacing: normal;
  line-height: 1.75;
  text-transform: none;
}

/* the title of a box is crimson 12px bold in the editor; only its edit controls are chrome, and they inherit the (restyled) title */
:where(.s-lib-box-title .float-end) {
  color: rgb(153, 0, 0);
  font-family: Arial, Helvetica, Verdana;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: normal;
  line-height: normal;
  text-transform: none;
}

/* the pencil next to Guide URL / Type / Subjects / Tags sits in restyled page text: keep the editor's icon size */
:where(.s-lg-edit-icon) {
  font-size: 12px;
  line-height: 1.75;
}`;

const HOIST_AT = /^@(font-face|keyframes|-webkit-keyframes|page|property|counter-style|font-feature-values|charset|import)\b/i;
const GROUP_AT = /^@(media|supports|container|layer|scope|document)\b/i;

// Reads one "{ ... }" block starting at s[i] === '{'; returns the index just after its matching '}'.
function skipBlock(s, i) {
  let depth = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { i = skipString(s, i); continue; }
    if (c === '/' && s[i + 1] === '*') { i = s.indexOf('*/', i + 2) + 1; if (i === 0) return s.length; continue; }
    if (c === '(') { i = skipParens(s, i); continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i + 1;
  }
  return s.length;
}
function skipString(s, i) {
  const q = s[i];
  for (i++; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === q) return i; }
  return s.length;
}
function skipParens(s, i) { // url('data:...(x)') and :is(...) contain quotes and parens
  let depth = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { i = skipString(s, i); continue; }
    if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return s.length;
}

// Splits a stylesheet / block body into {scoped, hoisted} text.
function split(css) {
  let scoped = '', hoisted = '';
  let i = 0;
  while (i < css.length) {
    const rest = css.slice(i);
    const ws = rest.match(/^\s+/);
    if (ws) { scoped += ws[0]; i += ws[0].length; continue; }
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2);
      const stop = end < 0 ? css.length : end + 2;
      scoped += css.slice(i, stop); i = stop; continue;
    }
    // prelude up to '{' or ';' at depth 0
    let j = i, brace = -1;
    for (; j < css.length; j++) {
      const c = css[j];
      if (c === '"' || c === "'") { j = skipString(css, j); continue; }
      if (c === '/' && css[j + 1] === '*') { j = css.indexOf('*/', j + 2) + 1; if (j === 0) { j = css.length; } continue; }
      if (c === '(') { j = skipParens(css, j); continue; }
      if (c === '{') { brace = j; break; }
      if (c === ';') break;
    }
    if (brace < 0) { // statement at-rule (@import ...;) or trailing junk
      const stop = Math.min(css.length, j + 1);
      hoisted += css.slice(i, stop); i = stop; continue;
    }
    const prelude = css.slice(i, brace).replace(/\/\*[\s\S]*?\*\//g, '').trim();
    const end = skipBlock(css, brace);
    const block = css.slice(brace, end);
    if (prelude.startsWith('@')) {
      if (HOIST_AT.test(prelude)) hoisted += css.slice(i, end);
      else if (GROUP_AT.test(prelude)) {
        const inner = split(block.slice(1, -1));
        const head = css.slice(i, brace).replace(/\/\*[\s\S]*?\*\//g, '').trim();
        if (inner.scoped.trim()) scoped += `${head} {${inner.scoped}}`;
        if (inner.hoisted.trim()) hoisted += `${head} {${inner.hoisted}}`;
      } else scoped += css.slice(i, end);
    } else if (/^(html|:root)(\s*,\s*(html|:root))*$/i.test(prelude)) {
      hoisted += css.slice(i, end); // rules about <html> itself (custom properties, scroll behaviour, ...)
    } else if (/(^|,)\s*(html|:root)\s+[^,\s]/i.test(prelude)) {
      // `html *`, `html body ...`: the scope root is <html>, so the ancestor part is implied; leaving it in would never match inside @scope
      const head = css.slice(i, brace).replace(/(^|,)(\s*)(?:html|:root)\s+(?=[^,\s])/gi, '$1$2');
      scoped += head + block;
    } else scoped += css.slice(i, end);
    i = end;
  }
  return { scoped, hoisted };
}

function scopeOutAdminChrome(css) {
  const { scoped, hoisted } = split(css);
  return `${hoisted}\n\n/* ---- scoped: everything under <html> except the LibGuides editor chrome (scripts/scope-admin.js) ---- */\n` +
    `@scope (:root) to (${LIMIT}) {\n${scoped}\n}\n\n/* ---- editor chrome keeps the editor's own text styles ---- */\n${RESTORE}\n`;
}

module.exports = { scopeOutAdminChrome, LIMIT };
