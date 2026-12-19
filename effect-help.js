// Shader comment metadata -> the root ZApplication help shown by Visualizer.
(function (root) {
    'use strict';
    function extract(source) {
        let help = null;
        const cleaned = source.replace(/\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|\/\*[\s\S]*$/g, comment => {
            const marker = /^\/\*\s*ZGEHelp\s*:/.exec(comment);
            if (!marker) return comment;
            if (help !== null) throw new Error('Use exactly one /* ZGEHelp: ... */ block per effect.');
            if (!comment.endsWith('*/')) throw new Error('The ZGEHelp block must end with */.');
            const lines = comment.slice(marker[0].length, -2).replace(/\r\n?/g, '\n').split('\n');
            while (lines.length && !lines[0].trim()) lines.shift();
            while (lines.length && !lines.at(-1).trim()) lines.pop();
            const indents = lines.filter(line => line.trim()).map(line => /^\s*/.exec(line)[0].length);
            const indent = indents.length ? Math.min(...indents) : 0;
            help = lines.map(line => line.slice(indent).trimEnd()).join('\n').trim();
            if (!help) throw new Error('The ZGEHelp block must contain help text.');
            // Mask before any other parser sees the text: help examples must not
            // create controls, channel bindings, audio markers or header metadata.
            return comment.replace(/[^\r\n]/g, ' ');
        });
        return { source: cleaned, help };
    }

    function inject(xml, help) {
        if (help === null) return xml;
        const rootTag = /<ZApplication\b[^>]*>/;
        const match = rootTag.exec(xml);
        if (!match) throw new Error('Effect help requires a ZApplication root.');
        const start = match.index + match[0].length;
        // Shipped templates have no root comment. Also replace a pre-existing
        // root attribute or first-child Comment when a custom template has one.
        const opening = match[0].replace(/\s+Comment="[^"]*"/g, '');
        const remainder = xml.slice(start).replace(/^\s*<Comment(?:\s[^>]*)?>[\s\S]*?<\/Comment>/, '');
        const cdata = help.replace(/\]\]>/g, ']]]]><![CDATA[>');
        return xml.slice(0, match.index) + opening + '\n  <Comment><![CDATA[' + cdata + ']]></Comment>' + remainder;
    }
    const api = { extract, inject };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.EffectHelp = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
