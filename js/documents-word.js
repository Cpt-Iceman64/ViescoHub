// Export / réimport Word des documents Vie Scolaire.
// - Export : télécharge le document affiché en fichier .doc modifiable
//   dans Word ou LibreOffice Writer (HTML avec en-tête Word, format A4).
// - Réimport : relit un .doc (notre export, éventuellement retouché) ou un
//   .docx (enregistré par Word/LibreOffice) et remplace le contenu affiché.
//   La version réimportée est gardée dans le navigateur (localStorage),
//   propre à ce poste ; « Modèle d'origine » permet de revenir en arrière.
(function () {
    'use strict';

    var pageName = location.pathname.split('/').pop() || 'document';
    var storageKey = 'viescoHub_docWord_' + pageName;

    function documentRoot() {
        return document.querySelector('.a4-page') || document.querySelector('main') || document.body;
    }

    function cleanClone() {
        var clone = documentRoot().cloneNode(true);
        clone.querySelectorAll('script, .no-print, #docWordToolbar').forEach(function (el) { el.remove(); });
        // Les champs de formulaire deviennent du texte simple dans Word.
        clone.querySelectorAll('input, textarea, select').forEach(function (el) {
            var span = document.createElement('span');
            span.textContent = el.value || el.placeholder || '…………';
            el.replaceWith(span);
        });
        clone.querySelectorAll('button').forEach(function (el) { el.remove(); });
        return clone;
    }

    function pageStyles() {
        var css = '';
        document.querySelectorAll('style').forEach(function (s) { css += s.textContent + '\n'; });
        return css;
    }

    function exportWord() {
        var title = document.title || pageName.replace('.html', '');
        var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" ' +
            'xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">' +
            '<head><meta charset="utf-8"><title>' + title + '</title>' +
            '<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]-->' +
            '<style>@page { size: A4 portrait; margin: 10mm; } body { font-family: Arial, sans-serif; color: #000; background: #fff; }\n' +
            pageStyles() + '</style></head><body>' + cleanClone().outerHTML + '</body></html>';
        var blob = new Blob(['\ufeff', html], { type: 'application/msword' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = pageName.replace('.html', '') + '.doc';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }

    // --- Réimport .docx : lecture de word/document.xml dans l'archive zip ---
    function loadJSZip() {
        if (window.JSZip) return Promise.resolve(window.JSZip);
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
            s.onload = function () { resolve(window.JSZip); };
            s.onerror = reject;
            document.head.appendChild(s);
        });
    }

    function docxToHtml(xmlText) {
        var xml = new DOMParser().parseFromString(xmlText, 'application/xml');
        var ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
        function textOf(node) {
            var out = '';
            node.querySelectorAll('t').forEach(function (t) { out += t.textContent; });
            return out;
        }
        function paraHtml(p) {
            var style = p.querySelector('pStyle');
            var styleVal = style ? (style.getAttribute('w:val') || style.getAttributeNS(ns, 'val') || '') : '';
            var bold = !!p.querySelector('b');
            var text = textOf(p);
            if (!text.trim()) return '<p>&nbsp;</p>';
            var tag = /heading|titre/i.test(styleVal) ? 'h2' : 'p';
            var inner = bold ? '<strong>' + escapeHtml(text) + '</strong>' : escapeHtml(text);
            return '<' + tag + '>' + inner + '</' + tag + '>';
        }
        function tableHtml(tbl) {
            var rows = '';
            tbl.querySelectorAll(':scope > tr').forEach(function (tr) {
                rows += '<tr>';
                tr.querySelectorAll(':scope > tc').forEach(function (tc) {
                    var cell = '';
                    tc.querySelectorAll(':scope > p').forEach(function (p) { cell += paraHtml(p); });
                    rows += '<td style="border:1px solid #999;padding:4px 8px;">' + cell + '</td>';
                });
                rows += '</tr>';
            });
            return '<table style="border-collapse:collapse;width:100%;">' + rows + '</table>';
        }
        var body = xml.querySelector('body');
        var html = '';
        if (body) {
            Array.prototype.forEach.call(body.children, function (child) {
                if (child.localName === 'p') html += paraHtml(child);
                else if (child.localName === 'tbl') html += tableHtml(child);
            });
        }
        return html;
    }

    function escapeHtml(s) {
        return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function applyImported(html) {
        var root = documentRoot();
        root.innerHTML = '<div style="font-family:Arial,sans-serif;color:#000;background:#fff;padding:5mm;">' + html + '</div>';
        try { localStorage.setItem(storageKey, html); } catch (e) { /* stockage plein : affichage seulement */ }
        updateRestoreButton();
    }

    function importWord(file) {
        var name = file.name.toLowerCase();
        if (name.endsWith('.docx')) {
            loadJSZip()
                .then(function (JSZip) { return JSZip.loadAsync(file); })
                .then(function (zip) {
                    var entry = zip.file('word/document.xml');
                    if (!entry) throw new Error('document.xml introuvable');
                    return entry.async('string');
                })
                .then(function (xml) { applyImported(docxToHtml(xml)); })
                .catch(function () { alert("Impossible de lire ce fichier .docx."); });
        } else {
            // .doc : notre export HTML, éventuellement retouché puis réenregistré.
            file.text().then(function (text) {
                var doc = new DOMParser().parseFromString(text, 'text/html');
                var root = doc.querySelector('.a4-page') || doc.body;
                applyImported(root.innerHTML);
            }).catch(function () { alert("Impossible de lire ce fichier."); });
        }
    }

    function restoreOriginal() {
        localStorage.removeItem(storageKey);
        location.reload();
    }

    function updateRestoreButton() {
        var btn = document.getElementById('docWordRestore');
        if (btn) btn.style.display = localStorage.getItem(storageKey) ? '' : 'none';
    }

    function buildToolbar() {
        var bar = document.createElement('div');
        bar.id = 'docWordToolbar';
        bar.className = 'no-print';
        bar.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:200;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;';
        var btnStyle = 'background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:10px;padding:10px 14px;font:600 14px Arial,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.4);';

        var exportBtn = document.createElement('button');
        exportBtn.textContent = '⬇ Télécharger en Word';
        exportBtn.style.cssText = btnStyle;
        exportBtn.onclick = exportWord;

        var importBtn = document.createElement('button');
        importBtn.textContent = '⬆ Réimporter un Word';
        importBtn.style.cssText = btnStyle;
        var input = document.createElement('input');
        input.type = 'file';
        input.accept = '.doc,.docx';
        input.style.display = 'none';
        input.onchange = function () { if (input.files[0]) importWord(input.files[0]); input.value = ''; };
        importBtn.onclick = function () { input.click(); };

        var restoreBtn = document.createElement('button');
        restoreBtn.id = 'docWordRestore';
        restoreBtn.textContent = "↩ Modèle d'origine";
        restoreBtn.style.cssText = btnStyle;
        restoreBtn.onclick = restoreOriginal;

        bar.appendChild(exportBtn);
        bar.appendChild(importBtn);
        bar.appendChild(restoreBtn);
        bar.appendChild(input);
        document.body.appendChild(bar);
        updateRestoreButton();
    }

    document.addEventListener('DOMContentLoaded', function () {
        var saved = null;
        try { saved = localStorage.getItem(storageKey); } catch (e) { /* ignore */ }
        if (saved) {
            documentRoot().innerHTML =
                '<div style="font-family:Arial,sans-serif;color:#000;background:#fff;padding:5mm;">' + saved + '</div>';
        }
        buildToolbar();
    });
})();
